import type { DynamicLibrary } from "node:ffi";
import type { Worker } from "node:worker_threads";
import type { Field, Scalar, Struct } from "./c";
import { withEffect } from "./explained";
import { sizeOf } from "./layout";
import type { NativeSymbols } from "./native";
import { bunFfi, library as opener, nodeFfi, workerAllowed } from "./native";

/**
 * What crosses, in names every host shares. A pointer is passed as `u64` and a bool as `u8`, which
 * are the same registers on 64-bit targets. `view` is the address of a buffer we keep alive.
 */
export type RawType = Exclude<Scalar, "bool" | "pointer" | "usize" | "isize"> | "view" | "void";
export type RawValue = number | bigint | Uint8Array | null | undefined;
export type RawSignature = {
  readonly args: readonly (RawType | Struct<object>)[];
  readonly returns: RawType | Struct<object>;
};
export type RawFunction = (...args: RawValue[]) => unknown;
type RawCallback = {
  readonly args: readonly RawType[];
  readonly returns: RawType;
  readonly anyThread: boolean;
};

/** One opened library. */
type Opened = { file: string; exports: unknown; node?: DynamicLibrary };

type Host = {
  /** Learns of every library, because a callback of the process can belong to any of them. */
  opened?(file: string): void;
  signature(signature: RawSignature, later: boolean): NativeSymbols[string];
  /** Declares exported data, where the host resolves it while opening. */
  readonly data?: NativeSymbols[string];
  /** The address of exported data. */
  dataAddress(opened: Opened, name: string): bigint;
  /** Call a function by address. */
  at(address: bigint, signature: RawSignature): RawFunction;
  /** The same, and a function that gives the errno of the last such call. */
  withErrno?(address: bigint, signature: RawSignature): [RawFunction, () => number];
  callback(
    // Without a library the callback belongs to the process.
    opened: Opened | undefined,
    signature: RawCallback,
    run: (...args: never[]) => unknown,
  ): { address: bigint; close(): void };
  addressOf(view: Uint8Array): bigint;
  /** Memory C owns, without a copy. */
  view(address: bigint, length: number): ArrayBuffer;
  text(address: bigint): string;
};

const isStruct = (type: RawType | Struct<object>): type is Struct<object> =>
  typeof type !== "string";

const pinned = new Set<string>();
/**
 * Keep the code of a library until the process ends. A library can leave a function to run when a
 * thread ends, and a host unloads the library of a worker before that. Linux and Windows then end the
 * process.
 */
export function neverUnload(file: string) {
  if (pinned.has(file)) return;
  if (process.platform === "win32") return pinOnWindows(file);
  const lazyAndForGood = 1 | (process.platform === "darwin" ? 0x80 : 0x1000);
  const signature = cHost().signature({ args: ["view", "i32"], returns: "u64" }, false);
  // Asked through the library itself, the loader needs no grant for another file. Before glibc 2.34
  // it has a file of its own, which not every library names.
  for (const place of [file, "libdl.so.2"]) {
    let loader;
    try {
      loader = opener(place, { dlopen: signature }, true).acquire();
    } catch {
      continue;
    }
    const { dlopen } = loader.exports as { dlopen: RawFunction };
    dlopen(new TextEncoder().encode(file + "\0"), lazyAndForGood);
    loader.release();
    pinned.add(file);
    return;
  }
}

function pinOnWindows(file: string) {
  const system = opener(
    "kernel32.dll",
    {
      GetModuleHandleExW: cHost().signature(
        { args: ["i32", "view", "view"], returns: "i32" },
        false,
      ),
    },
    true,
  );
  // Deno asks the user about a library nobody granted. A grant for one file leaves this one unloading.
  if ("authorize" in system && !system.authorize?.()) return;
  const { exports, release } = system.acquire();
  const { GetModuleHandleExW: find } = exports as { GetModuleHandleExW: RawFunction };
  const untilTheProcessEnds = 1;
  find(untilTheProcessEnds, new Uint8Array(Buffer.from(file + "\0", "utf16le")), new Uint8Array(8));
  release();
  pinned.add(file);
}

/** Deno calls a web worker the main thread, and only that worker has the other name. */
export const onWorker = () =>
  "WorkerGlobalScope" in globalThis ||
  !process.getBuiltinModule("node:worker_threads").isMainThread;

let known: Host | undefined;
export function cHost(): Host {
  return (known ??=
    typeof Bun !== "undefined" ? bunHost() : "Deno" in globalThis ? denoHost() : nodeHost());
}

