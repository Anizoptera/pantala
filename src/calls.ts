import type { ArrayForm, Binding, CallForm, CallTable, NativeSymbols, WasmSource } from "./binding";
import {
  arrayKind,
  byteSpan,
  elementCount,
  isNativeError,
  isPromise,
  isUint8Array,
} from "./brands";
import { callerWithdrawal, hostBinding } from "./acquire";
import type { Withdrawal } from "./withdrawal";
import { addon, library, prepareLibrary } from "./native";
import type { OpenLibrary } from "./native";
import { addonPort, nativePort, wasmPort } from "./calls-port";
import type { PortHost, PortHooks } from "./calls-port";
import { decoder, readValue } from "./calls-values";
import { rollbackBinding } from "./open";
import { stopRetry } from "./retry";
import { moduleBinding } from "./wasm";

// The low bits of the first argument name a function or one of these requests. The rest name the
// port. See calls.rs.
const CALL_BITS = 12;
const COLLECT = 0xfff;
const RESERVE = 0xffe;
const OPEN_PORT = 0xffd;
export const CLOSE_PORT = 0xffc;
export const NEXT_EVENT = 0xffb;
const CANCEL = 0xffa;
const RELEASE_OBJECT = 0xff9;
const ANSWER = 0xff8;
const CONNECT = 0xff7;
const TYPES = 0xff6;
// What the reply bytes are, in the two low bits of the returned number.
const ERROR = 1;
const REFUSED = 2;
const LOST = 3;
// The first byte of an event.
const DONE = 1;
// Ordinary requests and replies fit without an allocation. Larger ones get their own buffer.
export const ROOM = 16_384;
/** What Deno calls the entry it may wait in. */
export const WAIT = "wait";

/** Moves bytes into and out of the memory Rust can reach. */
interface Lane {
  /** Fill this with a request of at most ROOM bytes and enter without passing one. */
  request(): Uint8Array;
  enter(call: number, length: number, request?: Uint8Array): number;
  /** The reply. Valid until the next call. */
  reply(length: number): Uint8Array;
  /** Bytes Rust kept for us. */
  collect(length: number): Uint8Array;
}

const encoder = new TextEncoder();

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

export type Entry = (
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

function wasmLanes(entry: Entry, memory: { readonly buffer: ArrayBuffer }) {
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

/** Prefix bytes with the number Rust looks for first. */
function numbered(number: number, ...parts: Uint8Array[]) {
  const joined = new Uint8Array(parts.reduce((length, part) => length + part.length, 4));
  new DataView(joined.buffer).setUint32(0, number, true);
  let at = 4;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

const address = (value: bigint) => new Uint8Array(new BigUint64Array([value]).buffer);

const ARRAYS = {
  u8: Uint8Array,
  i8: Int8Array,
  u16: Uint16Array,
  i16: Int16Array,
  u32: Uint32Array,
  i32: Int32Array,
  f32: Float32Array,
  f64: Float64Array,
};

/** The memory of an array of these numbers. A list of another kind is copied and checked. */
function arrayBytes(name: string, form: ArrayForm, value: unknown): Uint8Array {
  const Numbers = ARRAYS[form];
  const kind = arrayKind(value);
  const typed = kind !== undefined && ArrayBuffer.isView(value);
  if (typed && kind === Numbers.name) return byteSpan(value);
  // Text or a list in place of bytes is nearly always a mistake.
  if (form === "u8" || !(typed || Array.isArray(value)))
    throw new TypeError("Pass a " + Numbers.name + " to " + name + ".");
  const list = value as ArrayLike<unknown>;
  const copy = new Numbers(typed ? elementCount(value) : list.length);
  for (let index = 0; index < copy.length; index++) {
    // Read once, because reading can run the caller's code.
    const number = list[index];
    if (typeof number === "number") {
      copy[index] = number;
      // A typed array would turn 1.5 or 300 into another integer without a word.
      if (form === "f64" || form === "f32" || copy[index] === number) continue;
    }
    const found = typeof number === "number" ? number : typeof number;
    throw new TypeError(
      name + " did not run: element " + index + " is " + found + ", which is no " + form + ".",
    );
  }
  return new Uint8Array(copy.buffer);
}

// Bit operators would lose the size of an array above 2 GB.
const aligned = (length: number) => Math.ceil(length / 8) * 8;

/** Bytes found inside JSON. */
type Beside = { parts: Uint8Array[]; length: number };

/** Replace bytes at any depth by where they lie beside the JSON, and big integers by their digits. */
function pack(value: unknown, beside: Beside): unknown {
  if (typeof value === "bigint") return String(value);
  if (typeof value !== "object" || value === null) return value;
  if (isUint8Array(value)) {
    const bytes = byteSpan(value);
    const place = [beside.length, bytes.length];
    beside.parts.push(bytes);
    beside.length += bytes.length;
    return place;
  }
  if (Array.isArray(value)) return value.map((item) => pack(item, beside));
  // Objects of the service and dates print themselves.
  if ("toJSON" in value) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, pack(item, beside)]));
}

