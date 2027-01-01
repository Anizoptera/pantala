import { elementCount, isPromise, spanOf } from "./brands";
import { cSpan } from "./c-arguments";
import { hostBinding, unavailableBinding } from "./acquire";
import type { Binding, Closable } from "@anizoptera/pantala/binding";
import {
  awayFromLoop,
  cHost,
  needsCompiler,
  neverUnload,
  onWorker,
  readyCompiler,
} from "./c-hosts";
import type { RawFunction, RawSignature, RawType, RawValue } from "./c-hosts";
import { withEffect } from "./explained";
import { captureField, fromC, layout, load, sizeOf, toC } from "./layout";
import { requireStack } from "./stack";
import {
  checkFiles,
  hasNativeLoader,
  library,
  nativeAccess,
  nodeFfi,
  prepareLibrary,
} from "./native";
import { closedByUsing, requireAccess, selfContained } from "./ownership";
import type { NativeSymbols, OpenLibrary } from "./native";

/** A single C value. `pointer` is an address and `usize` is `size_t`. */
export type Scalar =
  | "bool"
  | "i8"
  | "u8"
  | "i16"
  | "u16"
  | "i32"
  | "u32"
  | "f32"
  | "f64"
  | "pointer"
  | Wide;
type Wide = "i64" | "u64" | "isize" | "usize";
/**
 * What a struct can hold: a value, another struct or `[type, count]` for an inline array. `cstring`
 * and `bytes` hold an address. The struct keeps the text or the buffer behind it alive.
 */
export type Field = Scalar | "cstring" | "bytes" | Struct<object> | readonly [Field, number];

/** What JavaScript gets for a C type. */
export type FromC<F> = F extends "bool"
  ? boolean
  : F extends Wide
    ? bigint
    : F extends "pointer" | "bytes"
      ? bigint | null
      : F extends "cstring"
        ? string | null
        : F extends Scalar
          ? number
          : F extends Struct<infer T>
            ? T
            : F extends readonly [infer E, number]
              ? FromC<E>[]
              : never;
/** What JavaScript can pass for a C type. */
export type ToC<F> = F extends Wide
  ? bigint | number
  : F extends "cstring"
    ? string | null
    : F extends "bytes"
      ? ArrayBufferView | ArrayBuffer | null
      : F extends Scalar
        ? FromC<F>
        : F extends { write(value: infer W, bytes?: Uint8Array, at?: number): Uint8Array }
          ? W
          : F extends readonly [infer E, number]
            ? readonly ToC<E>[]
            : never;

/** Where a C struct keeps its fields. */
export interface Struct<T extends object, W extends object = T> {
  readonly size: number;
  readonly align: number;
  readonly fields: Readonly<Record<string, Field>>;
  readonly offsets: { readonly [K in keyof T]: number };
  /** Copy the fields out of a buffer. */
  read(bytes: ArrayBufferView, at?: number): T;
  /** Write every field into a buffer, a new one by default. Padding keeps what it held. */
  write(value: W, bytes?: Uint8Array, at?: number): Uint8Array;
}

/** Describe a C struct with its fields in declaration order. Packed structs and unions differ. */
export function struct<const F extends Readonly<Record<string, Field>>>(
  fields: F,
): Struct<{ -readonly [K in keyof F]: FromC<F[K]> }, { [K in keyof F]: ToC<F[K]> }> {
  return layout(fields) as never;
}

type CallbackBase = {
  readonly callback: readonly (Scalar | "cstring")[];
  /** Keep the function until the library closes. C may call it only during the call otherwise. */
  readonly keep?: true;
};
/** A JavaScript function C can call. */
export type CCallback = CallbackBase &
  (
    | {
        readonly returns: "void";
        /** C calls it from its own threads. It then runs later, on the JavaScript thread. */
        readonly anyThread?: true;
      }
    | {
        readonly returns: Scalar;
        /** What C gets when the function throws. Pick what the library treats as a failure. */
        readonly failure: boolean | number | bigint | null;
      }
  );

