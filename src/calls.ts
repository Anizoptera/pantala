import type { Binding, CallForm, CallTable } from "./binding";
import { isUint8Array } from "node:util/types";
import { hostBinding } from "./acquire";
import { library } from "./native";
import { stopRetry } from "./retry";
import { moduleBinding } from "./wasm";

// Call numbers no function has. See calls.rs.
const COLLECT = -1;
const RESERVE = -2;
// What the reply bytes are, in the two low bits of the returned number.
const ERROR = 1;
const REFUSED = 2;
const LOST = 3;
// Ordinary requests and replies fit without an allocation. Larger ones get their own buffer.
const ROOM = 16_384;

/** Moves bytes into and out of the memory Rust can reach. */
interface Lane {
  /** Fill this with a request of at most ROOM bytes and enter without passing one. */
  request(): Uint8Array;
  enter(call: number, length: number, request?: Uint8Array): number;
  /** The reply. Valid until the next call. */
  reply(length: number): Uint8Array;
}

const encoder = new TextEncoder();
// Rust strings can start with a byte order mark. The default decoder drops it.
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

type Entry = (
  call: number,
  request: Uint8Array | number,
  requestLength: number,
  reply: Uint8Array | number,
  capacity: number,
) => number;

function entryOf(exports: unknown, symbol: string) {
  const entry: unknown = (exports as Record<string, unknown>)[symbol];
  if (typeof entry !== "function") throw new Error("Missing " + symbol);
  return entry as Entry;
}

function nativeLane(entry: Entry): Lane {
  const request = new Uint8Array(ROOM);
  const room = new Uint8Array(ROOM);
  return {
    request: () => request,
    enter: (call, length, own) =>
      // An empty array can have no address, so lend ours.
      entry(call >>> 0, length && own ? own : request, length, room, ROOM),
    reply(length) {
      if (length <= ROOM) return room.subarray(0, length);
      const whole = new Uint8Array(length);
      entry(COLLECT >>> 0, request, 0, whole, length);
      return whole;
    },
  };
}

function wasmLane(entry: Entry, memory: { readonly buffer: ArrayBuffer }): Lane {
  const reserve = (which: 0 | 1, size: number) => entry(RESERVE, 0, size, 0, which);
  let [request, reply] = [reserve(0, ROOM), reserve(1, ROOM)];
  // A trap abandons Rust in the middle of its work, so nothing in this instance can be trusted.
  let inside = false;
  function run(call: number, start: number, length: number) {
    if (inside)
      throw callFailure("The module stopped during an earlier call. Open a new service.", "none");
    inside = true;
    const answer = entry(call, start | 0, length, reply | 0, ROOM);
    inside = false;
    return answer;
  }
  // A call can grow the memory, which detaches every earlier view.
  const view = (start: number, length: number) => new Uint8Array(memory.buffer, start, length);
  return {
    request: () => view(request, ROOM),
    enter(call, length, own) {
      if (!own) return run(call, request, length);
      const start = length > ROOM ? reserve(0, length) : request;
      view(start, length).set(own);
      const answer = run(call, start, length);
      if (start !== request) request = reserve(0, ROOM);
      return answer;
    },
    reply(length) {
      if (length <= ROOM) return view(reply, length);
      const start = reserve(1, length);
      entry(COLLECT, request | 0, 0, start | 0, length);
      const whole = view(start, length).slice();
      reply = reserve(1, ROOM);
      return whole;
    },
  };
}

