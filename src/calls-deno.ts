import { lookNowAndThen } from "./calls-port";
import type { PortHooks, PortHost } from "./calls-port";
import type { Entry } from "./calls-wire";
import { NEXT_EVENT, WAIT, portCall } from "./calls-wire";
import { library } from "./native";

export const denoSignature = {
  parameters: ["u32", "buffer", "u32", "buffer", "u32"],
  result: "f64",
};

interface DenoCallback {
  readonly pointer: unknown;
  close(): void;
}
interface DenoFfi {
  UnsafeCallback: new (type: object, run: PortHooks["invoke"]) => DenoCallback;
  UnsafePointer: { value(pointer: unknown): bigint };
}

export function denoPort(
  hooks: PortHooks,
  { exports }: { exports: unknown },
  afterwards: (work: () => void) => void,
): PortHost {
  const deno = Reflect.get(globalThis, "Deno") as DenoFfi;
  const listener = denoWait(hooks, exports);
  let invoke: DenoCallback | undefined;
  return {
    ...listener,
    invoke() {
      invoke = new deno.UnsafeCallback(
        { parameters: ["u32", "u32"], result: "void" },
        hooks.invoke,
      );
      return BigInt(deno.UnsafePointer.value(invoke.pointer));
    },
    close() {
      listener.close();
      if (invoke) afterwards(() => invoke?.close());
    },
  };
}

// A forwarder can hide the generated symbol. Only the optional wait uses
// FFI. Application calls and all payloads stay on the selected addon.
export function addonWait(
  hooks: PortHooks,
  file: string,
  symbol: string,
  identify: number,
  identity: number,
) {
  const probe = { ...denoSignature, name: symbol, optional: true };
  const wait = { ...probe, nonblocking: true };
  const opened = library(file, { identify: probe, [WAIT]: wait }).acquire();
  const symbols = opened.exports as { identify: Entry | null; [WAIT]: unknown };
  const check = symbols.identify;
  if (check && symbols[WAIT]) {
    try {
      if (check(identify, new Uint8Array(1), 0, new Uint8Array(1), 1) !== identity)
        throw new Error(
          "The native library changed before its waiter started. Open a new service.",
        );
      return denoWait(hooks, opened.exports, opened.release);
    } catch (error) {
      opened.release();
      throw error;
    }
  }
  opened.release();
}

function denoWait(hooks: PortHooks, exports: unknown, release?: () => void): PortHost {
  const { [WAIT]: enter } = exports as {
    [WAIT]: (...args: Parameters<Entry>) => Promise<number>;
  };
  // Only one wait can be in flight. Its request and reply belong to this port.
  let request: Uint8Array | undefined;
  let reply: Uint8Array | undefined;
  let call = 0;
  let waiting = false;
  const look = lookNowAndThen(hooks.drain);
  // The wait itself keeps Deno running. Cancelling ends it.
  async function wait() {
    let signalled: boolean;
    try {
      // The final delivery can close the port before this job runs.
      if (!call || !hooks.expectsSignal()) return;
      request ??= new Uint8Array([1]);
      // Wait never consumes a payload. Only the status bits matter here.
      reply ??= new Uint8Array(1);
      signalled = (await enter(call, request, 1, reply, reply.length)) % 4 === 0;
    } catch (error) {
      if (call) hooks.interrupt(error);
      return;
    } finally {
      waiting = false;
      // A closing port wakes its pending wait. Keep the binding until it returns.
      if (!call) release?.();
    }
    if (!call) return;
    if (signalled) hooks.drain();
    else hooks.interrupt(new Error("Native event waiter stopped."));
  }
  return {
    signal: 0n,
    ensureListener(port) {
      call ||= portCall(port, NEXT_EVENT);
    },
    busy() {},
    idle() {},
    watch: look,
    await() {
      if (!call || waiting || !hooks.expectsSignal()) return;
      // Answer reactions already queued by the drain can wake Rust.
      // Let them run first. All submissions in this turn share one wait.
      queueMicrotask(wait);
      // Only now, or a stack that ends there would leave nobody waiting and nobody trying again.
      waiting = true;
    },
    close() {
      look(false);
      call = 0;
      if (!waiting) release?.();
    },
  };
}