/**
 * An argument. `bytes` passes the address of any array view or `ArrayBuffer`. `bytes+usize` and
 * `bytes+u32` take a `Uint8Array` and pass its length as the next C argument too. A `cstring` ends
 * with a zero byte that we add.
 */
export type CArgument =
  | Scalar
  | "cstring"
  | "bytes"
  | "bytes+usize"
  | "bytes+u32"
  | Struct<object>
  | CCallback;

export type CFunction = {
  /** Put `"..."` where the C declaration has it, then the types this declaration passes there. */
  readonly args: readonly (CArgument | "...")[];
  /** A `cstring` is copied. The library still owns the original. */
  readonly returns: Scalar | "cstring" | "void" | Struct<object>;
  /** The name in C, where the method has another. */
  readonly symbol?: string;
  /** Run on another thread and return a promise. The buffers belong to C until it settles. */
  readonly later?: true;
  /**
   * Give back `{ value, errno }`. It is 0 if C reported no error. On Windows this is the code that
   * `GetLastError` gives. Only Bun can read it safely. Any
   * other host needs a Rust function around the call.
   */
  readonly errno?: true;
};
/** An exported variable. Its method reads the current value. `address` gives its place instead. */
export type CData = { readonly data: Field | "address"; readonly symbol?: string };
export type CDeclarations = Readonly<Record<string, CFunction | CData>>;

type Answer<R> = R extends "void" ? void : R extends "cstring" ? string | null : FromC<R>;
type Taken<A> = A extends { callback: infer P extends readonly unknown[]; returns: infer R }
  ?
      | ((...args: { -readonly [I in keyof P]: Answer<P[I]> }) => R extends "void" ? void : ToC<R>)
      | null
  : A extends "cstring"
    ? string | null
    : A extends "bytes"
      ? ArrayBufferView | ArrayBuffer | null
      : A extends "bytes+usize" | "bytes+u32"
        ? Uint8Array | null
        : ToC<A>;
type Given<P extends readonly unknown[]> = Each<Unmarked<P>>;
type Unmarked<P extends readonly unknown[]> = P extends readonly ["...", ...infer Extra]
  ? Extra
  : P extends readonly [infer First, ...infer Next]
    ? [First, ...Unmarked<Next>]
    : P;
type Each<P extends readonly unknown[]> = { -readonly [I in keyof P]: Taken<P[I]> };
/** The methods a set of declarations gives. */
export type CLibrary<D extends CDeclarations> = {
  readonly [K in keyof D]: D[K] extends {
    args: infer P extends readonly unknown[];
    returns: infer R;
  }
    ? (
        ...args: Given<P>
      ) => D[K] extends { later: true }
        ? Promise<Answer<R>>
        : D[K] extends { errno: true }
          ? { value: Answer<R>; errno: number }
          : Answer<R>
    : D[K] extends { data: infer F }
      ? () => F extends "address" ? bigint : FromC<F>
      : never;
};

const isStruct = (type: unknown): type is Struct<object> =>
  typeof type === "object" && type !== null && "fields" in type;
const isCallback = (type: unknown): type is CCallback =>
  typeof type === "object" && type !== null && "callback" in type;

function rawScalar(type: Scalar): RawType {
  switch (type) {
    case "bool":
      return "u8";
    case "pointer":
    case "usize":
      return "u64";
    case "isize":
      return "i64";
    default:
      return type;
  }
}

function rawArgument(type: CArgument): RawSignature["args"] {
  if (isStruct(type)) return [type];
  if (isCallback(type)) return ["u64"];
  switch (type) {
    case "cstring":
    case "bytes":
      return ["view"];
    case "bytes+usize":
      return ["view", "u64"];
    case "bytes+u32":
      return ["view", "u32"];
    default:
      return [rawScalar(type)];
  }
}

