import type { Binding, CallTable, WasmSource } from "./binding";
import { hostBinding, unavailableBinding } from "./acquire";
import { openService } from "./calls";
import { functionOf, nativeLane, requireModule, wasmLanes } from "./calls-lanes";
import type { ByAddress } from "./calls-lanes";
import { addonPort, nativePort, wasmPort } from "./calls-port";
import { addonWait, denoSignature } from "./calls-deno";
import { registerSymbols } from "./calls-registers";
import type { RegisterEntry } from "./calls-registers";
import type { PortHooks } from "./calls-port";
import type { RawTable } from "./calls-tables";
import { checkedEntry, partsOf, routed, serviceNumber } from "./calls-tables";
import { WAIT } from "./calls-wire";
import type { Entry } from "./calls-wire";
import { explained } from "./explained";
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
      partsOf(table).map(({ symbol }) => functionOf<Entry>(exports, symbol + BY_ADDRESS)),
    ),
    addressOf: (view) => (ffiAllowed() ? Number(ffi.getRawPointer(view)) : undefined),
  };
}

export function nativeCallsBinding<T extends object>(
  file: string,
  table: CallTable<T>,
  requireCallback = false,
): Binding<T> {
  if (!hasNativeLoader()) return unavailableBinding<T>("FFI", "FFI unavailable");
  const signature =
    typeof Bun !== "undefined"
      ? { args: ["u32", "ptr", "u32", "ptr", "u32"], returns: "f64" }
      : "Deno" in globalThis
        ? denoSignature
        : { arguments: ["uint32", "buffer", "uint32", "buffer", "uint32"], return: "float64" };
  const names = partsOf(table).map(({ symbol }) => symbol);
  const listen = needsListener(table);
  const descriptor: Record<string, NativeSymbols[string]> = Object.fromEntries(
    names.map((name) => [name, signature]),
  );
  const inRegisters = registerSymbols(table);
  for (const { symbol, count } of inRegisters) descriptor[symbol] = registerSignature(count);
  const onNode = "arguments" in signature;
  if (onNode) for (const name of names) descriptor[name + BY_ADDRESS] = fiveFloats;
  // Deno can wait on another thread without a callback, and so without a wider grant.
  if (listen && "parameters" in signature) {
    const wait = { ...signature, name: table.symbol, nonblocking: true };
    descriptor[WAIT] = wait;
  }
  const host = library(file, descriptor);
  // Port services already keep their code resident for Rust threads. Reuse
  // that binding's checked symbols, never its lanes, callbacks or port.
  let resident: { library: OpenLibrary; entry: Entry } | undefined;
  function acquire() {
    if (resident) return connect(resident.library, resident.entry);
    let opened: ReturnType<typeof host.acquire>;
    try {
      opened = host.acquire();
    } catch (cause) {
      throw explained(
        "Cannot load the library. If it exists, it was built from other source. Rebuild it.",
        file,
        { cause },
      );
    }
    return prepareLibrary(opened, prepare);
  }
  function prepare(opened: OpenLibrary) {
    const entries = names.map((name) => functionOf<Entry>(opened.exports, name));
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

/** The library is loaded as an addon, and its function `serve` forwards each call. */
export function addonCallsBinding<T extends object>(
  file: string,
  serve: string,
  table: CallTable<T>,
  exportsInUse?: () => object,
): Binding<T> {
  if (!hasNativeLoader()) return unavailableBinding<T>("Node-API", "addon loader unavailable");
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
  const now = {
    parameters: [],
    result: "f64",
    failure: 0,
    call: () => performance.now(),
  } as const;
  const modules = partsOf(table);
  const inRegisters = registerSymbols(table);
  // Set while Rust runs, like `running`.
  let reachable: { readonly buffer: ArrayBuffer } | undefined;
  return moduleBinding(
    source,
    {
      ...Object.fromEntries(modules.map(({ symbol }) => [symbol, signature])),
      ...Object.fromEntries(
        inRegisters.map(({ symbol, count }) => [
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
      const entries = modules.map(({ symbol }) => functionOf<Entry>(exports, symbol));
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
        table,
        wasmLanes(entry, memory),
        (hooks) => {
          own = hooks.invoke;
          return wasmPort(hooks);
        },
        undefined,
        undefined,
        // A trap ends the whole instance, as in every lane.
        (owner) => {
          const guarded = [...registersOf(exports, inRegisters)].map(([number, enter]) => {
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
          });
          return new Map(guarded);
        },
      );
      instance.release = service.release;
      return service.exports;
    },
    { memory: true, later: true },
  ) as Binding<T>;
}
