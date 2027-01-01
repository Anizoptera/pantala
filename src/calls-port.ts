import type { DynamicLibrary } from "node:ffi";
import type { NativeSymbols } from "./native";
import type { Worker } from "node:worker_threads";
import { CLOSE_PORT, CONNECT, LISTEN, NEXT_EVENT, TYPES, portCall } from "./calls-wire";
import { denoPort } from "./calls-deno";
import type { addonWait } from "./calls-deno";
import type { Entry } from "./calls-wire";
import { bunFfi, ffiAllowed, workerAllowed } from "./native";
import { nextTurn } from "./turns";

// Most of a frame belongs to the application.
const TURN = 2;
// Large column replies can resume cheaply on servers. Leave room for
// the next indivisible Wasm poll. Timer-only hosts pay a delay per block.
const COLUMN_TURN = typeof setImmediate === "function" ? 0.5 : TURN;
// All ports on this JS thread compete with the same input and timers. A callback
// can wake another port before returning, so check at delivery, never at enqueue.
let started: number | undefined;
let slice = TURN;
// A worker can hide elapsed time until I/O. Bound the number of delivery
// steps even then. Smaller batches paid more timer overhead in the
// callback trial (docs/measurements).
const MAX_CHECKS = 2048;
let remaining = MAX_CHECKS;
function resetTurn() {
  started = undefined;
  slice = TURN;
  remaining = MAX_CHECKS;
}

// Work that began with an I/O event is followed by immediates before any timer. A budget renewed
// there would let a second turn join the first. One more round lets due timers run in between.
const turnEnded =
  typeof setImmediate === "function" ? () => void setImmediate(resetTurn) : resetTurn;

export function turnSpent(readingColumns: boolean) {
  const now = performance.now();
  if (started === undefined) {
    nextTurn(turnEnded);
    // Only now, or a stack that ends there would leave a turn that never ends, and nothing would arrive again.
    started = now;
  }
  // Once a reply is ready, a sibling must not reclaim the longer slice
  // for another indivisible poll before that reply can resume.
  if (readingColumns) slice = COLUMN_TURN;
  if (remaining === 0 || now - started >= slice) return true;
  remaining--;
  return false;
}

/** What Rust makes JavaScript do. */
export type PortHooks = {
  /** Losing the only event waiter strands every outstanding reply. */
  interrupt(cause: unknown): void;
  /** Take every waiting event. This can go on in later turns. */
  drain(): void;
  /** Whether Rust owes an answer that somebody waits for and will signal. */
  expectsSignal(): boolean;
  /** Run a function on this thread, now. */
  invoke(slot: number, length: number): void;
};

/** How one host hears from Rust. */
export type PortHost = {
  /** Address Rust calls when events wait, or zero where the host waits or looks itself. */
  readonly signal: bigint;
  /**
   * Create the address that runs a function on this thread, or tell Rust another way and return
   * nothing. Deno demands an unrestricted grant for it, so only a caller who lends a function to a
   * direct call needs one.
   */
  invoke?(port: number): bigint | undefined;
  /** Ensure delivery before submission. Only the host knows whether it already listens. */
  ensureListener?(port: number): void;
  /** Keep the process alive while an answer is due. */
  busy(): void;
  idle(): void;
  /** Wait for the next signal, where the host has to. Called whenever one can be expected. */
  await?(): void;
  /**
   * Hear from Rust while no answer is due, because it keeps objects of the caller. Only a host whose
   * wait would keep the process alive, or could never be ended, has to do something for it.
   */
  watch?(keeps: boolean): void;
  /** Look for events after a step that can create some on this thread. */
  poke?(): void;
  close(): void;
};

// Rust can ask an object it keeps at any time, but keeping one is no reason for a program to go on.
// Where a wait cannot say that, look this often. One look takes about as long as a small call.
const LOOK = 20;