/**
 * How many unused arguments go before those of `"..."`. On Apple silicon C looks for the latter on
 * the stack, but every host here puts them into registers. With the registers full they get there.
 */
function fillers(fixed: RawSignature["args"]): number {
  if (process.platform !== "darwin" || process.arch !== "arm64") return 0;
  return Math.max(0, 8 - fixed.filter((type) => type !== "f32" && type !== "f64").length);
}

type Prepared = {
  readonly types: readonly CArgument[];
  readonly raw: RawSignature["args"];
  /** Where the arguments of `"..."` start in C, and the unused ones before them. */
  readonly variadic?: { readonly after: number; readonly fillers: number };
};

/** Registration and delivery must use the lifetime and ABI checked here. */
function captureCallback(type: CCallback): CCallback {
  const callback = [...type.callback];
  const keep = type.keep ? { keep: true as const } : {};
  const { returns } = type;
  return returns === "void"
    ? { callback, returns, ...keep, ...(type.anyThread && { anyThread: true }) }
    : { callback, returns, ...keep, failure: type.failure };
}

/** Decide once how the arguments cross, so a call only converts them. */
function prepare(args: CFunction["args"]): Prepared {
  const types: CArgument[] = [];
  let at: number | undefined;
  for (const type of args) {
    if (type === "...") {
      if (at !== undefined) throw new TypeError('Write "..." once.');
      at = types.length;
    } else if (isCallback(type)) {
      types.push(captureCallback(type));
    } else types.push(type);
  }
  if (at === undefined) return { types, raw: types.flatMap(rawArgument) };
  const before = types.slice(0, at).flatMap(rawArgument);
  const after = types.slice(at).flatMap(rawArgument);
  // On x64 C also wants the number of floats in a register that no host promises to set. Windows on
  // ARM takes every float of such a call as an integer, and no host knows that.
  const softFloats = process.platform === "win32" && process.arch === "arm64";
  const floats = softFloats ? [...before, ...after] : after;
  if ([...before, ...after].some(isStruct) || floats.includes("f32") || floats.includes("f64"))
    throw new TypeError(
      `Beside "..." pass no struct, and ${softFloats ? "on Windows for ARM" : "after it"} no f32 or f64. Call a C function of your own that takes them one by one.`,
    );
  const variadic = { after: before.length, fillers: fillers(before) };
  const raw: RawSignature["args"] = [
    ...before,
    ...Array.from({ length: variadic.fillers }, () => "u64" as const),
    // C takes each from eight bytes and reads the low ones.
    ...after.map((type) =>
      type === "view"
        ? type
        : type === "i8" || type === "i16" || type === "i32" || type === "i64"
          ? "i64"
          : "u64",
    ),
  ];
  return { types, raw, variadic };
}

function rawSignature({ raw }: Prepared, returns: CFunction["returns"]): RawSignature {
  return {
    args: raw,
    returns: isStruct(returns)
      ? returns
      : returns === "void"
        ? "void"
        : returns === "cstring"
          ? "u64"
          : rawScalar(returns),
  };
}

type Finish = (raw: unknown) => unknown;

/** What the caller gets for the answer of C, or nothing where every host already gives that. */
function finishOf(type: CFunction["returns"]): Finish | undefined {
  if (isStruct(type)) return (raw) => type.read(raw as Uint8Array);
  if (type === "cstring") return (raw) => readText(raw as bigint);
  return type === "void" || fromC[type] === Number ? undefined : (fromC[type] as Finish);
}

function readText(raw: number | bigint) {
  return raw ? cHost().text(BigInt(raw)) : null;
}

type SpanType = "cstring" | "bytes" | "bytes+usize" | "bytes+u32";
const isSpan = (type: Scalar | SpanType): type is SpanType =>
  type === "cstring" || type === "bytes" || type === "bytes+usize" || type === "bytes+u32";