function send(lane: Lane, number: number, form: CallForm, args: unknown[]) {
  const { takes, bytes } = form;
  const expected = (takes === "text" ? 1 : takes) + Number(bytes);
  if (args.length > expected)
    throw new TypeError(form.name + " takes " + expected + " arguments, not " + args.length + ".");
  let text = "";
  if (takes === "text") {
    const [only] = args;
    // The encoder would replace half of a surrogate pair without a word.
    if (typeof only !== "string" || /\p{Surrogate}/u.test(only))
      throw new TypeError("Pass a well-formed string to " + form.name + ".");
    text = only;
  } else if (takes) {
    const json = args.slice(0, takes);
    // A missing argument becomes null, which Rust reads as None or refuses.
    json.length = takes;
    text = JSON.stringify(json);
  }
  if (!bytes) {
    if (text.length * 3 <= ROOM)
      return lane.enter(number, encoder.encodeInto(text, lane.request()).written);
    const encoded = encoder.encode(text);
    return lane.enter(number, encoded.length, encoded);
  }
  const raw = args[expected - 1];
  if (!isUint8Array(raw)) throw new TypeError("Pass a Uint8Array to " + form.name + " last.");
  if (!takes) return lane.enter(number, raw.length, raw);
  const json = encoder.encode(text);
  const joined = new Uint8Array(4 + json.length + raw.length);
  new DataView(joined.buffer).setUint32(0, json.length, true);
  joined.set(json, 4);
  joined.set(raw, 4 + json.length);
  return lane.enter(number, joined.length, joined);
}

function callFailure(message: string, effect: "none" | "uncertain") {
  const error = Object.assign(new Error(message), { effect });
  return effect === "none" ? error : stopRetry(error);
}

function service<T extends object>(table: CallTable<T>, lane: Lane): T {
  const methods: Record<string, (...args: unknown[]) => unknown> = Object.create(null);
  table.calls.forEach((form, number) => {
    methods[form.name] = (...args) => {
      const answer = send(lane, number, form, args);
      const outcome = answer % 4;
      const bytes = lane.reply((answer - outcome) / 4);
      if (outcome === REFUSED)
        throw callFailure(form.name + " did not run: " + decoder.decode(bytes), "none");
      if (outcome === LOST)
        throw callFailure(
          form.name + " ran, but its answer is lost: " + decoder.decode(bytes),
          "uncertain",
        );
      if (outcome === ERROR) return { ok: false, error: JSON.parse(decoder.decode(bytes)) };
      const value = read(form.returns, bytes);
      return form.fails ? { ok: true, value } : value;
    };
  });
  return Object.freeze(methods) as T;
}

function read(returns: CallForm["returns"], bytes: Uint8Array): unknown {
  switch (returns) {
    case "nothing":
      return undefined;
    case "text":
      return decoder.decode(bytes);
    case "bytes":
      return bytes.length > ROOM ? bytes : bytes.slice();
    case "json":
      return JSON.parse(decoder.decode(bytes));
  }
}

export function nativeCallsBinding<T extends object>(
  file: string,
  table: CallTable<T>,
): Binding<T> {
  const signature =
    typeof Bun !== "undefined"
      ? { args: ["u32", "ptr", "u32", "ptr", "u32"], returns: "f64" }
      : "Deno" in globalThis
        ? { parameters: ["u32", "buffer", "u32", "buffer", "u32"], result: "f64" }
        : { arguments: ["uint32", "buffer", "uint32", "buffer", "uint32"], return: "float64" };
  const host = library(file, { [table.symbol]: signature });
  return hostBinding<T>(
    "FFI",
    () => {
      try {
        return host.acquire();
      } catch (cause) {
        throw new Error(
          "Cannot load " + file + ". If it exists, it was built from other source. Rebuild it.",
          { cause },
        );
      }
    },
    (exports) => service(table, nativeLane(entryOf(exports, table.symbol))),
    host,
  );
}

export function wasmCallsBinding<T extends object>(
  bytes: Uint8Array,
  table: CallTable<T>,
): Binding<T> {
  const signature = { parameters: ["i32", "i32", "i32", "i32", "i32"], result: "f64" } as const;
  return moduleBinding(bytes, { [table.symbol]: signature }, {}, (exports, memory) => {
    if (!memory) throw new Error("The module does not export its memory.");
    return service(table, wasmLane(entryOf(exports, table.symbol), memory));
  }) as Binding<T>;
}
