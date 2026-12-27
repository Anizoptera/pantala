import { adapted } from "./acquire";
import type { Binding, WasmSource } from "native-boundary/binding";
import type { WasmSignature } from "./binding";
import { byteSpan, isUint8Array } from "./brands";
import { cLibrary } from "./c";
import type {
  CArgument,
  CCallback,
  CDeclarations,
  CFunction,
  CLibrary,
  Scalar,
} from "native-boundary/c";
import { withEffect } from "./explained";
import { fromScalar, scalar } from "./layout";
import { moduleBinding } from "./wasm";

/** A function a Blood library marks with `@export`. */
export type BloodFunction = {
  readonly symbol?: string;
  readonly args: readonly Exclude<CArgument, CCallback>[];
  /** A `cstring` is copied. The library still owns the original. */
  readonly returns: CFunction["returns"];
  readonly later?: never;
};
export type BloodDeclarations = Readonly<Record<string, BloodFunction>>;

/** The function started and crashed. What it did before that stays done. */
export interface BloodCrash extends Error {
  readonly effect: "uncertain";
  /** Blood's number for the kind of crash. */
  readonly code: number;
}

// The compiler adds these to every library. A build that renames them with `--rt-prefix` does not
// open, because without them a crash would look like the answer 0.
const runtime = {
  blood_thread_enter: { args: [], returns: "i32" },
  blood_thread_leave: { args: [], returns: "void" },
  blood_last_trap_code: { args: [], returns: "i32" },
  blood_last_trap_msg: { args: [], returns: "cstring" },
} as const satisfies CDeclarations;

// A getter can change the ABI even between two reads during construction.
// Check the same private argument list that dispatch will use.
function captureFunctions(declarations: BloodDeclarations) {
  const signatures = new Map<string, BloodFunction>();
  return Object.entries(declarations).map(([name, form]) => {
    const args = [...form.args];
    const { symbol = name, returns } = form;
    // The adapter and the user's methods share one library. Shadowing
    // either end could turn a user call into a runtime operation.
    for (const key of [name, symbol]) {
      if (typeof key !== "string" || !key || key.includes("\0"))
        throw new TypeError("Pass a nonempty Blood name without a zero character.");
      if (Object.hasOwn(runtime, key) || Object.hasOwn(moduleRuntime, key))
        throw new TypeError(key + " belongs to the Blood runtime.");
    }
    if (name === "close" || name === "then")
      throw new TypeError("Use another method name and set symbol to " + name + ".");
    // Blood keeps the record of a crash on the thread that ran the call. A `later` call runs on
    // another thread, and a callback can enter the library again and erase the record.
    if (form.later || args.some((type) => typeof type === "object" && "callback" in type))
      throw new TypeError(
        "Blood functions take no `later` and no callbacks. To keep the event loop free, open the library in a Worker and call " +
          name +
          " there.",
      );
    // Wasm checks one signature per export. An alias must never replace
    // another method's validation, even when both accept JS numbers.
    const previous = signatures.get(symbol);
    if (
      previous &&
      (returns !== previous.returns ||
        args.length !== previous.args.length ||
        args.some((type, i) => type !== previous.args[i]))
    )
      throw new TypeError("Use one Blood signature for " + symbol + ".");
    const captured = { args, returns, symbol };
    signatures.set(symbol, captured);
    return [name, captured] as const;
  });
}

/**
 * Experimental. Bind functions of a library built with `blood build --emit cdylib`. The declarations
 * must match its header: a wrong one can corrupt memory, and nothing can check it.
 */
export function bloodLibrary<const D extends BloodDeclarations>(
  file: string,
  declarations: D,
): Binding<CLibrary<D>> {
  const functions = captureFunctions(declarations);
  const library = cLibrary(file, { ...Object.fromEntries(functions), ...runtime });
  return adapted(library, (exports, release) => {
    const calls = exports as CLibrary<typeof runtime> &
      Record<string, (...args: never[]) => unknown>;
    // Blood asks every foreign thread to register before its first call, and to flush its
    // allocator caches when it is done.
    calls.blood_thread_enter();
    const methods: Record<string, unknown> = Object.create(null);
    for (const [name] of functions) {
      const call = calls[name]!;
      methods[name] = (...args: never[]) => {
        const answer = call(...args);
        // Read before anything else enters the library. The next normal return erases it.
        const code = calls.blood_last_trap_code();
        if (code) throw crash(name, code, calls.blood_last_trap_msg());
        return answer;
      };
    }
    return {
      exports: methods,
      release() {
        try {
          calls.blood_thread_leave();
        } finally {
          release();
        }
      },
    };
  }) as Binding<CLibrary<D>>;
}

function crash(name: string, code: number, message: string | null, cause?: unknown): BloodCrash {
  const error = new Error(
    name + " crashed. Check what it changed before calling it again. " + (message ?? ""),
    { cause },
  );
  return Object.assign(error, { effect: "uncertain", code } as const);
}

// The names Blood gives its allocator and its crash record there.
const moduleRuntime = {
  blood_alloc: { parameters: ["i32", "i32"], result: "i32" },
  blood_free: { parameters: ["i32", "i32"], result: "void" },
  __blood_last_trap_ptr: { parameters: [], result: "i32" },
} as const satisfies Record<string, WasmSignature>;

/** How one declared type crosses. Addresses and sizes have 32 bits there. */
function carrier(
  type: Exclude<BloodFunction["args"][number] | BloodFunction["returns"], "void">,
  name: string,
) {
  if (typeof type !== "string")
    throw new TypeError(
      name + " passes a struct by value. A WebAssembly module takes numbers, text and bytes.",
    );
  if (type === "f32" || type === "f64") return type;
  return type === "i64" || type === "u64" ? "i64" : "i32";
}