/** Turns a length into the argument after its buffer. Only Node insists on a `bigint`. */
function lengthOf(type: SpanType): ((length: number) => number | bigint) | undefined {
  if (type === "bytes+u32") return toC.u32;
  if (type !== "bytes+usize") return undefined;
  return typeof Bun !== "undefined" || "Deno" in globalThis ? (length) => length : BigInt;
}

type Read = (value: unknown) => RawValue;

/**
 * A function whose arguments are only scalars, text and buffers, or nothing for any other. It runs
 * no code of the caller before it enters C, so it needs no second check of the grant and lends no
 * callback.
 *
 * Every layer around such a call costs more than the call itself. An engine makes a function fast for
 * what it saw there, so each number of arguments has a function of its own: one for all of them took
 * two to four times as long on Node.
 */
function flatMethod(
  name: string,
  { types, variadic }: Prepared,
  enter: RawFunction,
  finish: Finish | undefined,
): ((...args: unknown[]) => unknown) | undefined {
  if (variadic) return undefined;
  const reads: Read[] = [];
  /** Which argument of the caller each one comes from. A buffer can also give its length. */
  const from: number[] = [];
  for (const [i, type] of types.entries()) {
    if (isStruct(type) || isCallback(type)) return undefined;
    from.push(i);
    reads.push(isSpan(type) ? (value) => cSpan(name, value, type) : toC[type]);
    const count = isSpan(type) && lengthOf(type);
    if (!count) continue;
    from.push(i);
    // The buffer was checked right before, and nothing of the caller runs in between.
    reads.push((value) => count(value ? elementCount(value as Uint8Array) : 0));
  }
  const { length } = types;
  const [first, second, third, fourth] = reads as [Read, Read, Read, Read];
  const [, two, three, four] = from;
  function done(raw: unknown) {
    return finish ? finish(raw) : raw;
  }
  switch (reads.length) {
    case 0:
      return function () {
        if (arguments.length !== length) requireCount(name, types, arguments);
        if (callbacksExist) return watched(name, enter, finish);
        try {
          return done(enter());
        } catch (error) {
          throw withEffect(error, "uncertain");
        }
      };
    case 1:
      return function (a) {
        let x;
        try {
          if (arguments.length !== length) requireCount(name, types, arguments);
          x = first(a);
        } catch (error) {
          throw withEffect(error, "none");
        }
        if (callbacksExist) return watched(name, enter, finish, x);
        try {
          return done(enter(x));
        } catch (error) {
          throw withEffect(error, "uncertain");
        }
      };
    case 2:
      return function (a, b) {
        let x, y;
        try {
          if (arguments.length !== length) requireCount(name, types, arguments);
          x = first(a);
          y = second(two ? b : a);
        } catch (error) {
          throw withEffect(error, "none");
        }
        if (callbacksExist) return watched(name, enter, finish, x, y);
        try {
          return done(enter(x, y));
        } catch (error) {
          throw withEffect(error, "uncertain");
        }
      };
    case 3:
      return function (a, b, c) {
        let x, y, z;
        try {
          if (arguments.length !== length) requireCount(name, types, arguments);
          x = first(a);
          y = second(two ? b : a);
          z = third(three === 2 ? c : b);
        } catch (error) {
          throw withEffect(error, "none");
        }
        if (callbacksExist) return watched(name, enter, finish, x, y, z);
        try {
          return done(enter(x, y, z));
        } catch (error) {
          throw withEffect(error, "uncertain");
        }
      };
    case 4:
      return function (a, b, c, d) {
        let x, y, z, w;
        try {
          if (arguments.length !== length) requireCount(name, types, arguments);
          x = first(a);
          y = second(two ? b : a);
          z = third(three === 2 ? c : b);
          w = fourth(four === 3 ? d : four === 2 ? c : b);
        } catch (error) {
          throw withEffect(error, "none");
        }
        if (callbacksExist) return watched(name, enter, finish, x, y, z, w);
        try {
          return done(enter(x, y, z, w));
        } catch (error) {
          throw withEffect(error, "uncertain");
        }
      };
  }
  return (...args) => {
    const raw: RawValue[] = [];
    try {
      if (args.length !== length) requireCount(name, types, args);
      for (let i = 0; i < reads.length; i++) raw.push(reads[i]!(args[from[i]!]));
    } catch (error) {
      throw withEffect(error, "none");
    }
    return watched(name, enter, finish, ...raw);
  };
}

