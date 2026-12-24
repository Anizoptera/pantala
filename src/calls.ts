import type { ArrayForm, Binding, CallForm, CallTable, NativeSymbols } from "./binding";
import { isNativeError, isPromise } from "node:util/types";
import { hostBinding } from "./acquire";
import { addon, library } from "./native";
import { addonPort, nativePort, wasmPort } from "./calls-port";
import type { PortHost, PortHooks } from "./calls-port";
import { readRows } from "./calls-rows";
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
// Rust strings can start with a byte order mark. The default decoder drops it.
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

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
  const typed = ArrayBuffer.isView(value);
  if (typed && (value as Uint8Array)[Symbol.toStringTag] === Numbers.name)
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  // Text or a list in place of bytes is nearly always a mistake.
  if (form === "u8" || !(typed || Array.isArray(value)))
    throw new TypeError("Pass a " + Numbers.name + " to " + name + ".");
  const list = value as ArrayLike<unknown>;
  const copy = new Numbers(list.length);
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

/** A finished request. Without `bytes` it lies in the shared room. */
type Request = { length: number; bytes?: Uint8Array | undefined };

function encode(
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
    if (json.length) text = JSON.stringify(json);
  }
  const [array] = arrays;
  if (!array) {
    if (text.length * 3 <= ROOM) return { length: encoder.encodeInto(text, share()).written };
    const bytes = encoder.encode(text);
    return { length: bytes.length, bytes };
  }
  // Rust can read a lone array where it is.
  if (!text && arrays.length === 1) return { length: array.length, bytes: array };
  // The lengths of the arrays, the arrays and the JSON. Each starts at a multiple of eight, so Rust
  // can read numbers in place.
  let at = aligned(4 * arrays.length);
  let room = at + 3 * text.length;
  for (const part of arrays) room += aligned(part.length);
  const own = room > ROOM ? new Uint8Array(room) : undefined;
  const target = own ?? share();
  for (const [index, part] of arrays.entries()) {
    for (let byte = 0; byte < 4; byte++) target[4 * index + byte] = part.length >>> (8 * byte);
    target.set(part, at);
    at += aligned(part.length);
  }
  if (text) at += encoder.encodeInto(text, target.subarray(at)).written;
  return { length: at, bytes: own?.subarray(0, at) };
}

/** A request that nothing the caller does later can change. */
function encodeForLater(form: CallForm, args: unknown[], object: number | undefined): Request {
  const room = new Uint8Array(ROOM);
  const { length, bytes = room } = encode(form, args, object, () => room);
  return { length, bytes: bytes.slice(0, length) };
}

// Nothing in this instance can run again. A new one can.
const stopped = new WeakSet<object>();
export const moduleStopped = (error: unknown) => isNativeError(error) && stopped.has(error);

function callFailure(message: string, effect: "none" | "uncertain", options?: ErrorOptions) {
  const error = Object.assign(new Error(message, options), { effect });
  return effect === "none" ? error : stopRetry(error);
}

// Close after the running callback returned. A host may still be inside the one being closed.
const afterwards = (work: () => void) => void setImmediate(work);

type Pending = {
  form: CallForm;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
  /** Free what lived as long as the call. */
  finish(): void;
};

/** What Rust offers of a stream. */
type Source = {
  next(
    signal: AbortSignal,
  ): Promise<{ ok: true; value: ArrayLike<unknown> } | { ok: false; error: null }>;
  close(): void;
};

