import { ROOM } from "./calls-input";
import { explained } from "./explained";
import { callFailure } from "./calls-failures";
import { COLLECT, RESERVE } from "./calls-wire";
import type { Entry } from "./calls-wire";
import type { ServiceState } from "./ownership";

/** Moves bytes into and out of the memory Rust can reach. */
export interface Lane {
  /** Fill this with a request of at most ROOM bytes and enter without passing one. */
  request(): Uint8Array;
  enter(call: number, length: number, request?: Uint8Array): number;
  /** The reply. Valid until the next call. */
  reply(length: number): Uint8Array;
  /** Bytes Rust kept for us, until the next call on this thread. */
  collect(length: number): Uint8Array;
}

// A lane can detect a trap. Only the service owns the calls it affects.
export type LaneOwner = Readonly<ServiceState> & {
  interrupt(cause: unknown): void;
};

export function entryOf(exports: unknown, symbol: string) {
  const entry: unknown = (exports as Record<string, unknown>)[symbol];
  if (typeof entry !== "function") throw explained("Missing " + symbol + ".");
  return entry as Entry;
}

export function nativeLane(entry: Entry): Lane {
  const request = new Uint8Array(ROOM);
  const room = new Uint8Array(ROOM);
  function collect(length: number) {
    // An empty array can have no address, so always lend a real one.
    const whole = new Uint8Array(length || 1);
    entry(COLLECT, request, 0, whole, length);
    return whole.subarray(0, length);
  }
  return {
    request: () => request,
    enter: (call, length, own) => entry(call, length && own ? own : request, length, room, ROOM),
    reply: (length) => (length <= ROOM ? room.subarray(0, length) : collect(length)),
    collect,
  };
}

export function wasmLanes(entry: Entry, memory: { readonly buffer: ArrayBuffer }) {
  // A call can grow the memory, which detaches every earlier view.
  const view = (start: number, length: number) => new Uint8Array(memory.buffer, start, length);
  return (depth: number, owner: LaneOwner): Lane => {
    // Reserve and collect also enter Rust. A trap in any lane retires the whole instance.
    const invoke: Entry = (...args) => {
      if (owner.phase === "stopped")
        throw callFailure("The module stopped during an earlier call. Open a new service.", "none");
      try {
        return entry(...args);
      } catch (trap) {
        owner.interrupt(trap);
        throw trap;
      }
    };
    const reserve = (which: number, size: number) => invoke(RESERVE, 0, size, 0, which);
    let request = reserve(2 * depth, ROOM);
    let reply = reserve(2 * depth + 1, ROOM);
    const run = (call: number, start: number, length: number) =>
      invoke(call | 0, start | 0, length, reply | 0, ROOM);
    function collect(length: number) {
      const start = reserve(2 * depth + 1, length || 1);
      invoke(COLLECT, request | 0, 0, start | 0, length);
      const whole = view(start, length).slice();
      reply = reserve(2 * depth + 1, ROOM);
      return whole;
    }
    return {
      request: () => view(request, ROOM),
      enter(call, length, own) {
        if (!own) return run(call, request, length);
        const start = length > ROOM ? reserve(2 * depth, length) : request;
        view(start, length).set(own);
        const answer = run(call, start, length);
        if (start !== request) request = reserve(2 * depth, ROOM);
        return answer;
      },
      reply: (length) => (length <= ROOM ? view(reply, length) : collect(length)),
      collect,
    };
  };
}
