import type { PortHooks, PortHost } from "./calls-port";
import type { Entry } from "./calls-wire";
import { NEXT_EVENT, WAIT, portCall } from "./calls-wire";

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
  const { [WAIT]: enter } = exports as {
    [WAIT]: (...args: Parameters<Entry>) => Promise<number>;
  };
  // Only one wait can be in flight. Its request and reply belong to this port.
  let request: Uint8Array | undefined;
  let reply: Uint8Array | undefined;
  let invoke: DenoCallback | undefined;
  let call = 0;
  let waiting = false;
  // The wait itself keeps Deno running. Cancelling ends it.
  async function wait() {
    if (waiting || !hooks.expectsSignal()) return;
    waiting = true;
    try {
      request ??= new Uint8Array([1]);
      // Wait never consumes a payload. Only the status bits matter here.
      reply ??= new Uint8Array(1);
      const signalled = (await enter(call, request, 1, reply, reply.length)) % 4 === 0;
      waiting = false;
      if (signalled) hooks.drain();
      else if (call) hooks.interrupt(new Error("Native event waiter stopped."));
    } catch (error) {
      if (call) hooks.interrupt(error);
    }
  }
  return {
    signal: 0n,
    invoke() {
      invoke = new deno.UnsafeCallback(
        { parameters: ["u32", "u32"], result: "void" },
        hooks.invoke,
      );
      return BigInt(deno.UnsafePointer.value(invoke.pointer));
    },
    ensureListener(port) {
      call ||= portCall(port, NEXT_EVENT);
    },
    busy() {},
    idle() {},
    await: () => void wait(),
    close() {
      call = 0;
      if (invoke) afterwards(() => invoke?.close());
    },
  };
}