function stream(source: Source): AsyncIterableIterator<unknown, undefined> {
  const stop = new AbortController();
  let ready: ArrayLike<unknown> = [];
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
    return open ? { done: false, value: ready[at++] } : { done: true, value: undefined };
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
        close();
        stop.abort();
      }
      return { done: true, value: undefined };
    },
    [Symbol.asyncIterator]() {
      return this;
    },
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
  let running = 0;
  // Calls above the limit, oldest first. The argument says whether a place is free for it.
  const waiting = new Set<(admitted: boolean) => void>();

  /** Give the place of a finished call to the one that waits longest. */
  function leave() {
    const [next] = waiting;
    if (next) next(true);
    else running--;
  }

  function untilAdmitted(signal: AbortSignal | undefined) {
    return new Promise<boolean>((resolve) => {
      const abort = () => settled(false);
      function settled(admitted: boolean) {
        waiting.delete(settled);
        signal?.removeEventListener("abort", abort);
        resolve(admitted);
      }
      waiting.add(settled);
      signal?.addEventListener("abort", abort);
    });
  }
  // What a directly called function threw. Its caller gets it back once Rust returned.
  let thrown: { cause: unknown } | undefined;

  function rethrow(name: string) {
    if (thrown) throw stopRetry(asError(thrown.cause, name));
  }

  function request(call: number, bytes: Uint8Array) {
    const current = lane();
    const packed = current.enter(((port << CALL_BITS) | call) >>> 0, bytes.length, bytes);
    const outcome = packed % 4;
    const reply = current.reply((packed - outcome) / 4);
    if (outcome)
      throw callFailure(decoder.decode(reply), outcome === REFUSED ? "none" : "uncertain");
    return reply;
  }

  if (table.port) {
    host = makePort({ drain, invoke });
    try {
      port = JSON.parse(decoder.decode(request(OPEN_PORT, address(host.signal))));
      host.listen(port);
    } catch (error) {
      host.close();
      throw error;
    }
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

  function settle(form: CallForm, outcome: number, bytes: Uint8Array): unknown {
    if (outcome === REFUSED)
      throw callFailure(form.name + " did not run: " + decoder.decode(bytes), "none");
    if (outcome === LOST)
      throw callFailure(
        form.name + " ran, but its answer is lost: " + decoder.decode(bytes),
        "uncertain",
      );
    if (outcome === ERROR) return { ok: false, error: JSON.parse(decoder.decode(bytes)) };
    const value = read(form, bytes);
    return form.fails ? { ok: true, value } : value;
  }

  function read(form: CallForm, bytes: Uint8Array): unknown {
    switch (form.returns) {
      case "nothing":
        return undefined;
      case "text":
        return decoder.decode(bytes);
      case "json":
        return JSON.parse(decoder.decode(bytes));
      case "list":
        return readRows(bytes) ?? JSON.parse(decoder.decode(bytes));
      case "object": {
        const id = JSON.parse(decoder.decode(bytes)) as number | null;
        return id === null ? null : wrap(form.object, id);
      }
      case "stream":
        return stream(wrap(form.object, JSON.parse(decoder.decode(bytes)) as number) as Source);
      default: {
        const Numbers = ARRAYS[form.returns];
        const size = Numbers.BYTES_PER_ELEMENT;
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

  function wrap(type: string | undefined, id: number) {
    let open = true;
    const object: Record<string, unknown> = Object.create(null);
    function identify() {
      if (!open) throw callFailure("This " + type + " is closed.", "none");
      return id;
    }
    table.calls.forEach((form, number) => {
      if (form.on === type) object[form.name] = method(form, number, identify);
    });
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

  function method(form: CallForm, number: number, identify?: () => number) {
    const call = (
      args: unknown[],
      use: (outcome: number, bytes: Uint8Array) => unknown,
      prepared?: Request,
    ) => {
      if (closing) throw callFailure("The service is closed.", "none");
      const object = identify?.();
      const outer = thrown;
      thrown = undefined;
      const current = lane();
      depth++;
      try {
        const { length, bytes } = prepared ?? encode(form, args, object, () => current.request());
        const packed = current.enter(((port << CALL_BITS) | number) >>> 0, length, bytes);
        rethrow(form.name);
        const outcome = packed % 4;
        try {
          return use(outcome, current.reply((packed - outcome) / 4));
        } catch (cause) {
          if (isNativeError(cause) && "effect" in cause) throw cause;
          // Rust is done. Only fetching its answer failed, for example for lack of memory.
          if (outcome === REFUSED)
            throw callFailure(form.name + " did not run.", "none", { cause });
          throw callFailure(form.name + " ran, but its answer is lost.", "uncertain", { cause });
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
          return call(args, (outcome, bytes) => settle(form, outcome, bytes));
        } finally {
          finish();
        }
      };
    const position = form.takes.length;
    // Reject instead of throwing, so a caller handles every failure in one place.
    return async (...args: unknown[]) => {
      const [signal] = args.splice(position, 1) as [AbortSignal | undefined];
      if (signal !== undefined && typeof signal?.aborted !== "boolean")
        throw new TypeError("Pass an AbortSignal to " + form.name + " last, or nothing.");
      if (signal?.aborted) throw cancelled(form, false, signal.reason);
      const release = lend(args);
      const limited = table.limit !== undefined && !form.unlimited;
      let admitted = false;
      const free = () => {
        release();
        if (admitted) leave();
      };
      let id: number;
      try {
        let prepared: Request | undefined;
        if (limited && running >= table.limit) {
          prepared = encodeForLater(form, args, identify?.());
          admitted = await untilAdmitted(signal);
          if (signal?.aborted) throw cancelled(form, false, signal.reason);
        } else if (limited) {
          running++;
          admitted = true;
        }
        const start = (outcome: number, bytes: Uint8Array) =>
          outcome ? settle(form, outcome, bytes) : JSON.parse(decoder.decode(bytes));
        id = call(args, start, prepared) as number;
      } catch (error) {
        free();
        throw error;
      }
      return new Promise((resolve, reject) => {
        const abort = () => {
          if (!pending.has(id)) return;
          const started = request(CANCEL, numbered(id));
          // Read the reply before anything else enters.
          const didStart = decoder.decode(started) === "true";
          if (didStart && form.endsItself) {
            host?.poke?.();
            return;
          }
          pending.get(id)?.finish();
          reject(cancelled(form, didStart, signal?.reason));
        };
        pending.set(id, {
          form,
          resolve,
          reject,
          finish() {
            pending.delete(id);
            free();
            signal?.removeEventListener("abort", abort);
            if (pending.size) return;
            host?.idle();
            if (closing) shut();
          },
        });
        signal?.addEventListener("abort", abort);
        host?.busy();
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
    try {
      call.resolve(settle(call.form, event[1] ?? LOST, event.subarray(8)));
    } catch (error) {
      call.reject(error);
    }
    call.finish();
  }

  // Rust waits for this answer on another thread, so the function can take its time.
  function ask(id: number, slot: number, json: Uint8Array) {
    const args = JSON.parse(decoder.decode(json)) as unknown[];
    void (async () => functions.get(slot)?.(...args))().then(
      (value) => answer(id, value),
      (error: unknown) => refuse(id, error),
    );
  }

  function answer(id: number, value: unknown) {
    let json: Uint8Array;
    try {
      json = encoder.encode(JSON.stringify(value) ?? "null");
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
      const args = JSON.parse(decoder.decode(lane().collect(length))) as unknown[];
      const value = functions.get(slot)?.(...args);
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

  const methods: Record<string, unknown> = Object.create(null);
  table.calls.forEach((form, number) => {
    if (!form.on) methods[form.name] = method(form, number);
  });
  return {
    exports: Object.freeze(methods),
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
  const symbols: Record<string, NativeSymbols[string]> = { [table.symbol]: signature };
  // Deno can wait on another thread without a callback, and so without a wider grant.
  if ("parameters" in signature) {
    const wait = { ...signature, name: table.symbol, nonblocking: true };
    symbols[WAIT] = wait;
  }
  const host = library(file, symbols);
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
    const entry = entryOf(opened.exports, table.symbol);
    return openService(
      table,
      () => nativeLane(entry),
      (hooks) =>
        nativePort(
          hooks,
          {
            file,
            symbols,
            symbol: table.symbol,
            exports: opened.exports,
            entry,
            node: opened.node,
          },
          afterwards,
        ),
      opened.release,
    );
  }
  return hostBinding<T>("FFI", acquire, loaded, { ...host, later: true });
}

/** The library is loaded as an addon, and its function `serve` forwards each call. */
export function addonCallsBinding<T extends object>(
  file: string,
  serve: string,
  table: CallTable<T>,
  exportsInUse?: () => object,
): Binding<T> {
  const host = addon(file, exportsInUse);
  const { symbol } = table;
  function acquire() {
    const { exports } = host.acquire();
    const forward = (exports as Record<string, unknown>)[serve];
    if (typeof forward !== "function") throw new Error("Missing " + serve + " in " + file);
    const entry: Entry = (call, request, length, reply, capacity) => {
      // Only a WebAssembly caller passes numbers.
      const [from, to] = [request as Uint8Array, reply as Uint8Array];
      return forward(symbol, call, from.subarray(0, length), to.subarray(0, capacity)) as number;
    };
    // The symbol names the source. There is nothing to collect yet, so this only compares it.
    if (Number.isNaN(entry(COLLECT, new Uint8Array(1), 0, new Uint8Array(1), 0)))
      throw new Error(file + " was built from other source. Rebuild it.");
    return openService(
      table,
      () => nativeLane(entry),
      (hooks) => addonPort(hooks, entry, { file, serve, symbol }),
    );
  }
  return hostBinding<T>("Node-API", acquire, loaded, { ...host, later: true });
}

export function wasmCallsBinding<T extends object>(
  bytes: Uint8Array,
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
  return moduleBinding(
    bytes,
    { [table.symbol]: signature },
    { native_boundary: { invoke } },
    (exports, instance) => {
      const { memory } = instance;
      if (!memory) throw new Error("The module does not export its memory.");
      const raw = entryOf(exports, table.symbol);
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
