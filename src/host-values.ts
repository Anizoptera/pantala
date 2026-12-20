import type { DynamicLibrary } from "node:ffi";
import { createRequire } from "node:module";
import { addon, ffiAllowed, fileAccess, nodeFfi } from "./native";
import { releaseOnce } from "./release";
import { rollbackBinding } from "./open";

// Native finalizers can run after the last JS method disappears. A linked
// name belongs to one producer for the lifetime of this JS environment.
type Registration = {
  identity: string;
  library: object;
  bridge: object;
  exports?: unknown;
  failure?: unknown;
};
const registrations = new Map<string, Registration | "opening">();

function registerOnce(
  key: string,
  identity: string,
  library: object,
  bridge: object,
  bind: () => unknown,
) {
  const entry: Registration = { identity, library, bridge };
  registrations.set(key, entry);
  try {
    entry.exports = bind();
    return { exports: entry.exports };
  } catch (cause) {
    entry.failure = cause;
    throw cause;
  }
}

function pair(
  file: string,
  bridge: string,
  key: string,
  identity: string,
  start: () => { exports: unknown; version?: unknown; release?: () => void },
) {
  const producer = fileAccess(file);
  const shim = fileAccess(bridge);
  return {
    check: (files?: string[]) =>
      registrations.has(key) ? undefined : (producer.check(files) ?? shim.check(files)),
    acquire() {
      const entry = registrations.get(key);
      if (!entry) {
        // Loading either library can reenter through a different reader.
        // Only publication pins code, even when the subsequent bind fails.
        registrations.set(key, "opening");
        try {
          return start();
        } finally {
          if (registrations.get(key) === "opening") registrations.delete(key);
        }
      }
      if (entry === "opening") return null;
      if (entry.identity !== identity)
        throw new Error("Linked name already registered to another producer.");
      if ("failure" in entry) throw entry.failure;
      if (!("exports" in entry)) return null;
      return { exports: entry.exports };
    },
  };
}

export function bunValues(file: string, { shim, address }: { shim: string; address: string }) {
  const bridge = addon(shim);
  const key = JSON.stringify([file, shim, address]);
  const host = pair(file, shim, key, key, start);
  return {
    ...host,
    authorize: () => typeof Bun !== "undefined" && bridge.authorize(),
  };
  function start() {
    const { dlopen }: typeof import("bun:ffi") = createRequire(file)("bun:ffi");
    const table = bunTable(dlopen, file, () => bridge.acquire().exports, { value: address });
    // Even a throwing constructor can publish callbacks.
    return registerOnce(key, key, table.library, table, () => table.create("value"));
  }
}

export function bunTable<K extends string>(
  dlopen: typeof import("bun:ffi").dlopen,
  file: string,
  loadShim: () => unknown,
  addresses: Readonly<Record<K, string>>,
) {
  const slots = Object.entries<string>(addresses);
  const signature = { args: [], returns: "u64" } as const;
  const library = dlopen(file, Object.fromEntries(slots.map(([, symbol]) => [symbol, signature])));
  try {
    const values = loadShim();
    if (
      !values ||
      typeof values !== "object" ||
      !("open" in values) ||
      typeof values.open !== "function"
    )
      throw new TypeError("Expected a value shim with open(address).");
    const open = values.open;
    const pointers = new Map<string, number>();
    for (const [key, symbol] of slots) {
      const pointer = Number(library.symbols[symbol]?.());
      if (!Number.isSafeInteger(pointer) || pointer <= 0)
        throw new RangeError(`Invalid host value address for ${symbol}.`);
      pointers.set(key, pointer);
    }
    return {
      library,
      shim: values,
      create(key: K): unknown {
        const pointer = pointers.get(key);
        if (!pointer) throw new TypeError("Use a service declared by this host.");
        return open(pointer);
      },
    };
  } catch (error) {
    return rollbackBinding(error, () => library.close());
  }
}

function linkedBinding() {
  const link: unknown = Reflect.get(process, "_linkedBinding");
  return typeof link === "function" ? link : undefined;
}

export function nodeValues(
  file: string,
  { bridge, abi, register, name }: { bridge: string; abi: string; register: string; name: string },
  mismatch: symbol,
  open?: (path: string) => { ffi: typeof import("node:ffi"); library: DynamicLibrary },
) {
  const key = "linked:" + name;
  const identity = JSON.stringify([file, bridge, abi, register]);
  const host = pair(file, bridge, key, identity, start);
  return {
    ...host,
    authorize: ffiAllowed,
    check: (files?: string[]) => unavailable() ?? host.check(files),
  };
  function start() {
    const link = linkedBinding();
    if (!link) throw new Error("Linked values unavailable.");
    const { ffi, library } = (open ?? openNodeLibrary)(file);
    let shim: DynamicLibrary | undefined;
    try {
      shim = new ffi.DynamicLibrary(bridge);
      const version = shim.getFunction(abi, { arguments: [], return: "u32" })();
      if (version !== Number(process.versions.modules))
        return { exports: mismatch, version, release: () => rollbackMismatch(shim, library) };
      const publish = shim.getFunction(register, { arguments: ["u64"], return: "bool" });
      if (!publish(library.getSymbol("napi_register_module_v1")))
        throw new Error("No active native environment.");
    } catch (error) {
      return rollbackBinding(
        error,
        () => shim?.close(),
        () => library.close(),
      );
    }
    return registerOnce(key, identity, library, shim, () => link.call(process, name));
  }
}

function openNodeLibrary(file: string) {
  const ffi = nodeFfi();
  if (!ffi) throw new Error("Linked values unavailable.");
  return { ffi, library: new ffi.DynamicLibrary(file) };
}

function unavailable() {
  return typeof Bun === "undefined" && !("Deno" in globalThis) && linkedBinding() && nodeFfi()
    ? undefined
    : "linked values unavailable";
}

function rollbackMismatch(shim: DynamicLibrary | undefined, library: DynamicLibrary) {
  // This route can fall back only after both closes finish. The acquisition
  // owner observes the last return, so check the first here.
  try {
    releaseOnce(() => shim?.close());
  } catch (cause) {
    return rollbackBinding(cause, () => library.close());
  }
  return library.close();
}
