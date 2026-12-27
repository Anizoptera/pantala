import type { Binding, CallForm, CallTable, NativeSymbols, WasmSource } from "./binding";
import { isNativeError, isPromise } from "./brands";
import { ARRAYS, ROOM, callbackAnswer, callbackFailure, encode, printing } from "./calls-input";
import type { Request } from "./calls-input";
import { callerWithdrawal, hostBinding } from "./acquire";
import type { Withdrawal } from "./withdrawal";
import { inputBudget, moduleQueue } from "./calls-queue";
import { addon, library, prepareLibrary } from "./native";
import type { OpenLibrary } from "./native";
import { addonPort, nativePort, nextTurn, turnEnds, wasmPort } from "./calls-port";
import type { PortHost, PortHooks } from "./calls-port";
import { decoder, discardUnread, readValue } from "./calls-values";
import { rollbackBinding } from "./open";
import { closedByUsing } from "./ownership";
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
const ASKED = 2;
const STOPPED = 3;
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

/** The number, then a byte that asks for more where a request offers it. */
function encodedId(id: number, extra = 0) {
  const bytes = new Uint8Array(5);
  new DataView(bytes.buffer).setUint32(0, id, true);
  bytes[4] = extra;
  return bytes;
}

const address = (value: bigint) => new Uint8Array(new BigUint64Array([value]).buffer);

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
  reserve: ReturnType<typeof moduleQueue> | undefined;
  input: ReturnType<typeof inputBudget>;
  /** The calls of each class. Those of the module itself have no class. */
  classes: Map<string, [CallForm, number, Part][]>;
};

type Pending = {
  form: CallForm;
  part: Part;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
  /** Free what lived as long as the call. Its place stays taken while its work `runsOn`. */
  finish(runsOn?: boolean): void;
};

/** What Rust offers of a stream. */
type Source = {
  next(
    signal: AbortSignal,
  ): Promise<{ ok: true; value: unknown[] | ArrayBufferView } | { ok: false; error: null }>;
  close(): void;
};

