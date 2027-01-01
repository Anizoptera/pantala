import { adapted } from "./acquire";
import type { Binding, WasmSource } from "@anizoptera/pantala/binding";
import { openService, type WasmSignature } from "./binding";
import { cSpan } from "./c-arguments";
import { cLibrary } from "./c";
import type {
  CArgument,
  CCallback,
  CDeclarations,
  CFunction,
  CLibrary,
  Scalar,
} from "@anizoptera/pantala/c";
import { byteSpan } from "./brands";
import { bloodDeclarations } from "./blood-table";
import { explained, withEffect } from "./explained";
import { rollBack } from "./release";
import { fromC, toC } from "./layout";
import { moduleBinding, type WasmInstance } from "./wasm";

/** A function a Blood library marks with `@export`. */
export type BloodFunction = {
  readonly symbol?: string;
  readonly args: readonly CArgument[];
  /** A `cstring` is copied. The library still owns the original. */
  readonly returns: CFunction["returns"];
  /** The text this function has to give, as `bloodTable` read it. Another one stops the opening. */
  readonly signatures?: string;
  /**
   * Run it on another thread and return a promise. The `later` calls of one opening run one after
   * the other. Leave the buffers alone until then.
   */
  readonly later?: true;
};
export type BloodDeclarations = Readonly<Record<string, BloodFunction>>;
/** A module reaches only functions it imports, and Blood exports no table to add others to. */
export type BloodModuleDeclarations = Readonly<
  Record<
    string,
    BloodFunction & {
      readonly args: readonly Exclude<CArgument, CCallback>[];
      readonly later?: never;
    }
  >
>;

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

// The same functions for the thread of the `later` calls, which has a crash record of its own.
const runtimeLater = {
  "later blood_thread_enter": {
    symbol: "blood_thread_enter",
    args: [],
    returns: "i32",
    later: true,
  },
  "later blood_last_trap_code": {
    symbol: "blood_last_trap_code",
    args: [],
    returns: "i32",
    later: true,
  },
  "later blood_last_trap_msg": {
    symbol: "blood_last_trap_msg",
    args: [],
    returns: "cstring",
    later: true,
  },
} as const satisfies CDeclarations;

// A getter can change the ABI even between two reads during construction.
// Check the same private argument list that dispatch will use.
function captureFunctions(declarations: BloodDeclarations, module: boolean) {
  const declared = new Map<string, BloodFunction>();
  return Object.entries(declarations).map(([name, form]) => {
    const args = [...form.args];
    const { symbol = name, returns, signatures, later } = form;
    // The adapter and the user's methods share one library. Shadowing
    // either end could turn a user call into a runtime operation.
    for (const key of [name, symbol]) {
      if (typeof key !== "string" || !key || key.includes("\0"))
        throw new TypeError("Pass a nonempty Blood name without a zero character.");
      if ([runtime, runtimeLater, moduleRuntime].some((own) => Object.hasOwn(own, key)))
        throw new TypeError(key + " belongs to the Blood runtime.");
    }
    if (name === "close" || name === "then")
      throw new TypeError("Use another method name and set symbol to " + name + ".");
    if (later && module)
      throw new TypeError(
        "A module runs on the thread that opened it, so " +
          name +
          " cannot take `later`. To keep the event loop free, open the module in a Worker.",
      );
    if (later && signatures !== undefined)
      throw new TypeError("Take `later` off " + name + ". Opening waits for its answer.");
    if (module && args.some(isCallback))
      throw new TypeError(
        name + " takes a callback, which only a native Blood library can call. Use `bloodLibrary`.",
      );
    // Wasm checks one signature per export. An alias must never replace
    // another method's validation, even when both accept JS numbers.
    const previous = declared.get(symbol);
    if (
      previous &&
      (returns !== previous.returns ||
        args.length !== previous.args.length ||
        args.some((type, i) => !sameArgument(type, previous.args[i]!)))
    )
      throw new TypeError("Use one Blood signature for " + symbol + ".");
    const captured = {
      args,
      returns,
      symbol,
      ...(signatures !== undefined && { signatures }),
      ...(later && { later }),
    };
    declared.set(symbol, captured);
    return [name, captured] as const;
  });
}

const isCallback = (type: CArgument): type is CCallback =>
  typeof type === "object" && "callback" in type;

