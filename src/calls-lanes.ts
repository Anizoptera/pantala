import { ROOM } from "./calls-input";
import { explained } from "./explained";
import { callFailure, stopped } from "./calls-failures";
import { COLLECT, RESERVE } from "./calls-wire";
import type { Entry } from "./calls-wire";

/** Moves bytes into and out of the memory Rust can reach. */
export interface Lane {
  /** Fill this with a request of at most ROOM bytes and enter without passing one. */
  request(): Uint8Array;
  enter(call: number, length: number, request?: Uint8Array): number;
  /** The reply. Valid until the next call. */
  reply(length: number): Uint8Array;
  /** Bytes Rust kept for us. */
  collect(length: number): Uint8Array;
}

/** Fetch what Rust kept. Any later call on this thread replaces it. */
function collectInto(
  entry: Entry,
  request: Uint8Array | number,
  to: Uint8Array | number,
  length: number,
) {
  if (entry(COLLECT, request, 0, to, length) !== length)
    throw new Error("Another call replaced the answer before it was fetched.");
}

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
    collectInto(entry, request, whole, length);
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
  const reserve = (which: number, size: number) => entry(RESERVE, 0, size, 0, which);
  // A call can grow the memory, which detaches every earlier view.
  const view = (start: number, length: number) => new Uint8Array(memory.buffer, start, length);
  let trapped = false;
  return (depth: number): Lane => {
    let request = reserve(2 * depth, ROOM);
    let reply = reserve(2 * depth + 1, ROOM);
    function run(call: number, start: number, length: number) {
      if (trapped) {
        const error = callFailure(
          "The module stopped during an earlier call. Open a new service.",
          "none",
        );
        stopped.add(error);
        throw error;
      }
      try {
        return entry(call | 0, start | 0, length, reply | 0, ROOM);
      } catch (trap) {
        // Rust stopped in the middle of its work, so nothing in this instance can be trusted.
        trapped = true;
        throw trap;
      }
    }
    function collect(length: number) {
      const start = reserve(2 * depth + 1, length || 1);
      collectInto(entry, request | 0, start | 0, length);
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