/** Look for events now and then, without keeping the process alive. */
export function lookNowAndThen(drain: () => unknown) {
  let timer: ReturnType<typeof setInterval> | undefined;
  return (keeps: boolean) => {
    if (!keeps) {
      clearInterval(timer);
      timer = undefined;
    } else if (timer === undefined) {
      timer = setInterval(drain, LOOK);
      if (typeof timer === "object") timer.unref();
      else (Reflect.get(globalThis, "Deno") as { unrefTimer(id: number): void }).unrefTimer(timer);
    }
  };
}

type Library = {
  listen: boolean;
  file: string;
  signature: NativeSymbols[string];
  symbol: string;
  exports: unknown;
  entry: Entry;
  node: DynamicLibrary | undefined;
};

export function nativePort(
  hooks: PortHooks,
  library: Library,
  afterwards: (work: () => void) => void,
): PortHost {
  if (typeof Bun !== "undefined") return bunPort(hooks, library, afterwards);
  if ("Deno" in globalThis) return denoPort(hooks, library, afterwards);
  return nodePort(hooks, library, afterwards);
}

function bunPort(
  hooks: PortHooks,
  { listen, entry, exports, symbol, signature }: Library,
  afterwards: (work: () => void) => void,
): PortHost {
  const { JSCallback } = bunFfi();
  // Termination can destroy a worker before Rust's thread destructor
  // closes the port. Never give Rust a wakeup address in that worker.
  const waiter =
    listen && !Bun.isMainThread
      ? workerPort(hooks, entry, bunWaiter, () => ({
          signature,
          ptr: (exports as Record<string, { ptr: number }>)[symbol]!.ptr,
        }))
      : undefined;
  const signal =
    listen && !waiter
      ? new JSCallback(hooks.drain, { args: [], returns: "void", threadsafe: true })
      : undefined;
  let invoke: InstanceType<typeof JSCallback> | undefined;
  // A thread-safe callback does not keep Bun running. An idle channel does, without a timer.
  // Bun's channel already supports ref and unref. Loading worker_threads
  // just to get that constructor delays the first port on the calling thread.
  const channel = signal ? new MessageChannel() : undefined;
  channel?.port1.unref();
  return {
    ...(waiter ?? {
      signal: BigInt(signal?.ptr ?? 0),
      busy: () => channel?.port1.ref(),
      idle: () => channel?.port1.unref(),
    }),
    invoke() {
      invoke = new JSCallback(hooks.invoke, { args: ["u32", "u32"], returns: "void" });
      return BigInt(invoke.ptr ?? 0);
    },
    close() {
      waiter?.close();
      channel?.port1.close();
      channel?.port2.close();
      if (!signal && !invoke) return;
      afterwards(() => {
        signal?.close();
        invoke?.close();
      });
    },
  };
}

// A replacement can own the same port number. Waiting there can block even shutdown.
const checkOwner = `
if (identity !== workerData.identity) throw new Error("The native library changed before its waiter started. Open a new service and check pending effects.");`;