function requireCount(
  name: string,
  types: readonly CArgument[],
  { length }: { readonly length: number },
) {
  if (length !== types.length)
    throw withEffect(
      new TypeError(name + " takes " + types.length + " arguments, not " + length + "."),
      "none",
    );
}

type MakeCallback = (type: CCallback, run: (...args: unknown[]) => unknown) => bigint;

/** Turn JavaScript arguments into what the host takes, or throw before anything runs. */
function pass(name: string, prepared: Prepared, args: unknown[], make: MakeCallback): RawValue[] {
  try {
    return convert(name, prepared, args, make);
  } catch (error) {
    throw withEffect(error, "none");
  }
}

function convert(
  name: string,
  { types, variadic }: Prepared,
  args: unknown[],
  make: MakeCallback,
): RawValue[] {
  requireCount(name, types, args);
  const raw: RawValue[] = [];
  types.forEach((type, i) => {
    const value = args[i];
    if (isStruct(type)) raw.push(type.write(value as object));
    else if (isCallback(type)) {
      if (value !== null && typeof value !== "function")
        throw new TypeError("Pass a function or null to " + name + ".");
      raw.push(value ? make(type, value as (...args: unknown[]) => unknown) : 0n);
    } else if (isSpan(type)) {
      const span = cSpan(name, value, type);
      raw.push(span);
      const count = lengthOf(type);
      if (count) raw.push(count(span ? elementCount(span) : 0));
    } else raw.push(toC[type](value));
  });
  if (!variadic) return raw;
  return [
    ...raw.slice(0, variadic.after),
    ...Array.from({ length: variadic.fillers }, () => 0n),
    ...raw
      .slice(variadic.after)
      .map((value) => (typeof value === "number" ? BigInt(value) : value)),
  ];
}

// A retained pointer can be called through another binding or by address.
// The JS stack owns synchronous errors. Undefined means outside C, null means no failure yet.
let callbackFailure: { cause: unknown } | null | undefined;
// Until somebody makes a callback, no call can end with the failure of one.
let callbacksExist = false;

/** Call C, and throw what a callback threw meanwhile. */
function watched(name: string, enter: RawFunction, finish: Finish | undefined, ...raw: RawValue[]) {
  const outer = callbackFailure;
  callbackFailure = null;
  try {
    const result = enter(...raw);
    if (callbackFailure) throw callbackError(name, callbackFailure);
    // C has run, so an answer that cannot be read is no refusal.
    return finish && !isPromise(result) ? finish(result) : result;
  } catch (error) {
    throw withEffect(error, "uncertain");
  } finally {
    callbackFailure = outer;
  }
}

/** The function C gets. Nothing may be thrown into C. */
function guarded(type: CCallback, run: (...args: unknown[]) => unknown) {
  callbacksExist = true;
  const failure = type.returns === "void" ? undefined : toC[type.returns](type.failure);
  return (...raw: (number | bigint)[]) => {
    try {
      const value = run(
        ...type.callback.map((kind, i) =>
          kind === "cstring" ? readText(raw[i] ?? 0) : fromC[kind](raw[i] ?? 0),
        ),
      );
      if (type.returns === "void") return undefined;
      return toC[type.returns](value);
    } catch (cause) {
      if (callbackFailure === undefined || ("anyThread" in type && type.anyThread)) report(cause);
      else callbackFailure ??= { cause };
      return failure;
    }
  };
}