/** Two declarations of one callback are two objects. */
function sameArgument(one: CArgument, other: CArgument) {
  if (!isCallback(one) || !isCallback(other)) return one === other;
  return (
    one.returns === other.returns &&
    one.callback.length === other.callback.length &&
    one.callback.every((type, i) => type === other.callback[i])
  );
}

/**
 * Experimental. Bind functions of a library built with `blood build --emit cdylib`. A wrong
 * declaration can corrupt memory. Those that `bloodTable` writes are compared at every opening.
 */
export function bloodLibrary<const D extends BloodDeclarations>(
  file: string,
  declarations: D,
): Binding<CLibrary<D>> {
  const functions = captureFunctions(declarations, false);
  const away = functions.some(([, { later }]) => later);
  const all = { ...Object.fromEntries(functions), ...runtime, ...(away && runtimeLater) };
  const library = (cLibrary as (...given: [string, CDeclarations, boolean]) => Binding<object>)(
    file,
    all,
    true,
  );
  function adapt(exports: unknown, release: () => void) {
    const calls = exports as CLibrary<typeof runtime & typeof runtimeLater> &
      Record<string, (...args: never[]) => unknown>;
    // Blood asks every foreign thread to register before its first call, and to flush its
    // allocator caches when it is done.
    calls.blood_thread_enter();
    const methods: Record<string, unknown> = Object.create(null);
    // The next call could replace the text of a crash while it is read here.
    let last: Promise<unknown> = Promise.resolve();
    async function askLater(name: string, args: never[]) {
      // All three are sent in one turn, so nothing gets between them. A thread that had to be
      // replaced is registered again, and one that is registered stays so.
      const [, ran, trapped] = await Promise.allSettled([
        calls["later blood_thread_enter"](),
        (async () => calls[name]!(...args))(),
        calls["later blood_last_trap_code"](),
      ]);
      const failure = ran.status === "rejected" ? (ran.reason as { effect?: unknown }) : undefined;
      if (failure?.effect === "none") throw failure;
      // Without the record nobody knows whether the answer is one.
      if (trapped.status === "rejected") throw failure ?? trapped.reason;
      if (trapped.value)
        throw crash(name, trapped.value, await calls["later blood_last_trap_msg"](), failure);
      if (ran.status === "rejected") throw failure;
      return ran.value;
    }
    for (const [name, { later }] of functions) {
      if (later) {
        methods[name] = (...args: never[]) => {
          const answer = last.then(() => askLater(name, args));
          last = answer.catch(() => {});
          return answer;
        };
        continue;
      }
      const call = calls[name]!;
      methods[name] = (...args: never[]) => {
        let answer: unknown;
        let failure: { cause: unknown } | undefined;
        try {
          answer = call(...args);
        } catch (cause) {
          // A refused call left the record of an earlier one in place.
          if ((cause as { effect?: unknown }).effect === "none") throw cause;
          failure = { cause };
        }
        // Read before anything else enters the library. The next normal return erases it. A callback
        // can enter too, but only before this call wrote or erased the record at its own end.
        const code = calls.blood_last_trap_code();
        if (code) throw crash(name, code, calls.blood_last_trap_msg(), failure?.cause);
        if (failure) throw failure.cause;
        return answer;
      };
    }
    try {
      requireSignatures(functions, methods);
    } catch (failure) {
      // The caller of this releases the library itself.
      return rollBack(failure, () => calls.blood_thread_leave());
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
  }
  return adapted(library, adapt, (cause) =>
    // Each host words it differently and names one missing symbol, Deno any of them.
    Object.keys(runtime).some((own) => String(cause).includes(own))
      ? explained(
          "This is no library from `blood build --emit cdylib`, or it was built with `--rt-prefix`. Leave that option out: each library is opened on its own, so the names never meet.",
          undefined,
          { cause },
        )
      : cause,
  ) as Binding<CLibrary<D>>;
}

type Functions = ReturnType<typeof captureFunctions>;

/** Before the first call of the user. A changed signature would send values to the wrong places. */
function requireSignatures(functions: Functions, methods: Record<string, unknown>) {
  for (const [name, { signatures }] of functions) {
    if (signatures === undefined) continue;
    const given = readSignatures(methods[name] as SignatureReader);
    if (given === signatures) continue;
    const known = new Set(signatures.split("\n"));
    const changed = given.split("\n").find((line) => !known.has(line));
    throw explained(
      `This library has other signatures than its declarations${changed ? `: ${changed}` : "."} Generate them again with bloodTable.`,
    );
  }
}

type SignatureReader = (into: Uint8Array) => bigint;
function readSignatures(read: SignatureReader) {
  for (let into = new Uint8Array(4096); ;) {
    const length = Number(read(into));
    if (length <= into.length) return utf8.decode(into.subarray(0, length));
    into = new Uint8Array(length);
  }
}

/**
 * Experimental. Write the TypeScript declarations of a Blood library, for a file of your project.
 * `symbol` names the exported function that gives the text of `abi.c_header`.
 */
export async function bloodTable(file: string, symbol: string) {
  const opened = await openService(
    bloodLibrary(file, { read: { symbol, args: ["bytes+usize"], returns: "u64" } }),
  );
  if (!opened.ok) throw opened.error;
  try {
    return bloodDeclarations(readSignatures(opened.value.read), symbol);
  } finally {
    opened.value.close();
  }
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
  const raw = toC[type](value);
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
      return fromC[type](BigInt(Number(raw) >>> 0));
    default:
      return fromC[type](raw);
  }
}