/** Bun's types leave out that the names are all it needs. A struct goes to our own function as an address. */
const bunType = (type: RawType | Struct<object>) =>
  (isStruct(type) || type === "view" ? "ptr" : type) as "ptr";

const bunSignature = ({ args, returns }: { args: RawSignature["args"]; returns: RawType }) => ({
  args: args.map(bunType),
  returns: bunType(returns),
});

function bunHost(): Host {
  const ffi = bunFfi();
  return {
    signature: ({ args, returns }) =>
      isStruct(returns) || args.some(isStruct)
        ? // Only the address matters. A compiled function makes the call.
          { args: [], returns: "void" }
        : bunSignature({ args, returns }),
    data: { args: [], returns: "void" },
    dataAddress(opened, symbol) {
      const { ptr } = (opened.exports as Record<string, { ptr: number }>)[symbol] ?? {};
      if (!ptr) throw new Error("Missing " + symbol);
      return BigInt(ptr);
    },
    at(address, wanted) {
      if (isStruct(wanted.returns) || wanted.args.some(isStruct))
        return compiled(ffi, address, wanted);
      return ffi.CFunction({
        ...bunSignature({ args: wanted.args, returns: wanted.returns }),
        ptr: address,
      }) as unknown as RawFunction;
    },
    // A runtime can change errno between two calls, so one compiled function calls and reads.
    withErrno(address, wanted) {
      const saved = new Int32Array(1);
      const enter = compiled(ffi, address, wanted, saved);
      return [enter, () => saved[0]!];
    },
    callback(_, { args, returns, anyThread }, run) {
      const callback = new ffi.JSCallback(run, {
        ...bunSignature({ args, returns }),
        threadsafe: anyThread,
      });
      if (!callback.ptr) throw new Error("Bun created no callback.");
      return { address: BigInt(callback.ptr), close: () => callback.close() };
    },
    addressOf(view) {
      // A small array can move until something asks for its buffer.
      void view.buffer;
      return BigInt(ffi.ptr(view));
    },
    view: (address, length) => ffi.toArrayBuffer(address, 0, length),
    text: (address) => new ffi.CString(Number(address) as never).toString(),
  };
}

type Half = "double" | "uint64_t";

/** The kind of register C on x64 uses for each half of a small struct. */
function halvesOf(type: Struct<object>): Half[] {
  const halves: Half[] = type.size > 8 ? ["double", "double"] : ["double"];
  function mark(field: Field, at: number) {
    if (Array.isArray(field)) {
      const [element, count] = field as readonly [Field, number];
      for (let i = 0; i < count; i++) mark(element, at + i * sizeOf(element));
    } else if (typeof field !== "string") {
      const { fields, offsets } = field as Struct<Record<string, unknown>>;
      for (const [name, inner] of Object.entries(fields)) mark(inner, at + (offsets[name] ?? 0));
    } else if (field !== "f32" && field !== "f64") halves[at < 8 ? 0 : 1] = "uint64_t";
  }
  mark(type, 0);
  return halves;
}

/**
 * The halves of a struct that needs both kinds of register. Bun's C compiler puts such a struct into
 * one kind on Linux and macOS (seen in Bun 1.5.0), so C would read whatever the right register held
 * before. Passed as two loose values, the halves arrive where C looks. Windows never splits a struct.
 */
function mixedHalves(type: RawType | Struct<object>): Half[] | undefined {
  if (process.arch !== "x64" || process.platform === "win32") return undefined;
  if (!isStruct(type) || type.size > 16) return undefined;
  const halves = halvesOf(type);
  return halves.length === 2 && halves[0] !== halves[1] ? halves : undefined;
}

/** Whether every such struct gets its registers. Without them C wants it whole on the stack. */
function halvesFit({ args, returns }: RawSignature): boolean {
  const free = { double: 8, uint64_t: isStruct(returns) && returns.size > 16 ? 5 : 6 };
  return args.every((type) => {
    const wanted: Half[] = isStruct(type)
      ? type.size > 16
        ? []
        : halvesOf(type)
      : [type === "f32" || type === "f64" ? "double" : "uint64_t"];
    const count = (kind: Half) => wanted.filter((half) => half === kind).length;
    if (count("double") > free.double || count("uint64_t") > free.uint64_t)
      return !mixedHalves(type);
    for (const half of wanted) free[half]--;
    return true;
  });
}

