import type { DynamicLibrary } from "node:ffi";
import { createRequire } from "node:module";
import { addon, ffiAllowed, fileAccess, nodeFfi } from "./native";
import { releaseOnce } from "./release";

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
  start: () => { exports: unknown; release?: () => void },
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
    const library = dlopen(file, { [address]: { args: [], returns: "u64" } });
    let open: (address: number) => unknown;
    let pointer: number;
    try {
      const values = bridge.acquire().exports;
      if (
        !values ||
        typeof values !== "object" ||
        !("open" in values) ||
        typeof values.open !== "function"
      )
        throw new TypeError("Expected a value shim with open(address).");
      open = values.open as typeof open;
      const read = library.symbols[address];
      if (!read) throw new Error("Missing address function.");
      pointer = Number(read());
      if (!Number.isSafeInteger(pointer) || pointer <= 0)
        throw new RangeError("Invalid host value address.");
    } catch (error) {
      rollback(error, library);
    }
    // Even a throwing constructor can publish callbacks.
    return registerOnce(key, key, library, open, () => open(pointer));
  }
}

function rollback(error: unknown, ...owners: { close(): void }[]): never {
  const causes = [error];
  for (const owner of owners) {
    try {
      releaseOnce(() => owner.close());
    } catch (cause) {
      causes.push(cause);
    }
  }
  if (causes.length > 1)
    throw new AggregateError(causes, "Bridge setup and rollback failed.", { cause: error });
  throw error;
}

function linkedBinding() {
  const link: unknown = Reflect.get(process, "_linkedBinding");
  return typeof link === "function" ? link : undefined;
}

export function nodeValues(
  file: string,
  { bridge, abi, register, name }: { bridge: string; abi: string; register: string; name: string },
  mismatch: symbol,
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
    const ffi = nodeFfi();
    const link = linkedBinding();
    if (!ffi || !link) throw new Error("Linked values unavailable.");
    const library = new ffi.DynamicLibrary(file);
    let shim: DynamicLibrary | undefined;
    try {
      shim = new ffi.DynamicLibrary(bridge);
      const version = shim.getFunction(abi, { arguments: [], return: "u32" })();
      if (version !== Number(process.versions.modules))
        return { exports: mismatch, release: () => rollbackMismatch(shim, library) };
      const publish = shim.getFunction(register, { arguments: ["u64"], return: "bool" });
      if (!publish(library.getSymbol("napi_register_module_v1")))
        throw new Error("No active native environment.");
    } catch (error) {
      if (shim) rollback(error, shim, library);
      rollback(error, library);
    }
    return registerOnce(key, identity, library, shim, () => link.call(process, name));
  }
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
    rollback(cause, library);
  }
  return library.close();
}