function stream(source: Source): AsyncIterableIterator<unknown, undefined> {
  const stop = new AbortController();
  let ready: unknown[] = [];
  let at = 0;
  let open = true;
  let last: Promise<unknown> = Promise.resolve();
  let reading = 0;
  function close() {
    open = false;
    source.close();
  }
  async function take(): Promise<IteratorResult<unknown, undefined>> {
    try {
      return await read();
    } finally {
      reading--;
    }
  }
  async function read(): Promise<IteratorResult<unknown, undefined>> {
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
    // Readers can ask again before they were answered. Rust would run both reads at once. The first
    // goes out now, so closing the service right after it does not refuse it.
    next: () => {
      const taken = reading++ ? last.then(take, take) : take();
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

/** A table without its interface, which only the compiler reads. */
type RawTable = Pick<
  CallTable<object>,
  "symbol" | "types" | "port" | "limit" | "inputLimit" | "calls" | "parts"
>;

/** The modules behind a table. */
const partsOf = ({ parts, symbol, types, limit, inputLimit }: RawTable) =>
  parts ?? [{ name: "", symbol, types, limit, inputLimit, first: 0 }];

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
    const { symbol, types, limit, inputLimit } = table;
    parts.push({ name, symbol, types, limit, inputLimit, first: calls.length });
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
  for (const [index, { name, types }] of parts.entries())
    // An addon answers NaN when the symbol differs too.
    if (entries[index]!(TYPES, nothing, 0, nothing, 0) !== types)
      throw new Error(
        `Type mismatch for ${name || "this service"}. The library and TypeScript came from different source. Check which library loaded. Rebuild it and run cargo test to regenerate the tables.`,
      );
  const [only] = entries;
  if (only && entries.length === 1) return only;
  // Snapshot each offset once. A later edit to the caller's table must
  // never redirect a live call. The join groups consecutive call numbers.
  const shared = { entry: entries[0]!, first: 0 };
  let route = shared;
  let next = 1;
  const routes = table.calls.map((_, number) => {
    // Empty modules can share a start with the following module.
    while (parts[next]?.first === number) {
      route = { entry: entries[next]!, first: number };
      next++;
    }
    return route;
  });
  return (call, request, length, reply, capacity) => {
    // Runtime requests use the first module. Subtraction preserves the port bits.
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
  /** How to free the place of each cancelled call whose work has not ended. */
  const leaving = new Map<number, () => void>();
  /**
   * Calls that were let in and have not ended, made on the service or on one of its objects. Only
   * this count decides when the port and the library may go and when the process may end.
   */
  let accepted = 0;
  let awake = false;
  function stayAwake() {
    awake = true;
    host?.busy();
  }
  function ended() {
    if (--accepted) return;
    if (closing) shut();
    else if (awake) {
      awake = false;
      host?.idle();
    }
  }
  function submissionId(outcome: number, bytes: Uint8Array): number {
    if (outcome >= REFUSED) throw new ProducerFailure(decoder.decode(bytes));
    // Rust writes a positive u32 in decimal. Rounding or truncating a damaged
    // key could cancel another call, as could replacing its live recipient.
    let id = 0;
    if (outcome === 0 && bytes.length <= 10 && bytes[0] !== 48) {
      for (const byte of bytes) {
        if (byte < 48 || byte > 57) throw new RangeError("Expected a decimal native call ID.");
        id = id * 10 + byte - 48;
      }
    }
    if (!id || id > 0xffff_ffff || pending.has(id))
      throw new RangeError("Invalid or duplicate native call ID.");
    return id;
  }
  const functions = new Map<number, (...args: unknown[]) => unknown>();
  let lastFunction = 0;
  /** Stands for this service while arguments are printed. */
  const service = {};
  /** Which calls make up each class, by module and by class alone. */
  const classes = new Map<string, [CallForm, number, Part][]>();
  const parts = partsOf(table).map(({ name, limit, inputLimit, first }, index, all) => {
    const part: Part = {
      name,
      reserve: limit === undefined ? undefined : moduleQueue(limit),
      input: inputBudget(inputLimit),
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
    if (outcome === ERROR) return { ok: false, error: readValue(bytes, handles) };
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
        return readValue(bytes, handles);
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
    letGo(RELEASE_OBJECT, encodedId(id));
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
  const handles = {
    wrap: (type: string, id: number) => wrap(type, id, classes),
    release: releaseObject,
  };

  function wrap(type = "", id: number, from: typeof classes) {
    let open = true;
    const object: Record<string, unknown> = Object.create(closedByUsing);
    function identify() {
      if (!open) throw callFailure("This " + type + " is closed.", "none");
      // Its number names something else there.
      if (printing && printing !== service)
        throw callFailure("This " + type + " belongs to another opened service.", "none");
      return id;
    }
    function close() {
      if (!open) return;
      open = false;
      forgotten.unregister(object);
      releaseObject(id);
    }
    // Rust relinquished this ID with the reply. Until the caller receives
    // the wrapper, even failure inside registration must return it here.
    try {
      for (const [form, number, part] of from.get(type) ?? [])
        object[form.name] = method(form, number, part, identify);
      object.close = close;
      // Lets the object stand in an argument list.
      Object.defineProperty(object, "toJSON", { value: identify });
      Object.freeze(object);
      forgotten.register(object, id, object);
      return object;
    } catch (error) {
      return rollbackBinding(error, close);
    }
  }

  // Only calls lending functions need slots. One service owns the registry
  // across reentrant calls, but each call releases only its own numbers.
  function lend(form: CallForm, args: unknown[]) {
    let slots: number[] | undefined;
    for (const [index, crosses] of form.takes.entries()) {
      if (crosses !== "function") continue;
      const argument = args[index];
      if (typeof argument !== "function") {
        reclaim(slots);
        throw new TypeError(
          "Pass a function to " + form.name + " as argument " + (index + 1) + ".",
        );
      }
      if (!slots && !form.later) connect(form.name);
      functions.set(++lastFunction, argument as (...args: unknown[]) => unknown);
      args[index] = lastFunction;
      (slots ??= []).push(lastFunction);
    }
    return slots;
  }
  function reclaim(slots?: number[]) {
    if (slots) for (const slot of slots) functions.delete(slot);
  }

  function method(form: CallForm, number: number, part: Part, identify?: () => number) {
    /** Every call that gets past this has to reach `ended`. */
    function letIn(signal?: Withdrawal) {
      if (closing) throw callFailure("The service is closed.", "none");
      stillWanted(signal);
      accepted++;
    }
    // Conversion can run getters, and a wait can take any time. Either can cancel the call or close
    // its object. An abort event already delivered there will never reach a new waiter.
    function stillWanted(signal?: Withdrawal) {
      if (signal?.aborted) throw cancelled(form, false, signal.reason);
      return identify?.();
    }
    const call = <Result>(
      args: unknown[],
      use: (outcome: number, bytes: Uint8Array) => Result,
      prepared?: Request,
      signal?: Withdrawal,
      admit?: (bytes: number) => void,
    ) => {
      const object = stillWanted(signal);
      const outer = thrown;
      thrown = undefined;
      const current = lane();
      depth++;
      try {
        const { length, bytes } =
          prepared ?? encode(service, form, args, object, () => current.request());
        if (!prepared) {
          stillWanted(signal);
          admit?.(length);
        }
        const packed = current.enter(((port << CALL_BITS) | number) >>> 0, length, bytes);
        rethrow(form.name);
        const outcome = receiptOutcome(packed);
        try {
          return use(outcome, current.reply((packed - outcome) / 4));
        } catch (cause) {
          if (form.later && outcome < REFUSED)
            throw callFailure(
              form.name + " returned an invalid call ID. Do not retry.",
              "uncertain",
              { cause },
            );
          throw replyFailure(form.name, outcome, cause);
        }
      } finally {
        depth--;
        thrown = outer;
      }
    };
    if (!form.later) {
      const directReply = (outcome: number, bytes: Uint8Array) =>
        settle(form, outcome, bytes, part);
      return (...args: unknown[]) => {
        letIn();
        let slots: number[] | undefined;
        try {
          slots = lend(form, args);
          return call(args, directReply);
        } finally {
          reclaim(slots);
          ended();
        }
      };
    }
    const position = form.takes.length;
    const reserve = form.unlimited ? undefined : part.reserve;
    // Reject instead of throwing, so a caller handles every failure in one place.
    return async (...args: unknown[]) => {
      const source =
        args.length === position + 1 ? (args.pop() as AbortSignal | undefined) : undefined;
      let signal: Withdrawal | undefined;
      try {
        if (source !== undefined) signal = callerWithdrawal(source);
      } catch (cause) {
        throw new TypeError("Pass an AbortSignal to " + form.name + " last, or nothing.", {
          cause,
        });
      }
      letIn(signal);
      let slots: number[] | undefined;
      let turn: ReturnType<NonNullable<typeof reserve>> | undefined;
      let holds: number | undefined;
      // The size is known only once the arguments are converted. Nothing entered Rust before that.
      const admit = (bytes: number) => {
        // A reader that cannot read on would never make room.
        if (form.unlimited) return;
        if (!part.input.take(bytes))
          throw callFailure(
            form.name +
              " did not run: the arguments of calls that have not ended fill the inputLimit. Await some of them first.",
            "none",
          );
        holds = bytes;
      };
      /** Its functions and arguments end with the promise. Its place ends with the work. */
      const end = (stillRuns?: number) => {
        reclaim(slots);
        if (holds !== undefined) part.input.give(holds);
        if (turn && stillRuns !== undefined) leaving.set(stillRuns, () => turn?.release());
        else turn?.release();
        ended();
      };
      let id: number;
      try {
        slots = lend(form, args);
        turn = reserve?.(signal);
        let prepared: Request | undefined;
        if (turn?.ready) {
          prepared = encode(service, form, args, identify?.());
          admit(prepared.length);
          // A small subview may keep a much larger caller buffer alive.
          args.length = 0;
          stayAwake();
          await turn.ready;
        }
        id = call(args, submissionId, prepared, signal, admit);
      } catch (error) {
        end();
        throw error;
      }
      return new Promise((resolve, reject) => {
        const abort = () => {
          if (pending.get(id) !== recipient) return;
          let didStart: boolean;
          let runsOn: boolean;
          try {
            // Read before reentry. Only an explicit false proves no execution.
            const reply = decoder.decode(request(CANCEL, encodedId(id, turn && 1)));
            if (reply !== "true" && reply !== "false" && reply !== "later")
              throw new Error("Invalid cancellation reply.");
            didStart = reply !== "false";
            runsOn = reply === "later";
          } catch (cause) {
            // An unconfirmed stop must not interrupt other users of this signal.
            recipient.finish();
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
          } finally {
            // Even a lost acknowledgement can leave a destructor queued on Wasm.
            host?.poke?.();
          }
          if (didStart && form.endsItself) return;
          recipient.finish(runsOn);
          reject(cancelled(form, didStart, signal?.reason));
        };
        const recipient: Pending = {
          form,
          part,
          resolve,
          reject,
          finish(runsOn) {
            // A cancellation request can reenter delivery. Only the owner
            // still registered for this receipt can return the place.
            if (pending.get(id) !== recipient) return;
            pending.delete(id);
            signal?.forget(abort);
            end(runsOn ? id : undefined);
          },
        };
        pending.set(id, recipient);
        signal?.watch(abort);
        stayAwake();
        if (signal?.aborted) abort();
      });
    };
  }

  // Runs when Rust says its queue is no longer empty. It says so once, so whoever stops early has
  // to come back.
  let returning = false;
  function drain() {
    if (returning) return;
    const end = turnEnds();
    try {
      // Handling an event can close the port.
      for (;;) {
        const event = port ? request(NEXT_EVENT, new Uint8Array([0])) : undefined;
        if (!event?.length) return;
        receive(event);
        if (performance.now() < end) continue;
        returning = true;
        nextTurn(() => {
          returning = false;
          drain();
        });
        return;
      }
    } catch (cause) {
      // A broken port or unreadable header loses the recipient. No caller
      // still waiting here can assume its answer will arrive or retry safely.
      for (const call of pending.values()) {
        call.reject(callFailure(call.form.name + " was interrupted.", "uncertain", { cause }));
        call.finish();
      }
      for (const [id, release] of leaving) {
        leaving.delete(id);
        release();
      }
    }
  }

  function receive(event: Uint8Array) {
    const header = new DataView(event.buffer, event.byteOffset, event.length);
    const id = header.getUint32(4, true);
    if (!id) throw new RangeError("Missing native event ID.");
    // Rust never reuses IDs across calls and questions. A damaged kind
    // cannot turn a live completion into authority to invoke a JS function.
    const call = pending.get(id);
    const release = leaving.get(id);
    if (release && event[0] === STOPPED) {
      leaving.delete(id);
      return release();
    }
    if (!call) {
      // Rust ignores stale IDs. Trusting DONE here could strand a question.
      if (event[0] !== ASKED || event[1] !== 0 || event.length < 12)
        return replyToCallback(callbackFailure(id, "Invalid native callback header."));
      return ask(id, header.getUint32(8, true), event.subarray(12));
    }
    const outcome = event[0] === DONE ? event[1] : undefined;
    try {
      if (outcome === undefined) throw new RangeError("Invalid native completion kind.");
      call.resolve(settle(call.form, outcome, event.subarray(8), call.part));
    } catch (error) {
      call.reject(replyFailure(call.form.name, outcome ?? LOST, error));
    }
    call.finish();
  }

  // Rust writes `()`, the tuple of a function without arguments, as null.
  function run(slot: number, json: Uint8Array) {
    const args = readValue(json, handles) as unknown[] | null;
    const lent = functions.get(slot);
    if (lent) return lent(...(args ?? []));
    // Its call was cancelled while the question was on its way. The objects in it are ours by now,
    // and nobody else will ever see them to close them.
    discardUnread([args], 0);
    throw new Error("The call that lent this function has ended.");
  }

  // Rust waits for this answer on another thread, so the function can take its time.
  function ask(id: number, slot: number, json: Uint8Array) {
    void (async () => callbackAnswer(id, service, await run(slot, json)))().then(
      replyToCallback,
      (error: unknown) => replyToCallback(callbackFailure(id, error)),
    );
  }

  function replyToCallback(bytes: Uint8Array) {
    if (port) request(ANSWER, bytes);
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
      replyToCallback(callbackAnswer(0, service, value));
    } catch (cause) {
      thrown ??= { cause };
      replyToCallback(callbackFailure(0, cause));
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
      if (!accepted) shut();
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