/**
 * Experimental. Bind functions of a library built with
 * `blood build --emit cdylib --target wasm32-unknown-unknown`. It takes the declarations of
 * `bloodLibrary` and gives the same methods, so `prefer(bloodLibrary(..), bloodModule(..))` offers
 * both builds. Bytes are copied in and back, because a module reaches only its own memory.
 */
export function bloodModule<const D extends BloodModuleDeclarations>(
  source: WasmSource | (() => WasmSource),
  declarations: D,
): Binding<CLibrary<D>> {
  const required: Record<string, WasmSignature> = Object.create(null);
  const functions = captureFunctions(declarations, true);
  for (const [name, { symbol, args, returns }] of functions)
    required[symbol] ??= {
      parameters: args.flatMap((type) =>
        type === "bytes+usize" || type === "bytes+u32" ? ["i32", "i32"] : [carrier(type, name)],
      ),
      result: returns === "void" ? "void" : carrier(returns, name),
    };
  const abi = { ...required, ...moduleRuntime };
  return moduleBinding(source, abi, {}, project, { memory: true }) as Binding<CLibrary<D>>;

  function project(
    exports: unknown,
    { memory }: WasmInstance,
    { __wasm_call_ctors: construct }: WebAssembly.Instance["exports"],
  ) {
    if (!memory) throw new Error("The module does not export its memory.");
    // C code that a package links in can need them. Blood leaves them to whoever makes the instance.
    if (typeof construct === "function") construct();
    const calls = exports as Record<string, (...raw: unknown[]) => number | bigint | undefined>;
    const { __blood_last_trap_ptr: lastCrash } = calls;
    // Both allocation and the function itself can grow memory, detaching earlier views.
    const buffer = () => memory.buffer;
    const bytesAt = (at: number, length?: number) => new Uint8Array(buffer(), at, length);
    let crashed = false;

    // A runtime trap can strand allocator state just like a function trap.
    // A normal null allocation instead leaves earlier loans safe to return.
    function runtimeCall(symbol: string, a: number, b: number) {
      try {
        return Number(calls[symbol]!(a | 0, b | 0)) >>> 0;
      } catch (error) {
        crashed = true;
        throw error;
      }
    }

    function method(name: string, { args, returns, symbol = name }: BloodFunction) {
      return (...given: unknown[]) => {
        let entered = false;
        const lent: Loan[] = [];
        function release() {
          if (!crashed)
            for (const { at, bytes } of lent) runtimeCall("blood_free", at, bytes.length);
        }
        function lend(bytes: Uint8Array, back: boolean) {
          const at = runtimeCall("blood_alloc", bytes.length, 1);
          if (!at) throw new RangeError("The module has no room for " + bytes.length + " bytes.");
          if (at + bytes.length > buffer().byteLength) {
            crashed = true;
            throw new RangeError("Blood returned memory outside the module. Open it again.");
          }
          bytesAt(at, bytes.length).set(bytes);
          lent.push({ at, bytes, back });
          return at | 0;
        }
        function execute() {
          // A crash leaves its stack and its locks as they were.
          if (crashed) throw new Error(name + " did not run: the module crashed. Open it again.");
          if (given.length !== args.length)
            throw new TypeError(name + " takes " + args.length + " arguments, not " + given.length);
          // Validate every width before invoking even the module allocator.
          const raw: (number | bigint)[] = [];
          const inputs: Argument[] = [];
          for (const [i, type] of args.entries()) {
            if (typeof type !== "string")
              throw new TypeError("Wasm cannot pass a struct by value.");
            if (
              type !== "cstring" &&
              type !== "bytes" &&
              type !== "bytes+usize" &&
              type !== "bytes+u32"
            ) {
              raw.push(toModule(type, given[i]));
              continue;
            }
            const span = cSpan(name, given[i], type);
            // The lengths below are read as properties, and an array can carry its own.
            const bytes = span && byteSpan(span);
            if (bytes?.length) inputs.push({ slot: raw.length, bytes, back: type !== "cstring" });
            raw.push(0);
            if (type === "bytes+usize" || type === "bytes+u32") raw.push((bytes?.length ?? 0) | 0);
          }
          borrowRanges(inputs, raw, lend);
          let answer: number | bigint | undefined;
          entered = true;
          try {
            answer = calls[symbol]!(...raw);
          } catch (cause) {
            crashed = true;
            // The record starts with the number that `blood_last_trap_code` gives natively.
            const at = Number(lastCrash?.()) >>> 0;
            const code = new DataView(buffer(), at, 4).getInt32(0, true);
            throw crash(name, code, "Open the module again.", cause);
          } finally {
            // Also after a crash. What the function changed before it stays changed natively too.
            for (const { at, bytes, back } of lent) if (back) bytes.set(bytesAt(at, bytes.length));
          }
          if (returns === "void" || typeof returns !== "string") return undefined;
          if (returns !== "cstring") return fromModule(returns, answer ?? 0);
          if (!answer) return null;
          const text = bytesAt(Number(answer) >>> 0);
          const end = text.indexOf(0);
          if (end < 0) throw new RangeError(name + " returned text without a closing zero byte.");
          return utf8.decode(text.subarray(0, end));
        }
        try {
          let answer;
          try {
            answer = execute();
          } catch (failure) {
            return rollBack(failure, release);
          }
          release();
          return answer;
        } catch (error) {
          throw withEffect(error, entered ? "uncertain" : "none");
        }
      };
    }
    const methods = Object.fromEntries(functions.map(([name, form]) => [name, method(name, form)]));
    requireSignatures(functions, methods);
    return methods;
  }
}