/** Four zero bytes, which no JSON has, the length of the JSON, the JSON and the bytes. */
function framed(text: string, beside: Beside): Uint8Array {
  const json = encoder.encode(text);
  const frame = new Uint8Array(8 + json.length + beside.length);
  new DataView(frame.buffer).setUint32(4, json.length, true);
  frame.set(json, 8);
  let at = 8 + json.length;
  for (const part of beside.parts) {
    frame.set(part, at);
    at += part.length;
  }
  return frame;
}

/** The service whose arguments are being printed. It accepts only objects of its own. */
let printing: object | undefined;

function print(service: object, value: unknown): string | undefined {
  const outer = printing;
  printing = service;
  try {
    return JSON.stringify(value);
  } finally {
    printing = outer;
  }
}

/** A finished request. Without `bytes` it lies in the shared room. */
type Request = { length: number; bytes?: Uint8Array | undefined };

function encode(
  service: object,
  form: CallForm,
  args: unknown[],
  object: number | undefined,
  share: () => Uint8Array,
): Request {
  const { takes } = form;
  if (args.length > takes.length)
    throw new TypeError(
      form.name + " takes " + takes.length + " arguments, not " + args.length + ".",
    );
  let text = "";
  let frame: Uint8Array | undefined;
  const arrays: Uint8Array[] = [];
  if (takes[0] === "text") {
    const [only] = args;
    // The encoder would replace half of a surrogate pair without a word.
    if (typeof only !== "string" || /\p{Surrogate}/u.test(only))
      throw new TypeError("Pass a well-formed string to " + form.name + ".");
    text = only;
  } else {
    const json: unknown[] = object === undefined ? [] : [object];
    for (const [index, crosses] of takes.entries()) {
      // A missing argument becomes null, which Rust reads as None or refuses.
      if (crosses === "json") json.push(args[index]);
      else if (crosses !== "text") arrays.push(arrayBytes(form.name, crosses, args[index]));
    }
    const beside: Beside = { parts: [], length: 0 };
    if (json.length) text = print(service, form.packs ? pack(json, beside) : json) ?? "";
    if (beside.parts.length) frame = framed(text, beside);
  }
  const [array] = arrays;
  if (!array) {
    if (frame) return { length: frame.length, bytes: frame };
    if (text.length * 3 <= ROOM) return { length: encoder.encodeInto(text, share()).written };
    const bytes = encoder.encode(text);
    return { length: bytes.length, bytes };
  }
  // Rust can read a lone array where it is.
  if (!text && arrays.length === 1) return { length: array.length, bytes: array };
  // The lengths of the arrays, the arrays and the JSON. Each starts at a multiple of eight, so Rust
  // can read numbers in place.
  let at = aligned(4 * arrays.length);
  let room = at + (frame?.length ?? 3 * text.length);
  for (const part of arrays) room += aligned(part.length);
  const own = room > ROOM ? new Uint8Array(room) : undefined;
  const target = own ?? share();
  for (const [index, part] of arrays.entries()) {
    for (let byte = 0; byte < 4; byte++) target[4 * index + byte] = part.length >>> (8 * byte);
    target.set(part, at);
    at += aligned(part.length);
  }
  if (frame) {
    target.set(frame, at);
    at += frame.length;
  } else if (text) at += encoder.encodeInto(text, target.subarray(at)).written;
  return { length: at, bytes: own?.subarray(0, at) };
}

/** A request that nothing the caller does later can change. */
function encodeForLater(
  service: object,
  form: CallForm,
  args: unknown[],
  object: number | undefined,
): Request {
  const room = new Uint8Array(ROOM);
  const { length, bytes = room } = encode(service, form, args, object, () => room);
  return { length, bytes: bytes.slice(0, length) };
}

// Nothing in this instance can run again. A new one can.
const stopped = new WeakSet<object>();
export const moduleStopped = (error: unknown) => isNativeError(error) && stopped.has(error);

function callFailure(message: string, effect: "none" | "uncertain", options?: ErrorOptions) {
  const error = Object.assign(new Error(message, options), { effect });
  return effect === "none" ? error : stopRetry(error);
}

