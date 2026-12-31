import type { Binding, CallTable, WasmSource } from "./binding";
import { hostBinding, unavailableBinding } from "./acquire";
import { openService } from "./calls";
import { functionOf, nativeLane, requireModule, wasmLanes } from "./calls-lanes";
import type { ByAddress } from "./calls-lanes";
import { addonPort, nativePort, ownAddonPort, wasmPort } from "./calls-port";
import { addonWait, denoSignature } from "./calls-deno";
import { registerSymbols } from "./calls-registers";
import type { RegisterEntry } from "./calls-registers";
import type { PortHooks } from "./calls-port";
import type { RawTable } from "./calls-tables";
import { builtTable, checkedEntry, partsOf, routed, serviceNumber } from "./calls-tables";
import { WAIT } from "./calls-wire";
import type { Entry } from "./calls-wire";
import { explained } from "./explained";
import { pathOf } from "./files";
import type { Place } from "./files";
import {
  addon,
  ffiAllowed,
  hasNativeLoader,
  library,
  nativeAccess,
  nodeFfi,
  prepareLibrary,
} from "./native";
import type { NativeSymbols, OpenLibrary } from "./native";
import { systemCalls } from "./wasi";
import { moduleBinding } from "./wasm";

// Close after the running callback returned. A host may still be inside the one being closed.
const afterwards = (work: () => void) => void setImmediate(work);

const loaded = (exports: unknown) => exports as never;

/** Stands for the entry of a module that the build leaves out. Nothing calls it. */
const nowhere = () => Number.NaN;
const nothing = new Uint8Array(1);

// A port owns handles and immediate callbacks too. Only delayed answers
// (including generated stream reads) and objects Rust keeps need a signal or a waiting thread.
const needsListener = ({ calls }: Pick<CallTable<object>, "calls">) =>
  calls.some((call) => call.later || call.interfaces);

/** The entry of each function whose arguments fit in registers. */
const registersOf = (exports: unknown, symbols: ReturnType<typeof registerSymbols>) =>
  new Map(
    symbols.map(({ number, symbol }) => [number, functionOf<RegisterEntry>(exports, symbol)]),
  );

// Every argument is a float. Node puts a wrapper in JavaScript around each function with an integer
// argument, which took three times as long as the call.
function registerSignature(count: number) {
  const numbers = (type: string) => Array.from({ length: count }, () => type);
  if (typeof Bun !== "undefined") return { args: numbers("f64"), returns: "f64" };
  if ("Deno" in globalThis) return { parameters: numbers("f64"), result: "f64" };
  return { arguments: numbers("float64"), return: "float64" };
}

// Node turns integers and buffers into C in JavaScript, in 250 ns for each call. Floats go straight
// to C, and an address fits in one.
const BY_ADDRESS = "_by_address";
const fiveFloats = { arguments: Array.from({ length: 5 }, () => "float64"), return: "float64" };

function nearEntry(table: RawTable, exports: unknown): ByAddress {
  const ffi = nodeFfi()!;
  return {
    enter: routed(
      table,
      partsOf(table).map(({ symbol, absent }) =>
        absent ? nowhere : functionOf<Entry>(exports, symbol + BY_ADDRESS),
      ),
    ),
    addressOf: (view) => (ffiAllowed() ? Number(ffi.getRawPointer(view)) : undefined),
  };
}

/** The table for what this file holds, if it leaves modules out. Each question opens the file. */
function tableOf(file: string, table: RawTable, signature: NativeSymbols[string]) {
  const opened: OpenLibrary[] = [];
  try {
    return builtTable(table, (symbol) => {
      try {
        opened.push(library(file, { [symbol]: signature }).acquire());
        return true;
      } catch {
        return false;
      }
    });
  } finally {
    // Together, so that the file is not loaded once more for each question.
    for (const { release } of opened) release();
  }
}

