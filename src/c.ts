import { isPromise, isUint8Array } from "node:util/types";
import { hostBinding } from "./acquire";
import type { NativeSymbols } from "./binding";
import type { Binding } from "native-boundary/binding";
import { awayFromLoop, cHost } from "./c-hosts";
import type { RawFunction, RawSignature, RawType, RawValue } from "./c-hosts";
import { fromScalar, layout, load, scalar, sizeOf } from "./layout";
import { library } from "./native";
import { stopRetry } from "./retry";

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
  readonly args: readonly CArgument[];
  /** A `cstring` is copied. The library still owns the original. */
  readonly returns: Scalar | "cstring" | "void" | Struct<object>;
  /** Run on another thread and return a promise. The buffers belong to C until it settles. */
  readonly later?: true;
};
/** An exported variable. Its method reads the current value. `address` gives its place instead. */
export type CData = { readonly data: Field | "address" };
export type CDeclarations = Readonly<Record<string, CFunction | CData>>;

type Answer<R> = R extends "void" ? void : R extends "cstring" ? string | null : FromC<R>;
type Taken<A> = A extends { callback: infer P extends readonly unknown[]; returns: infer R }
  ? (...args: { -readonly [I in keyof P]: Answer<P[I]> }) => R extends "void" ? void : ToC<R>
  : A extends "cstring"
    ? string | null
    : A extends "bytes" | "bytes+usize" | "bytes+u32"
      ? Uint8Array | null
      : ToC<A>;
type Given<P extends readonly unknown[]> = { -readonly [I in keyof P]: Taken<P[I]> };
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

const encoder = new TextEncoder();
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

function rawSignature({ args, returns }: CFunction): RawSignature {
  return {
    args: args.flatMap((type): RawSignature["args"] => {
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
    }),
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
function pass(name: string, types: readonly CArgument[], args: unknown[], make: MakeCallback) {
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
      if (value === null) return void raw.push(null);
      if (typeof value !== "string" || /\p{Surrogate}|\0/u.test(value))
        throw new TypeError("Pass " + name + " a well-formed string without a zero character.");
      raw.push(encoder.encode(value + "\0"));
    } else if (type === "bytes" || type === "bytes+usize" || type === "bytes+u32") {
      if (value !== null && !isUint8Array(value))
        throw new TypeError("Pass a Uint8Array or null to " + name + ".");
      raw.push(value);
      const length = value?.length ?? 0;
      if (type === "bytes+usize") raw.push(BigInt(length));
      else if (type === "bytes+u32") raw.push(scalar("u32", length));
    } else raw.push(scalar(type, value));
  });
  return raw;
}

/** The function C gets. Nothing may be thrown into C. */
function guarded(
  type: CCallback,
  run: (...args: unknown[]) => unknown,
  failed: (cause: unknown) => void,
) {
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
      failed(cause);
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
  const host = cHost();
  const deno = "Deno" in globalThis;
  const symbols: Record<string, NativeSymbols[string]> = {};
  const plan = Object.entries(declarations as CDeclarations).map(([name, declared]) => {
    if (name === "close" || name === "then")
      throw new TypeError("The binding needs the name " + name + ".");
    if ("data" in declared) {
      if (host.data) symbols[name] = host.data;
      return { name, declared: { data: declared.data }, signature: undefined };
    }
    // Copied, so changing the declaration later cannot change a prepared call.
    const own = { ...declared, args: [...declared.args] };
    if (own.later && own.args.some((type) => isCallback(type) && !type.keep))
      throw new TypeError("Add `keep: true` to the callback of " + name + ". C outlives the call.");
    const signature = rawSignature(own);
    if (!own.later || deno) symbols[name] = host.signature(signature, own.later === true);
    return { name, declared: own, signature };
  });
  const away: Record<string, RawSignature> = {};
  if (!deno)
    for (const { name, declared, signature } of plan)
      if (signature && "later" in declared && declared.later) away[name] = signature;
  const opener = library(file, symbols, !/[\\/]/.test(file));

  function acquire() {
    const opened = { ...opener.acquire(), file };
    const functions = opened.exports as Record<string, RawFunction>;
    const worker = Object.keys(away).length ? awayFromLoop(file, away) : undefined;
    const kept: { close(): void }[] = [];
    const methods: Record<string, unknown> = Object.create(null);
    for (const { name, declared, signature } of plan) {
      if (!signature) {
        const address = host.dataAddress(opened, name);
        const type = (declared as CData).data;
        // Look again on every read. The library changes it behind our back.
        methods[name] =
          type === "address"
            ? () => address
            : () => load(new DataView(host.view(address, sizeOf(type))), 0, type);
        continue;
      }
      const wanted = declared as CFunction;
      const byValue = isStruct(wanted.returns) || wanted.args.some(isStruct);
      const direct =
        byValue && typeof Bun !== "undefined"
          ? host.at(host.dataAddress(opened, name), signature)
          : functions[name];
      const enter: RawFunction = away[name]
        ? (...args) => worker?.call(name, args)
        : (...args) => direct?.(...args);
      methods[name] = method(opened, name, wanted, enter, kept);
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
    { args: types, returns }: CFunction,
    enter: RawFunction,
    kept: { close(): void }[],
  ) {
    return (...args: unknown[]) => {
      const lent: { close(): void }[] = [];
      let thrown: { cause: unknown } | undefined;
      let running = true;
      const failed = (cause: unknown) => {
        if (running) thrown ??= { cause };
        else report(cause);
      };
      try {
        const raw = pass(name, types, args, (type, run) => {
          const callback = host.callback(opened, rawCallback(type), guarded(type, run, failed));
          (type.keep ? kept : lent).push(callback);
          return callback.address;
        });
        const result = enter(...raw);
        if (thrown) throw stopRetry(callbackError(name, thrown));
        if (isPromise(result)) return result.then((value) => answer(returns, value));
        return answer(returns, result);
      } finally {
        running = false;
        for (const callback of lent) callback.close();
      }
    };
  }
  return hostBinding<CLibrary<D>>("FFI", acquire, (methods) => methods as never, {
    ...opener,
    later: true,
  });
}

function callbackError(name: string, thrown: { cause: unknown }) {
  return new Error("A function passed to " + name + " threw. C carried on and finished.", thrown);
}

/**
 * Call a function by its address, for example one a library returned. The library must stay open.
 * Node cannot do this.
 */
export function cFunctionAt<
  const P extends readonly Exclude<CArgument, CCallback>[],
  const R extends CFunction["returns"],
>(address: bigint, args: P, returns: R): (...args: Given<P>) => Answer<R> {
  if (!address) throw new TypeError("Pass the address of a function.");
  const enter = cHost().at(address, rawSignature({ args, returns }));
  return (...given: unknown[]) =>
    answer(
      returns,
      enter(
        ...pass("The function", args, given, () => {
          throw new TypeError("Pass the address of a function C can call.");
        }),
      ),
    ) as Answer<R>;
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
  if (!isUint8Array(bytes) || !bytes.length)
    throw new TypeError("Pass a Uint8Array that is not empty.");
  return cHost().addressOf(bytes);
}
