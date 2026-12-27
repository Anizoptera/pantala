import type { Binding, CallTable, WasmSource } from "./binding";
import { hostBinding } from "./acquire";
import { openService } from "./calls";
import { entryOf, nativeLane, wasmLanes } from "./calls-lanes";
import { addonPort, nativePort, wasmPort } from "./calls-port";
import type { PortHooks } from "./calls-port";
import { checkedEntry, partsOf } from "./calls-tables";
import { WAIT } from "./calls-wire";
import type { Entry } from "./calls-wire";
import { explained } from "./explained";
import { addon, library, prepareLibrary } from "./native";
import type { NativeSymbols, OpenLibrary } from "./native";
import { moduleBinding } from "./wasm";

// Close after the running callback returned. A host may still be inside the one being closed.
const afterwards = (work: () => void) => void setImmediate(work);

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
  requireCallback = false,
): Binding<T> {
  const signature =
    typeof Bun !== "undefined"
      ? { args: ["u32", "ptr", "u32", "ptr", "u32"], returns: "f64" }
      : "Deno" in globalThis
        ? { parameters: ["u32", "buffer", "u32", "buffer", "u32"], result: "f64" }
        : { arguments: ["uint32", "buffer", "uint32", "buffer", "uint32"], return: "float64" };
  const names = partsOf(table).map(({ symbol }) => symbol);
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
      throw explained(
        "Cannot load the library. If it exists, it was built from other source. Rebuild it.",
        file,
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
      host.authorize,
    );
  }
  const access = serviceAccess(host, table.port);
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
  const modules = partsOf(table);
  const host = addon(file, exportsInUse);
  const { symbol } = table;
  function acquire() {
    const { exports } = host.acquire();
    const forward = (exports as Record<string, unknown>)[serve];
    if (typeof forward !== "function") throw explained("Missing " + serve + " in the addon.", file);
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
      undefined,
      host.authorize,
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
  const modules = partsOf(table);
  return moduleBinding(
    source,
    Object.fromEntries(modules.map(({ symbol }) => [symbol, signature])),
    { native_boundary: { invoke } },
    (exports, instance) => {
      const { memory } = instance;
      if (!memory) throw explained("The module does not export its memory.");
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
