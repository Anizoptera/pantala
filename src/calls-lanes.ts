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
  /** The same memory for single values. Making a view takes longer than many functions run. */
  fields(): DataView;
  /** The first value of the last reply. */
  answer(): number;
  enter(call: number, length: number, request?: Uint8Array): number;
  /** The reply. Valid until the next call. */
  reply(length: number): Uint8Array;
  /** Decode callback arguments before reentry. Only oversized replies own their bytes. */
  collect(length: number): Uint8Array;
}

// A lane can detect a trap. Only the service owns the calls it affects.
export type LaneOwner = ServiceState & {
  interrupt(cause: unknown): void;
};

export function functionOf<Kind>(exports: unknown, symbol: string) {
  const entry: unknown = (exports as Record<string, unknown>)[symbol];
  if (typeof entry !== "function") throw explained("Missing " + symbol + ".");
  return entry as Kind;
}

/** The same entry, taking addresses instead of views. */
export type ByAddress = {
  enter: Entry;
  /** Nothing where the host refuses to say it now. */
  addressOf(view: Uint8Array): number | undefined;
};

export function nativeLane(entry: Entry, near?: ByAddress): Lane {
  const request = new Uint8Array(ROOM);
  const room = new Uint8Array(ROOM);
  // Both live as long as this lane. The host is asked only here, because it can refuse later, and
  // objects and earlier answers have to be given back even then.
  const from = near?.addressOf(request);
  const to = near?.addressOf(room);
  const enterNear = from !== undefined && to !== undefined ? near?.enter : undefined;
  const fields = new DataView(request.buffer);
  const answers = new DataView(room.buffer);
  function collect(length: number) {
    // Callback arguments are consumed before reentry. Their depth already
    // owns a room, with a real address even for an empty argument tuple.
    const whole = length <= ROOM ? room : new Uint8Array(length);
    if (enterNear && whole === room) enterNear(COLLECT, from!, 0, to!, length);
    else entry(COLLECT, request, 0, whole, length);
    return whole === room ? room.subarray(0, length) : whole;
  }
  return {
    request: () => request,
    fields: () => fields,
    answer: () => answers.getFloat64(0, true),
    enter(call, length, own) {
      if (!enterNear || (own ?? request).length > ROOM)
        return entry(call, length && own ? own : request, length, room, ROOM);
      // Its address would need another question, and nothing here would keep it alive.
      if (own) request.set(own);
      return enterNear(call, from!, length, to!, ROOM);
    },
    reply: (length) => (length <= ROOM ? room.subarray(0, length) : collect(length)),
    collect,
  };
}

/** Nothing may enter a module after a trap, whose memory can be half written. */
export function requireModule(owner: LaneOwner) {
  if (owner.phase === "stopped")
    throw callFailure("The module stopped during an earlier call. Open a new service.", "none");
}

export function wasmLanes(entry: Entry, memory: { readonly buffer: ArrayBuffer }) {
  // A call can grow the memory, which detaches every earlier view.
  const view = (start: number, length: number) => new Uint8Array(memory.buffer, start, length);
  return (depth: number, owner: LaneOwner): Lane => {
    // Reserve and collect also enter Rust. A trap in any lane retires the whole instance.
    const invoke: Entry = (call, from, length, to, capacity) => {
      requireModule(owner);
      try {
        return entry(call, from, length, to, capacity);
      } catch (trap) {
        // First, because too little stack can be left for the rest.
        owner.phase = "stopped";
        owner.interrupt(trap);
        throw trap;
      }
    };
    const reserve = (which: number, size: number) => invoke(RESERVE, 0, size, 0, which);
    let request = reserve(2 * depth, ROOM);
    let reply = reserve(2 * depth + 1, ROOM);
    let fields: DataView | undefined;
    let answers: DataView | undefined;
    const run = (call: number, start: number, length: number) =>
      invoke(call | 0, start | 0, length, reply | 0, ROOM);
    function collect(length: number) {
      // Short callback arguments fit the existing lane. Read its view
      // after entry because Rust can grow memory and detach earlier views.
      const large = length > ROOM;
      const start = large ? reserve(2 * depth + 1, length) : reply;
      invoke(COLLECT, request | 0, 0, start | 0, length);
      if (!large) return view(start, length);
      const own = view(start, length).slice();
      reply = reserve(2 * depth + 1, ROOM);
      return own;
    }
    return {
      request: () => view(request, ROOM),
      fields() {
        if (fields?.buffer !== memory.buffer || fields.byteOffset !== request)
          fields = new DataView(memory.buffer, request, ROOM);
        return fields;
      },
      answer() {
        if (answers?.buffer !== memory.buffer || answers.byteOffset !== reply)
          answers = new DataView(memory.buffer, reply, ROOM);
        return answers.getFloat64(0, true);
      },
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