function rawCallback(type: CCallback) {
  return {
    args: type.callback.map((kind) => (kind === "cstring" ? "u64" : rawScalar(kind))),
    returns: type.returns === "void" ? ("void" as const) : rawScalar(type.returns),
    anyThread: "anyThread" in type && type.anyThread === true,
  };
}

/** Throw where the host reports uncaught errors. No caller is left to catch this one. */
function report(cause: unknown) {
  queueMicrotask(() => {
    throw cause;
  });
}

/**
 * Bind functions and variables of a C library. Pass an absolute filename, or a bare name such as
 * `libc.so.6` for one the system finds. The declarations must match the library: a wrong one can
 * corrupt memory, and nothing can check it.
 */
export function cLibrary<const D extends CDeclarations>(
  file: string,
  declarations: D,
): Binding<CLibrary<D>>;
// Only our own callers see the third parameter. Deno gives each `later` call any free thread. With
// `oneThread` they share one there too, so that a call finds what the one before left on it.
export function cLibrary<const D extends CDeclarations>(
  file: string,
  declarations: D,
  oneThread = false,
): Binding<CLibrary<D>> {
  const deno = "Deno" in globalThis;
  if (!hasNativeLoader() || (!deno && typeof Bun === "undefined" && !nodeFfi()))
    return unavailableBinding<CLibrary<D>>("FFI", "FFI unavailable");
  const host = cHost();
  const symbols: Record<string, NativeSymbols[string]> = Object.create(null);
  const away: { name: string; symbol: string; signature: RawSignature }[] = [];
  const plan = Object.entries(declarations as CDeclarations).map(([name, declared]) => {
    if (name === "close" || name === "then")
      throw new TypeError(
        "The binding needs the name " + name + '. Pick another and add `symbol: "' + name + '"`.',
      );
    const { symbol = name } = declared;
    // Deno can rename. Elsewhere only the address of a renamed one is needed.
    function register(wanted: NativeSymbols[string] | undefined) {
      if (!wanted) return;
      if (deno) symbols[name] = Object.assign({ name: symbol }, wanted);
      else if (symbol === name) symbols[name] = wanted;
      else if (host.data) symbols[symbol] ??= host.data;
    }
    if ("data" in declared) {
      register(host.data);
      const { data } = declared;
      return { name, symbol, data: data === "address" ? data : captureField(data) };
    }
    const { args, returns, later, errno } = declared;
    if (errno && (later || !host.withErrno))
      throw new TypeError(
        "Export a Rust function around " +
          name +
          " that returns errno too. " +
          (later ? "A later call cannot give it." : "Only Bun can read it here."),
      );
    const prepared = prepare(args);
    if (later && prepared.types.some((type) => isCallback(type) && !type.keep))
      throw new TypeError("Add `keep: true` to the callback of " + name + ". C outlives the call.");
    const signature = rawSignature(prepared, returns);
    // A worker can make the later call, but a wrong name should fail here, while opening.
    register(host.signature(signature, later === true));
    // One slot per declaration. Aliases can differ in signature and execution mode.
    const slot =
      later && (!deno || oneThread) ? away.push({ name, symbol, signature }) - 1 : undefined;
    return { name, symbol, wanted: { returns, prepared, later, errno }, signature, slot };
  });
  // macOS keeps its own libraries in one cache, so their paths lead to no file.
  const system =
    !/[\\/]/.test(file) || (process.platform === "darwin" && /^\/(usr\/lib|System)\//.test(file));
  const opener = library(file, symbols, system);

  function acquire() {
    return prepareLibrary(opener.acquire(), prepareMethods);
  }
  function prepareMethods(handle: OpenLibrary) {
    const opened = { ...handle, file };
    host.opened?.(file);
    // Either way a thread enters the library that can end long before the process does.
    if (onWorker() || plan.some((it) => it.wanted?.later)) neverUnload(file);
    const functions = opened.exports as Record<string, RawFunction>;
    const worker = away.length ? awayFromLoop(file, away) : undefined;
    const kept: { close(): void }[] = [];
    const methods: Record<string, unknown> = Object.create(null);
    for (const { name, symbol, data, wanted, signature, slot } of plan) {
      const listed = deno ? name : symbol;
      if (!wanted) {
        const address = host.dataAddress(opened, listed);
        // Look again on every read. The library changes it behind our back.
        methods[name] =
          data === "address"
            ? () => address
            : () => load(new DataView(host.view(address, sizeOf(data))), 0, data);
        continue;
      }
      let enter: RawFunction;
      let lastErrno: (() => number) | undefined;
      if (wanted.errno && host.withErrno)
        [enter, lastErrno] = host.withErrno(host.dataAddress(opened, listed), signature);
      else if (slot !== undefined && worker) enter = (...args) => worker.call(slot, args);
      else if (
        listed !== name ||
        (typeof Bun !== "undefined" &&
          (isStruct(wanted.returns) || wanted.prepared.types.some(isStruct)))
      )
        enter = host.at(host.dataAddress(opened, listed), signature);
      else {
        const direct = Object.hasOwn(functions, name) && functions[name];
        if (typeof direct !== "function") throw new TypeError("Missing C function " + name);
        enter = direct;
      }
      methods[name] = method(
        opened,
        name,
        wanted,
        enter,
        kept,
        lastErrno,
        slot === undefined ? undefined : worker?.canSubmit,
      );
    }
    return {
      exports: methods,
      release() {
        worker?.close();
        for (const callback of kept) callback.close();
        opened.release();
      },
    };
  }

  function method(
    opened: NonNullable<Parameters<typeof host.callback>[0]>,
    name: string,
    {
      prepared,
      returns,
      later,
    }: {
      readonly prepared: Prepared;
      readonly returns: CFunction["returns"];
      readonly later: true | undefined;
    },
    enter: RawFunction,
    kept: { close(): void }[],
    lastErrno?: () => number,
    canSubmit?: () => boolean,
  ) {
    const plain = finishOf(returns);
    const finish: Finish | undefined = lastErrno
      ? (raw) => ({ errno: lastErrno(), value: plain ? plain(raw) : raw })
      : plain;
    const simple = later ? undefined : flatMethod(name, prepared, enter, finish);
    if (simple) {
      selfContained.set(simple, opened);
      return simple;
    }
    // Reading a struct can run caller getters. Refuse before transferring
    // any callbacks if one withdrew the file grant during conversion.
    const recheck = prepared.types.some(isStruct) && opener.authorize;
    const callsBack = prepared.types.some(isCallback);
    return (...args: unknown[]) => {
      if (callsBack) requireStack(true);
      if (canSubmit && !canSubmit())
        return Promise.reject(
          withEffect(
            new Error("Worker permission denied. Enable workers before calling C."),
            "none",
          ),
        );
      let lent: typeof kept | undefined;
      let retained: typeof kept | undefined;
      try {
        const raw = pass(name, prepared, args, (type, run) => {
          const registrations = type.keep ? (retained ??= []) : (lent ??= []);
          const callback = host.callback(opened, rawCallback(type), guarded(type, run));
          registrations.push(callback);
          return callback.address;
        });
        if (recheck) requireAccess(recheck);
        // Conversion can fail after registration or reenter a successful call.
        // Transfer only this invocation's callbacks before C can retain them.
        if (retained) {
          kept.push(...retained);
          retained = undefined;
        }
        const result = watched(name, enter, finish, ...raw);
        // The synchronous owner guard has returned. A failed delivery
        // cannot certify non-entry unless the worker refused submission.
        return isPromise(result) ? laterAnswer(finish, result) : result;
      } finally {
        if (retained) for (const callback of retained) callback.close();
        if (lent) for (const callback of lent) callback.close();
      }
    };
  }
  const access = nativeAccess(opener, away.length > 0);
  const compiles = plan.some((it) => it.wanted && needsCompiler(it.signature, it.wanted.errno));
  return hostBinding<CLibrary<D>>("FFI", acquire, (methods) => methods as never, {
    ...access,
    ...(compiles && {
      async checkAsync() {
        const blocked = await checkFiles(access.check);
        // Without it the compilation while opening waits, or says what is wrong.
        if (blocked === undefined) await readyCompiler().catch(() => {});
        return blocked;
      },
    }),
  });
}

async function laterAnswer(finish: Finish | undefined, result: Promise<unknown>) {
  try {
    const raw = await result;
    return finish ? finish(raw) : raw;
  } catch (error) {
    throw withEffect(error, "uncertain");
  }
}

function callbackError(name: string, thrown: { cause: unknown }) {
  return withEffect(
    new Error("A callback threw during " + name + ". C finished.", thrown),
    "uncertain",
  );
}

/**
 * Call a function by its address, for example one a library returned. The library must stay open.
 */
export function cFunctionAt<
  const P extends readonly (Exclude<CArgument, CCallback> | "...")[],
  const R extends CFunction["returns"],
>(address: bigint, args: P, returns: R): (...args: Given<P>) => Answer<R> {
  if (!address) throw new TypeError("Pass the address of a function.");
  const prepared = prepare(args);
  const enter = cHost().at(address, rawSignature(prepared, returns));
  const name = "The function";
  const finish = finishOf(returns);
  const call = (...given: unknown[]) => {
    const raw = pass(name, prepared, given, () => {
      throw new TypeError("Pass the address of a function C can call.");
    });
    return watched(name, enter, finish, ...raw);
  };
  return (flatMethod(name, prepared, enter, finish) ?? call) as never;
}

/** A function C can call, with an address of its own. */
export interface OwnCallback extends Closable {
  /** Pass it where C wants a `pointer`, or store it in a struct. */
  readonly address: bigint;
}

/**
 * Give a JavaScript function an address until you close it. Use this where C has to see the same
 * address twice, to add and remove a listener, where a struct holds functions, or to give up one
 * callback while the library stays open. Otherwise name the callback in the arguments.
 */
export function cCallback<const T extends CCallback>(
  type: T,
  run: NonNullable<Taken<T>>,
): OwnCallback {
  const captured = captureCallback(type);
  const answerC = guarded(captured, run as (...args: unknown[]) => unknown);
  const failure = captured.returns === "void" ? undefined : toC[captured.returns](captured.failure);
  let open = true;
  const { address, close } = cHost().callback(
    undefined,
    rawCallback(captured),
    (...raw: never[]) => (open ? answerC(...raw) : failure),
  );
  return Object.freeze(
    Object.assign(Object.create(closedByUsing), {
      address,
      close() {
        if (!open) return;
        open = false;
        // C can still be inside this very function. No C call outlasts a turn of the event loop.
        setImmediate(close);
      },
    }),
  );
}

/** Copy memory C owns. The caller must know that the whole range is readable now. */
export function copyMemory(address: bigint, length: number): Uint8Array {
  return length ? new Uint8Array(viewMemory(address, length)) : new Uint8Array();
}

/**
 * Look at memory C owns without a copy. Every change is visible on both sides. Reading or writing it
 * after C freed it can crash the process, and nothing here can tell.
 */
export function viewMemory(address: bigint, length: number): Uint8Array {
  if (!address || !(length > 0)) throw new TypeError("Pass an address and a length above zero.");
  return new Uint8Array(cHost().view(address, length));
}

/** The address of a buffer, to store inside a struct. Keep the buffer reachable while C uses it. */
export function addressOf(bytes: ArrayBufferView | ArrayBuffer): bigint {
  const span = spanOf(bytes);
  if (!span?.length) throw new TypeError("Pass an array view or ArrayBuffer that is not empty.");
  return cHost().addressOf(span);
}