/**
 * C that clears the error code of the calling thread, and C that reads it. On Windows that is the code
 * of the system, as in the standard library of Rust. The C library there keeps an errno of its own.
 */
function errnoOf({ dlopen }: typeof import("bun:ffi")): readonly [clear: string, read: string] {
  const find = (file: string, name: string) => {
    const symbols: object = dlopen(file, { [name]: { args: [], returns: "ptr" } }).symbols;
    return (Object.values(symbols)[0] as { ptr: number }).ptr + "ull";
  };
  if (process.platform === "win32")
    return [
      "((void (*)(int))" + find("kernel32.dll", "SetLastError") + ")(0); ",
      "((int (*)(void))" + find("kernel32.dll", "GetLastError") + ")()",
    ];
  const place =
    process.platform === "darwin"
      ? find("/usr/lib/libSystem.B.dylib", "__error")
      : find("libc.so.6", "__errno_location");
  return ["int *place = ((int *(*)(void))" + place + ")(); *place = 0; ", "*place"];
}

/** Whether only a function from Bun's C compiler can make this call. */
export const needsCompiler = ({ args, returns }: RawSignature, errno?: boolean): boolean =>
  typeof Bun !== "undefined" && (errno === true || isStruct(returns) || args.some(isStruct));

const compileNothing = `
const { parentPort, workerData } = require("node:worker_threads");
const symbols = { ready: { args: [], returns: "void" } };
require("bun:ffi").cc({ source: workerData, flags: ["-nostdlib"], symbols });
parentPort.postMessage(0);`;

let compilerReady: Promise<void> | undefined;
/**
 * The first compilation of a process makes Bun run `xcrun` on macOS and wait 13 to 30 ms for the
 * place of headers we never use. No option prevents that (read in Bun 1.5.0, `ffi_body.rs`), but the
 * whole process remembers the answer, so let another thread ask first.
 */
export async function readyCompiler(): Promise<void> {
  if (process.platform !== "darwin") return;
  return (compilerReady ??= inFile("void ready(void) {}\n", (file, remove) => {
    const { Worker } = process.getBuiltinModule("node:worker_threads");
    return new Promise<void>((resolve) => {
      const worker = new Worker(compileNothing, { eval: true, workerData: file });
      // A failure costs nothing: the caller's own compilation then waits, or says what is wrong.
      const done = () => (remove(), resolve());
      worker.once("message", done);
      worker.once("error", done);
      worker.once("exit", done);
    });
  }));
}

/** Bun compiles only what lies in a file. */
function inFile<T>(source: string, use: (file: string, remove: () => void) => T): T {
  const { mkdtempSync, rmSync, writeFileSync } = process.getBuiltinModule("node:fs");
  const { join } = process.getBuiltinModule("node:path");
  const { tmpdir } = process.getBuiltinModule("node:os");
  const dir = mkdtempSync(join(tmpdir(), "native-boundary-c-"));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  try {
    const file = join(dir, "call.c");
    writeFileSync(file, source);
    return use(file, remove);
  } catch (error) {
    remove();
    throw error;
  }
}

/**
 * Bun passes no struct by value and gives no errno, but its C compiler can do both. With `saved` the
 * function also stores errno there, 0 if C did not set it.
 */