export function nativeCallsBinding<T extends object>(
  place: Place,
  whole: CallTable<T>,
  requireCallback = false,
): Binding<T> {
  if (!hasNativeLoader()) return unavailableBinding<T>("FFI", "FFI unavailable");
  const file = pathOf(place);
  const signature =
    typeof Bun !== "undefined"
      ? { args: ["u32", "ptr", "u32", "ptr", "u32"], returns: "f64" }
      : "Deno" in globalThis
        ? denoSignature
        : { arguments: ["uint32", "buffer", "uint32", "buffer", "uint32"], return: "float64" };
  const listen = needsListener(whole);
  const onNode = "arguments" in signature;
  function wanted(from: RawTable) {
    const descriptor: Record<string, NativeSymbols[string]> = {};
    for (const { symbol, absent } of partsOf(from)) {
      if (absent) continue;
      descriptor[symbol] = signature;
      if (onNode) descriptor[symbol + BY_ADDRESS] = fiveFloats;
    }
    const registers = registerSymbols(from);
    for (const { symbol, count } of registers) descriptor[symbol] = registerSignature(count);
    // Deno can wait on another thread without a callback, and so without a wider grant.
    if (listen && "parameters" in signature) {
      const wait = { ...signature, name: from.symbol, nonblocking: true };
      descriptor[WAIT] = wait;
    }
    return { registers, host: library(file, descriptor) };
  }
  let table: RawTable = whole;
  let { registers: inRegisters, host } = wanted(table);
  // Port services already keep their code resident for Rust threads. Reuse
  // that binding's checked symbols, never its lanes, callbacks or port.
  let resident: { library: OpenLibrary; entry: Entry } | undefined;
  function acquire() {
    if (resident) return connect(resident.library, resident.entry);
    let opened: ReturnType<typeof host.acquire>;
    try {
      try {
        opened = host.acquire();
      } catch (cause) {
        const built = tableOf(file, table, signature);
        if (!built) throw cause;
        table = built;
        ({ registers: inRegisters, host } = wanted(table));
        opened = host.acquire();
      }
    } catch (cause) {
      throw explained(UNLOADABLE, file, { cause });
    }
    return prepareLibrary(opened, prepare);
  }
  function prepare(opened: OpenLibrary) {
    const entries = partsOf(table).map(({ symbol, absent }) =>
      absent ? nowhere : functionOf<Entry>(opened.exports, symbol),
    );
    const entry = checkedEntry(table, entries, new Uint8Array(1));
    const service = connect(opened, entry);
    // Until the first port opens, preparation failure still unloads the library.
    if (table.port) resident = { library: opened, entry };
    return service;
  }
  function connect(opened: OpenLibrary, entry: Entry) {
    const near = onNode ? nearEntry(table, opened.exports) : undefined;
    return openService(
      table,
      () => nativeLane(entry, near),
      (hooks) =>
        nativePort(
          hooks,
          {
            file,
            signature,
            symbol: table.symbol,
            exports: opened.exports,
            entry,
            node: opened.node,
            listen,
          },
          afterwards,
        ),
      opened.release,
      host.authorize,
      () => registersOf(opened.exports, inRegisters),
    );
  }
  const access = nativeAccess(host, listen);
  // Ask at open, since the grant can change after the caller offers the builds. A file
  // grant still serves the other methods when the caller supplied no complete alternative.
  if (requireCallback && host.canCallback) {
    const { canCallback } = host;
    return hostBinding<T>("FFI", acquire, loaded, {
      ...access,
      check: (files) => (canCallback() ? access.check(files) : "direct callback permission denied"),
    });
  }
  return hostBinding<T>("FFI", acquire, loaded, access);
}

// A missing symbol, a wrong processor and an absent dependency look alike to some hosts. Name the act
// that mends each of them. The words of the system are the cause.
const UNLOADABLE =
  "Cannot load the library. Rebuild it from the current source for this system and processor. If that does not help, a library it needs is missing.";

/** What a library that registers itself calls the function that finds a module by its symbol. */
const OWN = "nativeBoundary";
type OwnEntry = (...args: [...Parameters<Entry>, lent?: PortHooks["invoke"]]) => number;

/** The library itself is the addon. Rust finds each module and calls the functions of the caller. */
export function ownAddonBinding<T extends object>(place: Place, whole: CallTable<T>): Binding<T> {
  if (!hasNativeLoader()) return unavailableBinding<T>("Node-API", "addon loader unavailable");
  const file = pathOf(place);
  const host = addon(file, undefined, true);
  function acquire() {
    let find: ((symbol: string, numbers?: number) => OwnEntry | undefined) | undefined;
    try {
      find = (host.acquire().exports as Record<string, typeof find>)[OWN];
    } catch (cause) {
      throw explained(UNLOADABLE, file, { cause });
    }
    if (typeof find !== "function")
      throw explained(
        "The library does not register itself as an addon. Rebuild it from the source that generated the tables.",
        file,
      );
    const module = find;
    const table = builtTable(whole, (symbol) => module(symbol) !== undefined) ?? whole;
    const entries = partsOf(table).map(({ symbol, absent }): OwnEntry => {
      if (absent) return nowhere;
      const entry = module(symbol);
      if (!entry) throw explained("The library was built from other source. Rebuild it.", file);
      return entry;
    });
    const entry = checkedEntry(table, entries, new Uint8Array(1));
    const own = entries[partsOf(table).findIndex(({ absent }) => !absent)]!;
    return openService(
      table as CallTable<T>,
      () => nativeLane(entry),
      (hooks) =>
        ownAddonPort(hooks, (call, number, lent) => own(call, nothing, number, nothing, 0, lent)),
      undefined,
      host.authorize,
      // Rust offers it for a few numbers. More of them cross through memory.
      () =>
        new Map(
          registerSymbols(table).flatMap(({ number, symbol, count }) => {
            const enter = module(symbol, count) as RegisterEntry | undefined;
            return enter ? [[number, enter] as const] : [];
          }),
        ),
    );
  }
  return hostBinding<T>("Node-API", acquire, loaded, nativeAccess(host, false));
}