// A leading BOM belongs to the returned string. Missing terminators and
// invalid UTF-8 cannot be repaired without changing the producer's answer.
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true });

type Loan = { bytes: Uint8Array; back: boolean; at: number };
type Argument = { slot: number; bytes: Uint8Array; back: boolean };

// Equal or overlapping views must point into the same allocation. Group by
// backing store, then merge only connected spans to avoid lending gaps.
function borrowRanges(
  inputs: Argument[],
  raw: (number | bigint)[],
  lend: (bytes: Uint8Array, back: boolean) => number,
) {
  if (inputs.length < 2) {
    const only = inputs[0];
    if (only) raw[only.slot] = lend(only.bytes, only.back);
    return;
  }
  const groups = new Map<ArrayBufferLike, Argument[]>();
  for (const input of inputs) {
    const buffer = input.bytes.buffer;
    const group = groups.get(buffer);
    if (group) group.push(input);
    else groups.set(buffer, [input]);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.bytes.byteOffset - b.bytes.byteOffset);
    for (let first = 0; first < group.length;) {
      const { bytes, back } = group[first]!;
      const start = bytes.byteOffset;
      let end = start + bytes.length;
      let next = first + 1;
      while (next < group.length) {
        const view = group[next]!.bytes;
        if (view.byteOffset >= end) break;
        end = Math.max(end, view.byteOffset + view.length);
        next++;
      }
      const base = lend(
        end - start === bytes.length ? bytes : new Uint8Array(bytes.buffer, start, end - start),
        back,
      );
      while (first < next) {
        const view = group[first++]!;
        raw[view.slot] = (base + view.bytes.byteOffset - start) | 0;
      }
    }
  }
}