// The waiter reports readiness only. The owning thread reads the event.
const waiter = (enter: string) => `
const { parentPort, workerData } = process.getBuiltinModule("node:worker_threads");
const { file, serve, symbol, service, call } = workerData;
// Node reaches a thread only between two steps of its JavaScript. It waits for each of them when it ends
// a worker, writes a report or takes a profile, so a wait without an end stopped the whole program.
// Other packages ask for a report to learn which C library this is. So this one returns now and then.
const wait = new Uint8Array([1, 1]);
const reply = new Uint8Array(1);
// Some hosts print uncaught loader errors, including the private filename,
// even with a parent error listener. Deliver the failure on this port.
try {
${enter}
// One byte says that nothing happened yet.
function ready() {
  let answer;
  do answer = enter(); while (answer === 4);
  return answer % 4 === 0;
}
if (workerData.onDemand) {
  parentPort.on("message", wait => {
    if (wait && ready()) parentPort.postMessage(0);
    else parentPort.close();
  });
} else while (ready()) parentPort.postMessage(0);
} catch (error) {
  parentPort.postMessage(String(error));
}
`;
// Joined modules share one port. Only the owner dispatches application
// calls, so the waiter needs one symbol regardless of the join size.
const ffiWaiter = waiter(`
const { functions } = process.getBuiltinModule("node:ffi").dlopen(file, { [symbol]: workerData.signature });
const fn = functions[symbol];
const identity = fn.pointer;
${checkOwner}
const enter = () => fn(call, wait, wait.length, reply, reply.length);`);
// Rust pins the code on port creation. Bind the same address so a waiter
// cannot load a replacement file with a different set of live ports.
const bunWaiter = waiter(`
const fn = new (require("bun:ffi").CFunction)({ ...workerData.signature, ptr: workerData.ptr });
const enter = () => fn(call, wait, wait.length, reply, reply.length);`);
const addonWaiter = waiter(`
const addon = { exports: {} };
process.dlopen(addon, file);
const forward = addon.exports[serve];
const ask = (call, length) => forward(service, call, wait, length, reply);
const identity = ask(workerData.identify, 0);
${checkOwner}
const enter = () => ask(call, wait.length);`);

const atExit = new Map<Worker, () => void>();
// Wait commands carry only a boolean. The host retains all reply storage.
const noTransfers: never[] = [];
function closeAll() {
  for (const close of atExit.values()) close();
}

const directPort: PortHost = { signal: 0n, busy() {}, idle() {}, close() {} };

function nodePort(
  hooks: PortHooks,
  { file, signature, symbol, entry, node, listen }: Library,
  afterwards: (work: () => void) => void,
): PortHost {
  if (!node) throw new Error("Node FFI did not return its library.");
  let invoke: bigint | undefined;
  const port = listen
    ? workerPort(
        hooks,
        entry,
        ffiWaiter,
        () => ({ file, signature, symbol, identity: node.getSymbol(symbol) }),
        process.permission && ffiAllowed,
      )
    : directPort;
  return {
    ...port,
    invoke: () =>
      (invoke = node.registerCallback(
        { arguments: ["uint32", "uint32"], return: "void" },
        hooks.invoke,
      )),
    close() {
      port.close();
      const last = invoke;
      if (last !== undefined) afterwards(() => node.unregisterCallback(last));
    },
  };
}

export function addonPort(
  hooks: PortHooks,
  entry: Entry,
  library: { file: string; serve: string; symbol: string; service: number } | undefined,
  wait: typeof addonWait | undefined,
): PortHost {
  let listener: PortHost | undefined;
  return {
    signal: 0n,
    ensureListener(port) {
      if (!library || listener) return;
      const identify = portCall(port, TYPES);
      const identity = entry(identify, new Uint8Array(0), 0, new Uint8Array(1), 1);
      const native = wait?.(hooks, library.file, library.symbol, identify, identity);
      const selected =
        native ?? workerPort(hooks, entry, addonWaiter, () => ({ ...library, identify, identity }));
      selected.ensureListener?.(port);
      listener = selected;
    },
    busy: () => listener?.busy(),
    idle: () => listener?.idle(),
    await: () => listener?.await?.(),
    watch: (keeps) => listener?.watch?.(keeps),
    close: () => listener?.close(),
    invoke() {
      throw new Error("An addon has no address for it. Use `request` in an async function.");
    },
  };
}

/**
 * The library is its own addon, so Rust can call a function of this thread from any other one. No
 * worker waits. `ask` sends a request, a number and a function to the library.
 */
