import { byteSpan, isPromise, isUint8Array } from "./brands";
import { cSpan } from "./c-arguments";
import { hostBinding, unavailableBinding } from "./acquire";
import type { Binding } from "native-boundary/binding";
import { awayFromLoop, cHost } from "./c-hosts";
import type { RawFunction, RawSignature, RawType, RawValue } from "./c-hosts";
import { withEffect } from "./explained";
import { captureField, fromScalar, layout, load, scalar, sizeOf } from "./layout";
import { hasNativeLoader, library, nativeAccess, nodeFfi, prepareLibrary } from "./native";
import { requireAccess } from "./ownership";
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
/** What a struct can hold: a value, another struct or `[type, count]` for an inline array. */
export type Field = Scalar | Struct<object> | readonly [Field, number];

/** What JavaScript gets for a C type. */
export type FromC<F> = F extends "bool"
  ? boolean
  : F extends Wide
    ? bigint
    : F extends "pointer"
      ? bigint | null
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
  : F extends Scalar
    ? FromC<F>
    : F extends Struct<infer T>
      ? T
      : F extends readonly [infer E, number]
        ? readonly ToC<E>[]
        : never;

/** Where a C struct keeps its fields. */
export interface Struct<T extends object> {
  readonly size: number;
  readonly align: number;
  readonly fields: Readonly<Record<string, Field>>;
  readonly offsets: { readonly [K in keyof T]: number };
  /** Copy the fields out of a buffer. */
  read(bytes: ArrayBufferView, at?: number): T;
  /** Write every field into a buffer, a new one by default. Padding keeps what it held. */
  write(value: T, bytes?: Uint8Array, at?: number): Uint8Array;
}

/** Describe a C struct with its fields in declaration order. Packed structs and unions differ. */
export function struct<const F extends Readonly<Record<string, Field>>>(
  fields: F,
): Struct<{ -readonly [K in keyof F]: FromC<F[K]> }> {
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
 * An argument. `bytes` passes the address of a `Uint8Array`. `bytes+usize` and `bytes+u32` pass its
 * length as the next C argument too. A `cstring` ends with a zero byte that we add.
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
};
/** An exported variable. Its method reads the current value. `address` gives its place instead. */
export type CData = { readonly data: Field | "address"; readonly symbol?: string };
export type CDeclarations = Readonly<Record<string, CFunction | CData>>;

type Answer<R> = R extends "void" ? void : R extends "cstring" ? string | null : FromC<R>;
type Taken<A> = A extends { callback: infer P extends readonly unknown[]; returns: infer R }
  ? (...args: { -readonly [I in keyof P]: Answer<P[I]> }) => R extends "void" ? void : ToC<R>
  : A extends "cstring"
    ? string | null
    : A extends "bytes" | "bytes+usize" | "bytes+u32"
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
    ? (...args: Given<P>) => D[K] extends { later: true } ? Promise<Answer<R>> : Answer<R>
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