/** A WebAssembly integer has no sign of its own. The caller sends signed ones and gets them back. */
function toModule(type: Scalar, value: unknown) {
  const raw = scalar(type, value);
  if (type === "f32" || type === "f64") return raw;
  if (type === "i64" || type === "u64") return BigInt.asIntN(64, BigInt(raw));
  const number = Number(raw);
  if (type === "isize" ? number !== (number | 0) : number >= 2 ** 32)
    throw new TypeError("Pass a value that fits " + type + " in a 32-bit module, not " + raw + ".");
  return number | 0;
}
function fromModule(type: Scalar, raw: number | bigint) {
  switch (type) {
    case "u64":
      return BigInt.asUintN(64, BigInt(raw));
    case "u32":
      return Number(raw) >>> 0;
    case "usize":
    case "pointer":
      return fromScalar(type, BigInt(Number(raw) >>> 0));
    default:
      return fromScalar(type, raw);
  }
}

/**
 * Experimental. Bind functions of a library built with
 * `blood build --emit cdylib --target wasm32-unknown-unknown`. It takes the declarations of
 * `bloodLibrary` and gives the same methods, so `prefer(bloodLibrary(..), bloodModule(..))` offers
 * both builds. Bytes are copied in and back, because a module reaches only its own memory.
 */
export function bloodModule<const D extends BloodDeclarations>(
  source: WasmSource | (() => WasmSource),
  declarations: D,
): Binding<CLibrary<D>> {
  const required: Record<string, WasmSignature> = Object.create(null);
  const functions = captureFunctions(declarations);
  for (const [name, { symbol, args, returns }] of functions)
    required[symbol] ??= {
      parameters: args.flatMap((type) =>
        type === "bytes+usize" || type === "bytes+u32" ? ["i32", "i32"] : [carrier(type, name)],
      ),
      result: returns === "void" ? "void" : carrier(returns, name),
    };
  return moduleBinding(source, { ...required, ...moduleRuntime }, {}, (exports, { memory }) => {
    if (!memory) throw new Error("The module does not export its memory.");
    const calls = exports as Record<string, (...raw: unknown[]) => number | bigint | undefined>;
    const { __blood_last_trap_ptr: lastCrash } = calls;
    const bytesAt = (at: number, length?: number) => new Uint8Array(memory.buffer, at, length);
    let crashed = false;

    /** Lay bytes where the module can reach them. */
    function lend(bytes: Uint8Array) {
      if (!bytes.length) return 0;
      const at = Number(calls.blood_alloc?.(bytes.length, 1)) >>> 0;
      if (!at) throw new RangeError("The module has no room for " + bytes.length + " bytes.");
      bytesAt(at).set(bytes);
      return at;
    }

    function method(name: string, { args, returns, symbol = name }: BloodFunction) {
      return (...given: unknown[]) => {
        let entered = false;
        const lent: { at: number; bytes: Uint8Array; back: boolean }[] = [];
        try {
          // A crash leaves its stack and its locks as they were.
          if (crashed) throw new Error(name + " did not run: the module crashed. Open it again.");
          if (given.length !== args.length)
            throw new TypeError(name + " takes " + args.length + " arguments, not " + given.length);
          const raw = args.flatMap((type, i) => {
            const value = given[i];
            if (typeof type !== "string") return [];
            const text = type === "cstring";
            if (!text && !type.startsWith("bytes")) return toModule(type as Scalar, value);
            if (value !== null && !(text ? isText(value) : isUint8Array(value)))
              throw new TypeError("Pass " + name + (text ? cText : " a Uint8Array or null."));
            const bytes = text
              ? new TextEncoder().encode(value === null ? "" : value + "\0")
              : value === null
                ? new Uint8Array()
                : byteSpan(value as Uint8Array);
            const at = lend(bytes);
            lent.push({ at, bytes, back: !text });
            return type === "bytes" || text ? at | 0 : [at | 0, bytes.length];
          });
          let answer: number | bigint | undefined;
          entered = true;
          try {
            answer = calls[symbol]!(...raw);
          } catch (cause) {
            crashed = true;
            // The record starts with the number that `blood_last_trap_code` gives natively.
            const record = bytesAt(Number(lastCrash?.()) >>> 0, 4).slice();
            const [code = 0] = new Int32Array(record.buffer);
            throw crash(name, code, "Open the module again.", cause);
          } finally {
            // Also after a crash. What the function changed before it stays changed natively too.
            for (const { at, bytes, back } of lent)
              if (back && at) bytes.set(bytesAt(at, bytes.length));
          }
          if (returns === "void" || typeof returns !== "string") return undefined;
          if (returns !== "cstring") return fromModule(returns, answer ?? 0);
          const text = answer ? bytesAt(Number(answer) >>> 0) : undefined;
          return text ? new TextDecoder().decode(text.subarray(0, text.indexOf(0))) : null;
        } catch (error) {
          throw withEffect(error, entered ? "uncertain" : "none");
        } finally {
          if (!crashed)
            for (const { at, bytes } of lent) if (at) calls.blood_free?.(at, bytes.length);
        }
      };
    }
    return Object.fromEntries(functions.map(([name, form]) => [name, method(name, form)]));
  }) as Binding<CLibrary<D>>;
}

const cText = " a well-formed string without a zero character.";
const isText = (value: unknown) => typeof value === "string" && !/\p{Surrogate}|\0/u.test(value);