function compiled(
  ffi: typeof import("bun:ffi"),
  address: bigint,
  { args, returns }: RawSignature,
  saved?: Int32Array,
): RawFunction {
  const names = new Map<Struct<object>, string>();
  // A server image has no C headers and no library to link, so this needs neither. The compiler
  // itself calls memmove to copy a struct.
  let source =
    "typedef unsigned long long uint64_t;\n" +
    "void *memmove(void *to, const void *from, __SIZE_TYPE__ size) {" +
    " for (__SIZE_TYPE__ i = 0; i < size; i++) ((char *)to)[i] = ((const char *)from)[i];" +
    " return to; }\n";
  const scalars: Record<Exclude<RawType, "view" | "void">, string> = {
    i8: "signed char",
    u8: "unsigned char",
    i16: "short",
    u16: "unsigned short",
    i32: "int",
    u32: "unsigned int",
    i64: "long long",
    u64: "uint64_t",
    f32: "float",
    f64: "double",
  };
  function declare(type: Struct<object>): string {
    let own = names.get(type);
    if (!own) {
      const fields = Object.values(type.fields).map((field, i) => member(field, "f" + i));
      names.set(type, (own = "S" + names.size));
      source += "typedef struct { " + fields.join(" ") + " } " + own + ";\n";
    }
    return own;
  }
  function member(field: Field, called: string): string {
    if (Array.isArray(field)) return member(field[0], called + "[" + field[1] + "]");
    return cName(field as Exclude<Field, readonly unknown[]>) + " " + called + ";";
  }
  function cName(type: Extract<Field, string> | RawType | Struct<object>): string {
    if (typeof type !== "string") return declare(type);
    if (type === "view") return "void *";
    if (type === "void") return "void";
    if (type === "bool") return "_Bool";
    if (type === "pointer" || type === "usize" || type === "cstring" || type === "bytes")
      return "uint64_t";
    return scalars[type === "isize" ? "i64" : type];
  }
  if (!halvesFit({ args, returns }))
    throw new TypeError(
      "Pass a pointer to the struct. Bun cannot pass it by value after so many arguments.",
    );
  const types = args.map(cName);
  const answerHalves = mixedHalves(returns);
  const result = answerHalves ? "uint64_t" : cName(returns);
  const taken = types.map(
    (type, i) => (isStruct(args[i] ?? "void") ? type + " *" : type + " ") + "a" + i,
  );
  const halves = args.map(mixedHalves);
  const parameters = types.map((type, i) => halves[i]?.join(", ") ?? type);
  const passed = types.map(
    (_, i) =>
      halves[i]?.map((half, n) => "((" + half + " *)a" + i + ")[" + n + "]").join(", ") ??
      (isStruct(args[i] ?? "void") ? "*a" : "a") + i,
  );
  const call =
    "((" +
    result +
    " (*)(" +
    (parameters.join(", ") || "void") +
    "))" +
    address +
    "ull)(" +
    passed.join(", ") +
    ")";
  const answers = isStruct(returns);
  if (answers) taken.push("void *out");
  source += (answers ? "void" : result) + " call(" + (taken.join(", ") || "void") + ") { ";
  let after = "";
  if (saved) {
    // Its own memory no longer moves once something has asked for the buffer.
    void saved.buffer;
    const [clear, read] = errnoOf(ffi);
    // On x64 this compiler cuts an address written as a constant to 32 bits.
    source += "int *saved = (int *)" + ffi.ptr(saved) + "ull; " + clear;
    after = "*saved = " + read + "; ";
  }
  if (answerHalves) {
    // The function also left a float behind. Only its register tells which one.
    const whole = answerHalves.indexOf("uint64_t");
    source += "uint64_t whole = " + call + "; double real; ";
    source += '__asm__("movq %%xmm0, %0" : "=m"(real)); ' + after;
    source +=
      "((uint64_t *)out)[" + whole + "] = whole; ((double *)out)[" + (1 - whole) + "] = real;";
  } else
    source +=
      returns === "void"
        ? call + "; " + after
        : result +
          " r = " +
          call +
          "; " +
          after +
          (answers ? "memmove(out, &r, sizeof r);" : "return r;");
  source += " }\n";
  return inFile(source, (file, remove) => {
    const type = {
      args: [...args.map(bunType), ...(answers ? (["ptr"] as const) : [])],
      returns: answers ? "void" : bunType(returns),
    } as const;
    const { symbols } = ffi.cc({
      source: file,
      flags: ["-nostdlib"],
      symbols: { call: type },
    });
    remove();
    // Bun 1.5.0 reads only the low half of a small integer here. The engine may store 7 as a fraction,
    // and C then gets 0. A function made from the address converts its arguments first.
    const { ptr } = symbols.call as unknown as { ptr?: number };
    if (!ptr) throw new Error("Bun gave no address for a compiled function.");
    const enter = ffi.CFunction({ ...type, ptr: ptr as never }) as unknown as RawFunction;
    return Object.assign(
      answers
        ? (...values: RawValue[]) => {
            const out = new Uint8Array(returns.size);
            enter(...values, out);
            return out;
          }
        : (...values: RawValue[]) => enter(...values),
      // Collecting the compiled library would free its code.
      { symbols },
    );
  });
}

function nodeType(type: RawType | Struct<object>) {
  if (isStruct(type)) throw new TypeError("Node cannot pass a struct by value. Pass a pointer.");
  return (type === "view" ? "buffer" : type) as "buffer";
}

const nodeSignature = ({ args, returns }: RawSignature) => ({
  arguments: args.map(nodeType),
  return: nodeType(returns),
});