// The low two bits describe the outcome. A negative length would count
// backwards from the end of the reusable buffer, exposing stale bytes.
function receiptOutcome(packed: number) {
  if (!Number.isSafeInteger(packed) || packed < 0)
    throw callFailure("Invalid native call receipt. Do not retry.", "uncertain");
  return packed % 4;
}

// Keep the producer's explanation separate from exceptions raised while
// collecting the reply. This private value never crosses the public API.
class ProducerFailure extends Error {}

// Only the producer can establish refusal. Even a nested call's genuine
// refusal says nothing about the outer call that failed during delivery.
function replyFailure(name: string, outcome: number, cause: unknown) {
  if (outcome > LOST)
    return callFailure(name + " returned an unknown outcome. Do not retry.", "uncertain", {
      cause,
    });
  const refused = outcome === REFUSED;
  const message = name + (refused ? " did not run" : " ran, but its answer is lost");
  const effect = refused ? "none" : "uncertain";
  return isNativeError(cause) && cause instanceof ProducerFailure
    ? callFailure(message + ": " + cause.message, effect)
    : callFailure(message + ".", effect, { cause });
}

// Close after the running callback returned. A host may still be inside the one being closed.
const afterwards = (work: () => void) => void setImmediate(work);

/** One module of an opened service. */
type Part = {
  name: string;
  limits: ReturnType<typeof turnstile> | undefined;
  /** The calls of each class. Those of the module itself have no class. */
  classes: Map<string, [CallForm, number, Part][]>;
};

type Pending = {
  form: CallForm;
  part: Part;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
  /** Free what lived as long as the call. */
  finish(): void;
};

/** What Rust offers of a stream. */
type Source = {
  next(
    signal: AbortSignal,
  ): Promise<{ ok: true; value: unknown[] | ArrayBufferView } | { ok: false; error: null }>;
  close(): void;
};

// Only decoded, never published values enter here. JSON cannot supply a
// callable own property, so a field named "close" cannot impersonate a handle.
// Reuse the abandoned batch as the work list. Byte views have no children.
function discardUnread(batch: unknown[], at: number) {
  const failures: unknown[] = [];
  for (; at < batch.length; at++) {
    const item = batch[at];
    if (!item || typeof item !== "object" || ArrayBuffer.isView(item)) continue;
    if ("close" in item && Object.hasOwn(item, "close") && typeof item.close === "function") {
      try {
        item.close();
      } catch (error) {
        failures.push(error);
      }
    } else {
      for (const child of Object.values(item))
        if (child && typeof child === "object") batch.push(child);
    }
  }
  if (failures.length)
    throw new AggregateError(failures, "Could not release unread stream objects.");
}