/** Decide once how the arguments cross, so a call only converts them. */
function prepare(args: CFunction["args"]): Prepared {
  const types: CArgument[] = [];
  let at: number | undefined;
  for (const type of args) {
    if (type === "...") {
      if (at !== undefined) throw new TypeError('Write "..." once.');
      at = types.length;
    } else if (isCallback(type)) {
      // Registration and delivery must use the lifetime and ABI checked here.
      const callback = [...type.callback];
      const keep = type.keep ? { keep: true as const } : {};
      const { returns } = type;
      types.push(
        returns === "void"
          ? { callback, returns, ...keep, ...(type.anyThread && { anyThread: true }) }
          : { callback, returns, ...keep, failure: type.failure },
      );
    } else types.push(type);
  }
  if (at === undefined) return { types, raw: types.flatMap(rawArgument) };
  const before = types.slice(0, at).flatMap(rawArgument);
  const after = types.slice(at).flatMap(rawArgument);
  // On x64 C also wants the number of floats in a register that no host promises to set.
  if ([...before, ...after].some(isStruct) || after.includes("f32") || after.includes("f64"))
    throw new TypeError(
      'Beside "..." pass no struct, and after it no f32 or f64. Call a C function of your own that takes them one by one.',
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

function answer(type: CFunction["returns"], raw: unknown): unknown {
  if (type === "void") return undefined;
  if (isStruct(type)) return type.read(raw as Uint8Array);
  if (type === "cstring") return readText(raw as bigint);
  return fromScalar(type, raw as number | bigint);
}

function readText(raw: number | bigint) {
  return raw ? cHost().text(BigInt(raw)) : null;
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
  if (args.length !== types.length)
    throw new TypeError(name + " takes " + types.length + " arguments, not " + args.length + ".");
  const raw: RawValue[] = [];
  types.forEach((type, i) => {
    const value = args[i];
    if (isStruct(type)) raw.push(type.write(value as object));
    else if (isCallback(type)) {
      if (typeof value !== "function") throw new TypeError("Pass a function to " + name + ".");
      raw.push(make(type, value as (...args: unknown[]) => unknown));
    } else if (type === "cstring") {
      raw.push(cSpan(name, value, true));
    } else if (type === "bytes" || type === "bytes+usize" || type === "bytes+u32") {
      const span = cSpan(name, value, false);
      raw.push(span);
      const length = span?.length ?? 0;
      if (type === "bytes+usize") raw.push(BigInt(length));
      else if (type === "bytes+u32") raw.push(scalar("u32", length));
    } else raw.push(scalar(type, value));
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

function invokeC(name: string, enter: RawFunction, raw: RawValue[]) {
  const outer = callbackFailure;
  callbackFailure = null;
  try {
    const result = enter(...raw);
    if (callbackFailure) throw callbackError(name, callbackFailure);
    return result;
  } finally {
    callbackFailure = outer;
  }
}

/** The function C gets. Nothing may be thrown into C. */
function guarded(type: CCallback, run: (...args: unknown[]) => unknown) {
  const failure = type.returns === "void" ? undefined : scalar(type.returns, type.failure);
  return (...raw: (number | bigint)[]) => {
    try {
      const value = run(
        ...type.callback.map((kind, i) =>
          kind === "cstring" ? readText(raw[i] ?? 0) : fromScalar(kind, raw[i] ?? 0),
        ),
      );
      if (type.returns === "void") return undefined;
      return scalar(type.returns, value);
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
    const { args, returns, later } = declared;
    const prepared = prepare(args);
    if (later && prepared.types.some((type) => isCallback(type) && !type.keep))
      throw new TypeError("Add `keep: true` to the callback of " + name + ". C outlives the call.");
    const signature = rawSignature(prepared, returns);
    // Bun and Node make a later call elsewhere, but a wrong name should fail here, while opening.
    register(host.signature(signature, later === true));
    // One slot per declaration. Aliases can differ in signature and execution mode.
    const slot = !deno && later ? away.push({ name, symbol, signature }) - 1 : undefined;
    return { name, symbol, wanted: { returns, prepared }, signature, slot };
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
      if (slot !== undefined && worker) enter = (...args) => worker.call(slot, args);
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
    opened: Parameters<typeof host.callback>[0],
    name: string,
    { prepared, returns }: { readonly prepared: Prepared; readonly returns: CFunction["returns"] },
    enter: RawFunction,
    kept: { close(): void }[],
    canSubmit?: () => boolean,
  ) {
    // Reading a struct can run caller getters. Refuse before transferring
    // any callbacks if one withdrew the file grant during conversion.
    const recheck = prepared.types.some(isStruct) && opener.authorize;
    return (...args: unknown[]) => {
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
        const result = invokeC(name, enter, raw);
        if (isPromise(result)) {
          // The synchronous owner guard has returned. A failed delivery
          // cannot certify non-entry unless the worker refused submission.
          return laterAnswer(returns, result);
        }
        return answer(returns, result);
      } finally {
        if (retained) for (const callback of retained) callback.close();
        if (lent) for (const callback of lent) callback.close();
      }
    };
  }
  return hostBinding<CLibrary<D>>(
    "FFI",
    acquire,
    (methods) => methods as never,
    nativeAccess(opener, away.length > 0),
  );
}

async function laterAnswer(returns: CFunction["returns"], result: Promise<unknown>) {
  try {
    return answer(returns, await result);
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
  const call = (...given: unknown[]) =>
    answer(
      returns,
      invokeC(
        "The function",
        enter,
        pass("The function", prepared, given, () => {
          throw new TypeError("Pass the address of a function C can call.");
        }),
      ),
    );
  return call as never;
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
export function addressOf(bytes: Uint8Array): bigint {
  const span = isUint8Array(bytes) && byteSpan(bytes);
  if (!span || !span.length) throw new TypeError("Pass a Uint8Array that is not empty.");
  return cHost().addressOf(span);
}