/** Node 26.15.1 has the method, but its published types leave it out. */
type CallsByAddress = DynamicLibrary & {
  toFunction?(address: bigint, signature: ReturnType<typeof nodeSignature>): RawFunction;
};

function nodeHost(): Host {
  const ffi = nodeFfi();
  if (!ffi) throw new Error("Start Node with FFI enabled.");
  // Calling by address belongs to no library. Any open one can do it: the process itself, which
  // Windows does not offer, or a library that every Windows process has loaded.
  let own: CallsByAddress | undefined;
  const anyLibrary = (): CallsByAddress =>
    (own ??= new ffi.DynamicLibrary(process.platform === "win32" ? "kernel32.dll" : null));
  return {
    signature: nodeSignature,
    dataAddress: ({ node }, symbol) => (node as DynamicLibrary).getSymbol(symbol),
    at(address, wanted) {
      const library = anyLibrary();
      if (!library.toFunction)
        throw new Error(
          "This Node version cannot call a function by its address. Update Node or call an exported function.",
        );
      return library.toFunction(address, nodeSignature(wanted));
    },
    callback(opened, { args, returns, anyThread }, run) {
      if (anyThread)
        throw new Error(
          "Node runs a callback only on the thread that made it. Use a Rust service.",
        );
      const library = opened?.node ?? anyLibrary();
      const address = library.registerCallback(nodeSignature({ args, returns }), run as never);
      return { address, close: () => library.unregisterCallback(address) };
    },
    addressOf: (view) => ffi.getRawPointer(view),
    view: (address, length) => ffi.toArrayBuffer(address, length, false),
    text: (address) => ffi.toString(address) ?? "",
  };
}

type DenoPointer = { readonly __pointer: never } | null;
interface DenoFfi {
  UnsafePointer: {
    of(view: Uint8Array): DenoPointer;
    value(pointer: DenoPointer): bigint;
    create(address: bigint): DenoPointer;
  };
  UnsafePointerView: {
    getArrayBuffer(pointer: DenoPointer, length: number): ArrayBuffer;
    getCString(pointer: DenoPointer): string;
  };
  UnsafeFnPointer: new (pointer: DenoPointer, type: object) => { call: RawFunction };
  UnsafeCallback: {
    new (type: object, run: (...args: never[]) => unknown): DenoCallback;
    threadSafe(type: object, run: (...args: never[]) => unknown): DenoCallback;
  };
}
interface DenoCallback {
  readonly pointer: DenoPointer;
  unref(): number;
  close(): void;
}

function denoHost(): Host {
  const deno = Reflect.get(globalThis, "Deno") as DenoFfi;
  // Deno unloads every library when it exits, even while a thread of that library still returns from
  // our callback.
  const files = new Set<string>();
  let anyFile = false;
  const flat = (field: Field): unknown[] => {
    if (Array.isArray(field)) {
      const [element, count] = field as readonly [Field, number];
      return Array.from({ length: count }, () => flat(element)).flat();
    }
    if (typeof field !== "string") return [name(field as Struct<object>)];
    return [field === "cstring" || field === "bytes" ? "pointer" : field];
  };
  const name = (type: RawType | Struct<object>): unknown => {
    if (isStruct(type)) return { struct: Object.values(type.fields).flatMap(flat) };
    return type === "view" ? "buffer" : type;
  };
  const signature = ({ args, returns }: RawSignature) => ({
    parameters: args.map(name) as string[],
    result: name(returns) as string,
  });
  const pointer = (address: bigint) => deno.UnsafePointer.create(address);
  return {
    opened(file) {
      if (anyFile) neverUnload(file);
      files.add(file);
    },
    signature: (wanted, later) => ({ ...signature(wanted), ...(later && { nonblocking: true }) }),
    // Deno resolves data while opening and gives its address, never a value read once.
    data: { type: "pointer" } as unknown as NativeSymbols[string],
    dataAddress: (opened, symbol) =>
      deno.UnsafePointer.value((opened.exports as Record<string, DenoPointer>)[symbol] ?? null),
    at(address, wanted) {
      const target = new deno.UnsafeFnPointer(pointer(address), signature(wanted));
      return (...args) => target.call(...args);
    },
    callback(opened, { args, returns, anyThread }, run) {
      const { UnsafeCallback } = deno;
      if (anyThread && opened) neverUnload(opened.file);
      else if (anyThread && !anyFile) {
        anyFile = true;
        files.forEach(neverUnload);
      }
      const type = signature({ args, returns });
      const callback = anyThread
        ? UnsafeCallback.threadSafe(type, run)
        : new UnsafeCallback(type, run);
      if (anyThread) callback.unref();
      return { address: deno.UnsafePointer.value(callback.pointer), close: () => callback.close() };
    },
    addressOf: (view) => deno.UnsafePointer.value(deno.UnsafePointer.of(view)),
    view: (address, length) => deno.UnsafePointerView.getArrayBuffer(pointer(address), length),
    text: (address) => deno.UnsafePointerView.getCString(pointer(address)),
  };
}