function stream(source: Source): AsyncIterableIterator<unknown, undefined> {
  const stop = new AbortController();
  let ready: unknown[] = [];
  let at = 0;
  let open = true;
  let last: Promise<unknown> = Promise.resolve();
  function close() {
    open = false;
    source.close();
  }
  async function take(): Promise<IteratorResult<unknown, undefined>> {
    if (open && at === ready.length) {
      try {
        const answer = await source.next(stop.signal);
        if (!answer.ok) close();
        // An array of numbers is one value, whatever its length.
        else [ready, at] = [ArrayBuffer.isView(answer.value) ? [answer.value] : answer.value, 0];
      } catch (error) {
        // Leaving the loop stops a read on purpose.
        if (open) {
          close();
          throw error;
        }
      }
    }
    // A reply may have settled just before return() cancelled the read.
    if (!open) {
      discardUnread(ready, at);
      ready = [];
      return { done: true, value: undefined };
    }
    const value = ready[at];
    ready[at++] = undefined;
    return { done: false, value };
  }
  return {
    // Readers can ask again before they were answered. Rust would run both reads at once.
    next: () => {
      const taken = last.then(take, take);
      last = taken;
      return taken;
    },
    async return() {
      if (open) {
        try {
          close();
        } finally {
          stop.abort();
          const unread = ready;
          ready = [];
          last = Promise.resolve();
          discardUnread(unread, at);
        }
      }
      return { done: true, value: undefined };
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}

/** Lets this many calls run at once. The others wait, oldest first. */
function turnstile(limit: number) {
  let running = 0;
  // The argument says whether a place is free for it.
  const waiting = new Set<(admitted: boolean) => void>();
  return {
    isFull: () => running >= limit,
    enter: () => void running++,
    /** Give the place of a finished call to the one that waits longest. */
    leave() {
      const [next] = waiting;
      if (next) next(true);
      else running--;
    },
    untilAdmitted(signal: Withdrawal | undefined) {
      return new Promise<boolean>((resolve) => {
        const abort = () => settled(false);
        function settled(admitted: boolean) {
          waiting.delete(settled);
          signal?.forget(abort);
          resolve(admitted);
        }
        waiting.add(settled);
        signal?.watch(abort);
      });
    },
  };
}

/** A table without its interface, which only the compiler reads. */
type RawTable = Pick<CallTable<object>, "symbol" | "types" | "port" | "limit" | "calls" | "parts">;

/** The modules behind a table. */
const partsOf = ({ parts, symbol, types, limit }: RawTable) =>
  parts ?? [{ name: "", symbol, types, limit, first: 0 }];

function declaredModules(table: RawTable) {
  // Old tables have no fingerprint. Their runtime could dispatch TYPES as a
  // user call, so reject the entire offer before any host can initialize.
  const modules = partsOf(table);
  for (const { name, types } of modules) {
    if (!Number.isSafeInteger(types) || types < 0)
      throw new TypeError(
        `Invalid or missing type fingerprint for ${name || "this service"}. Update the Rust crate and JS runtime together, rebuild the library and run cargo test to regenerate the tables.`,
      );
  }
  return modules;
}

/** Streams have a class of their own, which no other module can name. */
const isClass = (on: string | undefined) => on !== undefined && !on.endsWith("()");

export function joinedTable(tables: Readonly<Record<string, RawTable>>) {
  const entries = Object.entries(tables);
  const [first] = entries;
  if (!first) throw new TypeError("Join at least one table.");
  const calls: CallForm[] = [];
  const parts = [];
  const owners = new Map<string, string>();
  for (const [name, table] of entries) {
    if (table.parts) throw new TypeError("Join the tables inside " + name + " here instead.");
    for (const { on = "" } of table.calls.filter((form) => isClass(form.on))) {
      const owner = owners.get(on) ?? name;
      // An answer names only the class.
      if (owner !== name)
        throw new TypeError(owner + " and " + name + " both export " + on + ". Rename one.");
      owners.set(on, name);
    }
    const { symbol, types, limit } = table;
    parts.push({ name, symbol, types, limit, first: calls.length });
    calls.push(...table.calls);
  }
  if (calls.length >= TYPES)
    throw new TypeError("These tables hold " + calls.length + " calls. Join fewer.");
  const port = entries.some(([, table]) => table.port);
  const { symbol, types } = first[1];
  return { symbol, types, port, calls, parts };
}

/**
 * Send each call to the symbol of its module. Every host gets its entry here, so none can skip the
 * check. The symbol names only the signatures. A library with a renamed field has the same one, and
 * its answers would lack that field without a word. `nothing` is an empty buffer on this host.
 */
function checkedEntry(table: RawTable, entries: Entry[], nothing: Uint8Array | number): Entry {
  const parts = partsOf(table);
  for (const [index, { types }] of parts.entries())
    // An addon answers NaN when the symbol differs too.
    if (entries[index]!(TYPES, nothing, 0, nothing, 0) !== types)
      throw new Error(
        "This build and its generated TypeScript come from different source. Rebuild it, and run cargo test to write the TypeScript again.",
      );
  const [only] = entries;
  if (only && entries.length === 1) return only;
  const routes = table.calls.map((_, number) => {
    const index = parts.findLastIndex(({ first }) => first <= number);
    return { entry: entries[index]!, first: parts[index]!.first };
  });
  // Every module answers the requests of the runtime.
  const shared = { entry: entries[0]!, first: 0 };
  return (call, request, length, reply, capacity) => {
    const { entry, first } = routes[call & 0xfff] ?? shared;
    return entry(call - first, request, length, reply, capacity);
  };
}

/** One opened service. The lanes and the port are the only things that differ between hosts. */
function openService<T extends object>(
  table: CallTable<T>,
  makeLane: (depth: number) => Lane,
  makePort: (hooks: PortHooks) => PortHost,
  releaseLibrary?: () => void,
) {
  // A call made inside a callback must not touch the buffers of the call around it.
  const lanes: Lane[] = [];
  let depth = 0;
  const lane = () => (lanes[depth] ??= makeLane(depth));
  let port = 0;
  let host: PortHost | undefined;
  let closing = false;
  const pending = new Map<number, Pending>();
  const functions = new Map<number, (...args: unknown[]) => unknown>();
  let lastFunction = 0;
  /** Stands for this service while arguments are printed. */
  const service = {};
  /** Which calls make up each class, by module and by class alone. */
  const classes = new Map<string, [CallForm, number, Part][]>();
  const parts = partsOf(table).map(({ name, limit, first }, index, all) => {
    const part: Part = {
      name,
      limits: limit === undefined ? undefined : turnstile(limit),
      classes: new Map(),
    };
    for (let number = first; number < (all[index + 1]?.first ?? table.calls.length); number++) {
      const form = table.calls[number]!;
      const on = form.on ?? "";
      const methods = part.classes.get(on) ?? [];
      methods.push([form, number, part]);
      part.classes.set(on, methods);
      if (isClass(form.on)) classes.set(on, methods);
    }
    return part;
  });
  // What a directly called function threw. Its caller gets it back once Rust returned.
  let thrown: { cause: unknown } | undefined;

  function rethrow(name: string) {
    if (thrown) throw stopRetry(asError(thrown.cause, name));
  }

  function request(call: number, bytes: Uint8Array) {
    const current = lane();
    const packed = current.enter(((port << CALL_BITS) | call) >>> 0, bytes.length, bytes);
    const outcome = receiptOutcome(packed);
    const reply = current.reply((packed - outcome) / 4);
    if (outcome)
      throw callFailure(decoder.decode(reply), outcome === REFUSED ? "none" : "uncertain");
    return reply;
  }

  let connected = false;
  function connect(name: string) {
    if (connected || !host?.invoke) return;
    let invoker: bigint;
    try {
      invoker = host.invoke();
    } catch (cause) {
      throw callFailure(
        name +
          " did not run: this host refused to let Rust call a function directly." +
          ("Deno" in globalThis ? " Deno needs --allow-ffi without a file name for that." : ""),
        "none",
        { cause },
      );
    }
    request(CONNECT, address(invoker));
    connected = true;
  }

  function settle(form: CallForm, outcome: number, bytes: Uint8Array, part: Part): unknown {
    if (outcome > LOST) throw new RangeError("Unknown call outcome " + outcome);
    if (outcome >= REFUSED) throw new ProducerFailure(decoder.decode(bytes));
    if (outcome === ERROR) return { ok: false, error: readValue(bytes, hold) };
    const value = read(form, bytes, part);
    return form.fails ? { ok: true, value } : value;
  }

  function read(form: CallForm, bytes: Uint8Array, part: Part): unknown {
    switch (form.returns) {
      case "nothing":
        return undefined;
      case "text":
        return decoder.decode(bytes);
      case "json":
        return readValue(bytes, hold);
      case "object": {
        const id = JSON.parse(decoder.decode(bytes)) as number | null;
        return id === null ? null : wrap(form.object, id, part.classes);
      }
      case "stream":
        return stream(
          wrap(form.object, JSON.parse(decoder.decode(bytes)) as number, part.classes) as Source,
        );
      default: {
        const Numbers = ARRAYS[form.returns];
        const size = Numbers.BYTES_PER_ELEMENT;
        if (bytes.length % size) throw new RangeError("Incomplete native array element.");
        // A large answer has its own memory. A small one sits in a buffer the next call overwrites.
        const own = bytes.length > ROOM && bytes.byteOffset % size === 0 ? bytes : bytes.slice();
        return new Numbers(own.buffer as ArrayBuffer, own.byteOffset, own.length / size);
      }
    }
  }

  // Rust drops an object nobody closed once JavaScript can no longer reach it.
  const forgotten = new FinalizationRegistry(releaseObject);
  function releaseObject(id: number) {
    letGo(RELEASE_OBJECT, numbered(id));
  }
  /** Give something back. A module that stopped has nothing left to release. */
  function letGo(call: number, bytes: Uint8Array) {
    try {
      if (port) request(call, bytes);
    } catch (error) {
      if (!(isNativeError(error) && "effect" in error && error.effect === "none")) throw error;
    }
  }

  /** An object from anywhere in an answer. Its class can belong to any joined module. */
  const hold = (type: string, id: number) => wrap(type, id, classes);

  function wrap(type = "", id: number, from: typeof classes) {
    let open = true;
    const object: Record<string, unknown> = Object.create(null);
    function identify() {
      if (!open) throw callFailure("This " + type + " is closed.", "none");
      // Its number names something else there.
      if (printing && printing !== service)
        throw callFailure("This " + type + " belongs to another opened service.", "none");
      return id;
    }
    for (const [form, number, part] of from.get(type) ?? [])
      object[form.name] = method(form, number, part, identify);
    object.close = () => {
      if (!open) return;
      open = false;
      forgotten.unregister(object);
      releaseObject(id);
    };
    // Lets the object stand in an argument list.
    Object.defineProperty(object, "toJSON", { value: identify });
    forgotten.register(object, id, object);
    return Object.freeze(object);
  }

  function method(form: CallForm, number: number, part: Part, identify?: () => number) {
    // Conversion can run getters. An abort event already delivered there will never
    // reach a new waiter, and a closed service may already have released its port.
    function checkAdmission(signal?: Withdrawal) {
      if (signal?.aborted) throw cancelled(form, false, signal.reason);
      if (closing) throw callFailure("The service is closed.", "none");
      return identify?.();
    }
    const call = (
      args: unknown[],
      use: (outcome: number, bytes: Uint8Array) => unknown,
      prepared?: Request,
      signal?: Withdrawal,
    ) => {
      const object = checkAdmission(signal);
      const outer = thrown;
      thrown = undefined;
      const current = lane();
      depth++;
      try {
        const { length, bytes } =
          prepared ?? encode(service, form, args, object, () => current.request());
        if (!prepared) checkAdmission(signal);
        const packed = current.enter(((port << CALL_BITS) | number) >>> 0, length, bytes);
        rethrow(form.name);
        const outcome = receiptOutcome(packed);
        try {
          return use(outcome, current.reply((packed - outcome) / 4));
        } catch (cause) {
          throw replyFailure(form.name, outcome, cause);
        }
      } finally {
        depth--;
        thrown = outer;
      }
    };
    /** Replace functions by numbers. They live as long as the call. */
    const lend = (args: unknown[]) => {
      if (!form.later && args.some((argument) => typeof argument === "function"))
        connect(form.name);
      const lent: number[] = [];
      for (const [index, argument] of args.entries())
        if (typeof argument === "function") {
          functions.set(++lastFunction, argument as (...args: unknown[]) => unknown);
          lent.push((args[index] = lastFunction));
        }
      return () => lent.forEach((slot) => functions.delete(slot));
    };
    if (!form.later)
      return (...args: unknown[]) => {
        const finish = lend(args);
        try {
          return call(args, (outcome, bytes) => settle(form, outcome, bytes, part));
        } finally {
          finish();
        }
      };
    const position = form.takes.length;
    // Reject instead of throwing, so a caller handles every failure in one place.
    return async (...args: unknown[]) => {
      const [source] = args.splice(position, 1) as [AbortSignal | undefined];
      let signal: Withdrawal | undefined;
      try {
        if (source !== undefined) signal = callerWithdrawal(source);
      } catch (cause) {
        throw new TypeError("Pass an AbortSignal to " + form.name + " last, or nothing.", {
          cause,
        });
      }
      checkAdmission(signal);
      const release = lend(args);
      const limits = form.unlimited ? undefined : part.limits;
      let admitted = false;
      const free = () => {
        release();
        if (admitted) limits?.leave();
      };
      let id: number;
      try {
        let prepared: Request | undefined;
        if (limits?.isFull()) {
          prepared = encodeForLater(service, form, args, identify?.());
          checkAdmission(signal);
          admitted = await limits.untilAdmitted(signal);
        } else if (limits) {
          limits.enter();
          admitted = true;
        }
        const start = (outcome: number, bytes: Uint8Array) =>
          outcome ? settle(form, outcome, bytes, part) : JSON.parse(decoder.decode(bytes));
        id = call(args, start, prepared, signal) as number;
      } catch (error) {
        free();
        throw error;
      }
      return new Promise((resolve, reject) => {
        const abort = () => {
          if (!pending.has(id)) return;
          let didStart: boolean;
          try {
            // Read before reentry. Only an explicit false proves no execution.
            const reply = decoder.decode(request(CANCEL, numbered(id)));
            if (reply !== "true" && reply !== "false")
              throw new Error("Invalid cancellation reply.");
            didStart = reply === "true";
          } catch (cause) {
            // An unconfirmed stop must not interrupt other users of this signal.
            pending.get(id)?.finish();
            reject(
              Object.assign(
                callFailure(
                  form.name + " could not confirm cancellation. Do not retry.",
                  "uncertain",
                  { cause },
                ),
                { name: "AbortError" },
              ),
            );
            return;
          }
          if (didStart && form.endsItself) {
            host?.poke?.();
            return;
          }
          pending.get(id)?.finish();
          reject(cancelled(form, didStart, signal?.reason));
        };
        pending.set(id, {
          form,
          part,
          resolve,
          reject,
          finish() {
            pending.delete(id);
            free();
            signal?.forget(abort);
            if (pending.size) return;
            host?.idle();
            if (closing) shut();
          },
        });
        signal?.watch(abort);
        host?.busy();
        if (signal?.aborted) abort();
      });
    };
  }

  // Runs when Rust says its queue is no longer empty.
  function drain() {
    for (let event; (event = nextEvent())?.length;) receive(event);
  }

  function nextEvent() {
    try {
      // Handling an event can close the port.
      if (port) return request(NEXT_EVENT, new Uint8Array([0]));
    } catch (cause) {
      // The module stopped, so no other answer will come.
      for (const call of pending.values()) {
        call.reject(callFailure(call.form.name + " was interrupted.", "uncertain", { cause }));
        call.finish();
      }
    }
  }

  function receive(event: Uint8Array) {
    const header = new DataView(event.buffer, event.byteOffset, event.length);
    const id = header.getUint32(4, true);
    if (event[0] !== DONE) return void ask(id, header.getUint32(8, true), event.subarray(12));
    const call = pending.get(id);
    if (!call) return;
    const outcome = event[1] ?? LOST;
    try {
      call.resolve(settle(call.form, outcome, event.subarray(8), call.part));
    } catch (error) {
      call.reject(replyFailure(call.form.name, outcome, error));
    }
    call.finish();
  }

  // Rust writes `()`, the tuple of a function without arguments, as null.
  function run(slot: number, json: Uint8Array) {
    const args = readValue(json, hold) as unknown[] | null;
    return functions.get(slot)?.(...(args ?? []));
  }

  // Rust waits for this answer on another thread, so the function can take its time.
  function ask(id: number, slot: number, json: Uint8Array) {
    void (async () => run(slot, json))().then(
      (value) => answer(id, value),
      (error: unknown) => refuse(id, error),
    );
  }

  function answer(id: number, value: unknown) {
    let json: Uint8Array;
    try {
      const beside: Beside = { parts: [], length: 0 };
      const text = print(service, pack(value, beside)) ?? "null";
      json = beside.parts.length ? framed(text, beside) : encoder.encode(text);
    } catch (error) {
      return refuse(id, error);
    }
    if (port) request(ANSWER, numbered(id, new Uint8Array([1]), json));
    host?.poke?.();
  }

  function refuse(id: number, error: unknown) {
    const message = encoder.encode(String(error));
    if (port) request(ANSWER, numbered(id, new Uint8Array([0]), message));
    host?.poke?.();
  }

  // Rust calls this on our own stack. Nothing may be thrown through it.
  function invoke(slot: number, length: number) {
    try {
      const value = run(slot, lane().collect(length));
      if (isPromise(value)) {
        value.catch(() => {});
        throw new TypeError("Rust cannot wait for a promise here. Return the value itself.");
      }
      answer(0, value);
    } catch (cause) {
      thrown ??= { cause };
      refuse(0, cause);
    }
  }

  function shut() {
    letGo(CLOSE_PORT, new Uint8Array(1));
    port = 0;
    host?.close();
    // Rust's own threads outlive their work. Unloading the code under them would crash.
    if (!host) releaseLibrary?.();
  }

  const [exports, ...others] = parts.map((part) => {
    const methods: Record<string, unknown> = Object.create(null);
    for (const [form, number] of part.classes.get("") ?? [])
      methods[form.name] = method(form, number, part);
    return Object.freeze(methods);
  });
  const joined = [exports, ...others].map((methods, index) => [parts[index]?.name, methods]);
  // Finish all fallible projection before Rust retains a callback. Listener
  // startup can still fail after OPEN_PORT, so unwind in normal close order.
  const methods = table.parts ? Object.freeze(Object.fromEntries(joined)) : exports!;
  if (table.port) {
    host = makePort({ drain, invoke });
    try {
      port = JSON.parse(decoder.decode(request(OPEN_PORT, address(host.signal))));
      host.listen(port);
    } catch (error) {
      return rollbackBinding(error, shut);
    }
  }
  return {
    exports: methods,
    /** Refuse new calls now. Release everything once the accepted ones have answered. */
    release() {
      closing = true;
      if (!pending.size) shut();
    },
  };
}

function asError(cause: unknown, name: string) {
  return isNativeError(cause)
    ? cause
    : new Error("A function passed to " + name + " threw.", { cause });
}

function cancelled(form: CallForm, started: boolean, cause: unknown) {
  const error = callFailure(
    form.name + (started ? " was cancelled after it started." : " was cancelled before it ran."),
    started ? "uncertain" : "none",
    { cause },
  );
  return Object.assign(error, { name: "AbortError" });
}

const loaded = (exports: unknown) => exports as never;

// Node starts a waiter for a port even if the first caller is synchronous.
// Check before dlopen. A missing grant after initialization is too late to
// offer another build safely. Existing workers need no new creation grant.
function serviceAccess(
  host: { check(files?: string[]): string | undefined; authorize?: () => boolean },
  port: boolean,
) {
  if (!port || typeof Bun !== "undefined" || "Deno" in globalThis || !process.permission)
    return { ...host, later: true };
  return {
    ...host,
    later: true,
    check: (files?: string[]) =>
      process.permission?.has("worker") ? host.check(files) : "worker permission denied",
  };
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
  const names = declaredModules(table).map(({ symbol }) => symbol);
  const descriptor: Record<string, NativeSymbols[string]> = Object.fromEntries(
    names.map((name) => [name, signature]),
  );
  // Deno can wait on another thread without a callback, and so without a wider grant.
  if ("parameters" in signature) {
    const wait = { ...signature, name: table.symbol, nonblocking: true };
    descriptor[WAIT] = wait;
  }
  const host = library(file, descriptor);
  function acquire() {
    let opened: ReturnType<typeof host.acquire>;
    try {
      opened = host.acquire();
    } catch (cause) {
      throw new Error(
        "Cannot load " + file + ". If it exists, it was built from other source. Rebuild it.",
        { cause },
      );
    }
    return prepareLibrary(opened, prepare);
  }
  function prepare(opened: OpenLibrary) {
    const symbols = opened.exports;
    const entries = names.map((name) => entryOf(symbols, name));
    const entry = checkedEntry(table, entries, new Uint8Array(1));
    return openService(
      table,
      () => nativeLane(entry),
      (hooks) =>
        nativePort(
          hooks,
          {
            file,
            symbols: descriptor,
            symbol: table.symbol,
            exports: symbols,
            entry,
            node: opened.node,
          },
          afterwards,
        ),
      opened.release,
    );
  }
  return hostBinding<T>("FFI", acquire, loaded, serviceAccess(host, table.port));
}

/** The library is loaded as an addon, and its function `serve` forwards each call. */
export function addonCallsBinding<T extends object>(
  file: string,
  serve: string,
  table: CallTable<T>,
  exportsInUse?: () => object,
): Binding<T> {
  const modules = declaredModules(table);
  const host = addon(file, exportsInUse);
  const { symbol } = table;
  function acquire() {
    const { exports } = host.acquire();
    const forward = (exports as Record<string, unknown>)[serve];
    if (typeof forward !== "function") throw new Error("Missing " + serve + " in " + file);
    const entries = modules.map((part): Entry => {
      return (call, request, length, reply, capacity) => {
        // Only a WebAssembly caller passes numbers.
        const [from, to] = [request as Uint8Array, reply as Uint8Array];
        const room = to.subarray(0, capacity);
        return forward(part.symbol, call, from.subarray(0, length), room) as number;
      };
    });
    const entry = checkedEntry(table, entries, new Uint8Array(1));
    return openService(
      table,
      () => nativeLane(entry),
      (hooks) => addonPort(hooks, entry, { file, serve, symbol }),
    );
  }
  return hostBinding<T>("Node-API", acquire, loaded, serviceAccess(host, table.port));
}

export function wasmCallsBinding<T extends object>(
  source: WasmSource | (() => WasmSource),
  table: CallTable<T>,
): Binding<T> {
  const signature = { parameters: ["i32", "i32", "i32", "i32", "i32"], result: "f64" } as const;
  // Every instance shares this import. Only the one that is running can use it.
  let running: PortHooks["invoke"] | undefined;
  const invoke = {
    parameters: ["i32", "i32"],
    result: "void",
    failure: undefined,
    call: (slot: number, length: number) => running?.(slot, length),
  } as const;
  const modules = declaredModules(table);
  return moduleBinding(
    source,
    Object.fromEntries(modules.map(({ symbol }) => [symbol, signature])),
    { native_boundary: { invoke } },
    (exports, instance) => {
      const { memory } = instance;
      if (!memory) throw new Error("The module does not export its memory.");
      const entries = modules.map(({ symbol }) => entryOf(exports, symbol));
      const raw = checkedEntry(table, entries, 0);
      let own: PortHooks["invoke"] | undefined;
      const entry: Entry = (...args) => {
        const outer = running;
        running = own;
        try {
          return raw(...args);
        } finally {
          running = outer;
        }
      };
      const service = openService(table, wasmLanes(entry, memory), (hooks) => {
        own = hooks.invoke;
        return wasmPort(hooks);
      });
      instance.release = service.release;
      return service.exports;
    },
    true,
  ) as Binding<T>;
}