export function ownAddonPort(
  hooks: PortHooks,
  ask: (call: number, number: number, lent?: PortHooks["invoke"]) => number,
): PortHost {
  // Set once the library listens.
  let call: number | undefined;
  let busy = false;
  const keepAlive = (now: boolean) => {
    if (busy === now) return;
    busy = now;
    if (call !== undefined) ask(call, now ? 1 : 0);
  };
  return {
    signal: 0n,
    ensureListener(port) {
      if (call !== undefined) return;
      const listen = portCall(port, LISTEN);
      if (Number.isNaN(ask(listen, busy ? 1 : 0, () => call !== undefined && hooks.drain())))
        throw new Error("The addon cannot reach this thread. Open the service again.");
      call = listen;
    },
    busy: () => keepAlive(true),
    idle: () => keepAlive(false),
    invoke: (port) => void ask(portCall(port, CONNECT), 0, hooks.invoke),
    close() {
      call = undefined;
    },
  };
}

function workerPort(
  hooks: PortHooks,
  entry: Entry,
  source: string,
  bind: (port: number) => object,
  canClose?: () => boolean,
): PortHost {
  let worker: Worker | undefined;
  // Detach before notifying the service. Loss and normal shutdown can
  // arrive together, and interruption can synchronously close this port.
  function detach() {
    const live = worker;
    if (!live) return;
    worker = undefined;
    atExit.delete(live);
    if (!atExit.size) process.off("exit", closeAll);
    return live;
  }
  // Node can revoke FFI between the last answer and exit. Nothing could wake a blocked worker then,
  // so it waits only while an answer is due.
  let waiting = false;
  function deliver() {
    waiting = false;
    hooks.drain();
  }
  // A program that gave up its right to call Rust cannot look any more either.
  const look = canClose && lookNowAndThen(() => canClose() && hooks.drain());
  return {
    ...(look && { watch: look }),
    signal: 0n,
    ensureListener(port) {
      if (worker) return;
      if (!workerAllowed())
        throw new Error(
          "Worker permission denied. Start with --allow-worker and keep access until the first delayed call.",
        );
      const call = portCall(port, NEXT_EVENT);
      const { Worker } = process.getBuiltinModule("node:worker_threads");
      worker = new Worker(source, {
        eval: true,
        workerData: { ...bind(port), call, onDemand: !!canClose },
      });
      // Binding can fail after open, and the waiter can exit without a JS
      // error. Normal close disarms both signals before the exit event.
      const lost = (cause: unknown) => {
        if (detach()) hooks.interrupt(cause);
      };
      const receive = canClose ? deliver : hooks.drain;
      worker.on("message", (signal: number | string) => {
        if (!worker) return;
        if (typeof signal === "string") lost(new Error(signal));
        else receive();
      });
      worker.on("error", lost);
      worker.once("exit", (code) => {
        if (worker) lost(new Error("Event waiter exited (" + code + ")."));
      });
      worker.unref();
      // Node waits for its workers before it exits, and this one waits for Rust.
      const close = portCall(port, CLOSE_PORT);
      if (!atExit.size) process.once("exit", closeAll);
      atExit.set(worker, () => {
        if (!canClose || canClose()) entry(close, new Uint8Array(1), 0, new Uint8Array(1), 1);
      });
    },
    busy: () => worker?.ref(),
    idle: () => worker?.unref(),
    await() {
      if (!canClose || waiting || !hooks.expectsSignal()) return;
      worker?.postMessage(true, noTransfers);
      // Only now, or a stack that ends there would leave nobody waiting and nobody trying again.
      waiting = true;
    },
    close() {
      look?.(false);
      const live = detach();
      if (canClose) live?.postMessage(false, noTransfers);
    },
  };
}

/** One thread runs everything, so look for events right after each step. */
export function wasmPort(hooks: PortHooks): PortHost {
  let due = false;
  function look() {
    due = false;
    hooks.drain();
  }
  function poke() {
    if (due) return;
    // Delivery owns yielding on every host. This only coalesces wakeups.
    queueMicrotask(look);
    // Only now, or a stack that ends there would leave nobody looking and nobody trying again.
    due = true;
  }
  // Only a submission, reply or cancellation can create runnable work.
  // Waiting for a place in JS changes liveness alone.
  return { ...directPort, poke };
}