// The worker opens the library again. Both opens share its code and its data.
const waiting = `
const { parentPort, workerData } = process.getBuiltinModule("node:worker_threads");
const { file, symbols } = workerData;
// Each open accepts one signature per symbol. Only another occurrence
// of the same symbol needs another open. Keep caller slots in their original order.
const batches = [];
const occurrences = new Map();
const slots = symbols.map(({ symbol, signature }) => {
  const index = occurrences.get(symbol) ?? 0;
  occurrences.set(symbol, index + 1);
  (batches[index] ??= Object.create(null))[symbol] = signature;
  return index;
});
const ffi = globalThis.Deno ?? (globalThis.Bun ? require("bun:ffi") : process.getBuiltinModule("node:ffi"));
const loaded = batches.map(wanted => {
  const library = ffi.dlopen(file, wanted);
  return library.symbols ?? library.functions;
});
const functions = symbols.map(({ symbol }, slot) => loaded[slots[slot]][symbol]);
parentPort.on("message", ({ id, slot, args }) => {
  try {
    parentPort.postMessage({ id, value: functions[slot](...args) });
  } catch (error) {
    parentPort.postMessage({ id, error });
  }
});
`;

/**
 * Run calls on another thread, one after the other. Bun and Node have no such call of their own, and
 * Deno's own picks any thread.
 * Buffers cross as addresses, so C writes into the caller's memory.
 */
export function awayFromLoop(
  file: string,
  wanted: readonly { name: string; symbol: string; signature: RawSignature }[],
) {
  const host = cHost();
  const symbols = wanted.map(({ name, symbol, signature }) => {
    const { args, returns } = signature;
    if (isStruct(returns) || args.some(isStruct))
      throw new TypeError("Pass a pointer to the struct. " + name + " runs on another thread.");
    const passed = args.map((type) => (type === "view" ? "u64" : type));
    return { symbol, signature: host.signature({ args: passed, returns }, false) };
  });
  type Waiting = { resolve(value: unknown): void; reject(error: unknown): void; kept: RawValue[] };
  const calls = new Map<number, Waiting>();
  let last = 0;
  let worker: Worker | undefined;
  function start() {
    const started = new (process.getBuiltinModule("node:worker_threads").Worker)(waiting, {
      eval: true,
      workerData: { file, symbols },
    });
    started.on("message", (reply: { id: number; value?: unknown; error?: unknown }) => {
      const call = calls.get(reply.id);
      calls.delete(reply.id);
      if (!calls.size) started.unref();
      if ("error" in reply) call?.reject(withEffect(reply.error, "uncertain"));
      else call?.resolve(reply.value);
    });
    // An error explains the loss. Only exit ends every outstanding buffer loan.
    let cause: unknown;
    started.on("error", (error) => {
      cause = error;
    });
    started.once("exit", (code) => {
      worker = undefined;
      if (!calls.size) return;
      const error = new Error(`C worker exited (${code}). Effects uncertain. Do not replay.`, {
        cause,
      });
      const failure = withEffect(error, "uncertain");
      for (const call of calls.values()) call.reject(failure);
      calls.clear();
    });
    started.unref();
    return (worker = started);
  }
  return {
    // Check before registration. A rejected call must never hold a
    // callback until library close. An existing worker needs no grant.
    canSubmit: () => !!worker || workerAllowed(),
    call(slot: number, args: RawValue[]) {
      return new Promise((resolve, reject) => {
        const passed = args.map((value) =>
          value === null ? 0n : value instanceof Uint8Array ? host.addressOf(value) : value,
        );
        const target = worker ?? start();
        const id = ++last;
        // Replies arrive on a later turn. A refused post must pin nothing.
        target.postMessage({ id, slot, args: passed }, []);
        if (!calls.size) target.ref();
        calls.set(id, { resolve, reject, kept: args });
      });
    },
    close: () => void worker?.terminate(),
  };
}
