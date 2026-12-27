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
  /** Decode callback arguments before reentry. Only oversized replies own their bytes. */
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

// COLLECT returns the actual byte count. A short write into reused storage
// would otherwise turn part of an older reply into new callback arguments.
function requireComplete(actual: number, expected: number) {
  if (actual !== expected) throw new RangeError("Incomplete native reply. Check the loaded build.");
}

export function nativeLane(entry: Entry): Lane {
  const request = new Uint8Array(ROOM);
  const room = new Uint8Array(ROOM);
  function collect(length: number) {
    // Callback arguments are consumed before reentry. Their depth already
    // owns a room, with a real address even for an empty argument tuple.
    const whole = length <= ROOM ? room : new Uint8Array(length);
    requireComplete(entry(COLLECT, request, 0, whole, length), length);
    return whole === room ? room.subarray(0, length) : whole;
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
      // Short callback arguments fit the existing lane. Read its view
      // after entry because Rust can grow memory and detach earlier views.
      const start = length <= ROOM ? reply : reserve(2 * depth + 1, length);
      const actual = invoke(COLLECT, request | 0, 0, start | 0, length);
      try {
        requireComplete(actual, length);
        const bytes = view(start, length);
        return length <= ROOM ? bytes : bytes.slice();
      } finally {
        // Even a rejected collection displaced the original room.
        if (length > ROOM) reply = reserve(2 * depth + 1, ROOM);
      }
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