/** The library is loaded as an addon, and its function `serve` forwards each call. */
export function addonCallsBinding<T extends object>(
  place: Place,
  serve: string,
  table: CallTable<T>,
  exportsInUse?: () => object,
): Binding<T> {
  if (!hasNativeLoader()) return unavailableBinding<T>("Node-API", "addon loader unavailable");
  const file = pathOf(place);
  const modules = partsOf(table);
  const host = addon(file, exportsInUse);
  const listen = needsListener(table);
  const { symbol } = table;
  function acquire() {
    const { exports } = host.acquire();
    const forward = (exports as Record<string, unknown>)[serve];
    if (typeof forward !== "function") throw explained("Missing " + serve + " in the addon.", file);
    const entries = modules.map((part): Entry => {
      const service = serviceNumber(part.symbol);
      return (call, request, length, reply, capacity) => {
        // Only a WebAssembly caller passes numbers.
        const to = reply as Uint8Array;
        // The addon infers the capacity from the view.
        return forward(
          service,
          call,
          request,
          length,
          to.length === capacity ? to : to.subarray(0, capacity),
        ) as number;
      };
    });
    const entry = checkedEntry(table, entries, new Uint8Array(1));
    return openService(
      table,
      () => nativeLane(entry),
      (hooks) =>
        addonPort(
          hooks,
          entry,
          listen ? { file, serve, symbol, service: serviceNumber(symbol) } : undefined,
          "Deno" in globalThis
            ? (...args) => (host.ownsExports() ? addonWait(...args) : undefined)
            : undefined,
        ),
      undefined,
      host.authorize,
    );
  }
  return hostBinding<T>("Node-API", acquire, loaded, nativeAccess(host, listen));
}

export function wasmCallsBinding<T extends object>(
  source: WasmSource | (() => WasmSource),
  whole: CallTable<T>,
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
  const now = {
    parameters: [],
    result: "f64",
    failure: 0,
    call: () => performance.now(),
  } as const;
  const modules = partsOf(whole);
  // Set while Rust runs, like `running`.
  let reachable: { readonly buffer: ArrayBuffer } | undefined;
  return moduleBinding(
    source,
    {
      ...Object.fromEntries(modules.map(({ symbol }) => [symbol, signature])),
      ...Object.fromEntries(
        registerSymbols(whole).map(({ symbol, count }) => [
          symbol,
          {
            parameters: Array.from({ length: count }, () => "f64" as const),
            result: "f64",
          },
        ]),
      ),
    },
    {
      native_boundary: { invoke, now },
      wasi_snapshot_preview1: systemCalls(() => {
        if (!reachable) throw new Error("The module asked for the system while it was made.");
        return reachable;
      }),
    },
    (_, instance, exports, guard) => {
      const { memory } = instance;
      if (!memory) throw explained("The module does not export its memory.");
      const table = builtTable(whole, (symbol) => symbol in exports) ?? whole;
      const entries = partsOf(table).map(({ symbol, absent }) =>
        absent ? nowhere : functionOf<Entry>(exports, symbol),
      );
      let own: PortHooks["invoke"] | undefined;
      function entered<A>(work: () => A): A {
        const outer = { running, reachable };
        running = own;
        reachable = memory;
        try {
          return guard(work);
        } finally {
          ({ running, reachable } = outer);
        }
      }
      const { _initialize: initialize } = exports;
      // Rust for `wasm32-wasip1` leaves its constructors to whoever makes the instance.
      if (typeof initialize === "function") entered(() => initialize());
      const raw = entered(() => checkedEntry(table, entries, 0));
      const entry: Entry = (call, from, length, to, capacity) =>
        entered(() => raw(call, from, length, to, capacity));
      const service = openService(
        table as CallTable<T>,
        wasmLanes(entry, memory),
        (hooks) => {
          own = hooks.invoke;
          return wasmPort(hooks);
        },
        undefined,
        undefined,
        // A trap ends the whole instance, as in every lane.
        (owner) => {
          const guarded = [...registersOf(exports, registerSymbols(table))].map(
            ([number, enter]) => {
              const trapped: RegisterEntry = (...values) => {
                requireModule(owner);
                try {
                  return entered(() => enter(...values));
                } catch (trap) {
                  owner.phase = "stopped";
                  owner.interrupt(trap);
                  throw trap;
                }
              };
              return [number, trapped] as const;
            },
          );
          return new Map(guarded);
        },
      );
      instance.release = service.release;
      return service.exports;
    },
    {
      memory: true,
      later: true,
      unneeded(names) {
        const built = builtTable(whole, (symbol) => names.has(symbol));
        if (!built) return [];
        const kept = new Set(registerSymbols(built).map(({ symbol }) => symbol));
        const absent = built.parts.flatMap((part) => (part.absent ? [part.symbol] : []));
        const registers = registerSymbols(whole).map(({ symbol }) => symbol);
        return [...absent, ...registers.filter((symbol) => !kept.has(symbol))];
      },
    },
  ) as Binding<T>;
}
