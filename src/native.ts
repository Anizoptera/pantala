import type { DynamicLibrary } from "node:ffi";
import { rollBack } from "./release";

// Browsers load this file too and have none of these modules. Importing node:ffi at the top would
// also break an addon-only build where FFI is disabled.
const nodeModule = () => process.getBuiltinModule("node:module");
const nodeFiles = () => process.getBuiltinModule("node:fs");

interface FfiHost {
  dlopen(
    file: string,
    symbols: NativeSymbols,
  ):
    | {
        symbols: unknown;
        close(): void;
      }
    | {
        functions: unknown;
        lib: DynamicLibrary;
      };
}

export function fileAccess(file: string, system = false) {
  const { isAbsolute } = process.getBuiltinModule("node:path");
  if (typeof file !== "string" || !file || (!system && !isAbsolute(file)) || file.includes("\0")) {
    throw new TypeError("Pass an absolute native library filename.");
  }
  const deno = (
    globalThis as {
      Deno?: {
        permissions: { querySync(spec: { name: "ffi" | "read"; path: string }): { state: string } };
      };
    }
  ).Deno;
  function canInspect() {
    return deno
      ? deno.permissions.querySync({ name: "read", path: file }).state === "granted"
      : (process.permission?.has("fs.read", file) ?? true);
  }
  return {
    canInspect,
    ...(deno && {
      authorize: () => deno.permissions.querySync({ name: "ffi", path: file }).state === "granted",
    }),
    // A missing file before entry is distinguishable from a failed symbol
    // lookup. Both can produce the same exception after dlopen.
    check(deferred?: string[]) {
      // Only the loader knows where the system keeps its libraries. Some are in no file at all.
      if (system || !canInspect()) return;
      if (deferred) {
        deferred.push(file);
        return;
      }
      return nodeFiles().statSync(file, { throwIfNoEntry: false })?.isFile()
        ? undefined
        : "file unavailable";
    },
  };
}

// Fresh opens collect only permitted paths and check independent files in
// parallel. This leaves async file I/O out of a fixed reader bundle.
export function checkFiles(check: (files: string[]) => string | undefined) {
  const files: string[] = [];
  const blocked = check(files);
  if (blocked !== undefined || !files.length) return blocked;
  const first = files[0];
  if (first !== undefined && files.length === 1) return inspectFile(first);
  return Promise.all(files.map(inspectFile)).then((results) => results.find(Boolean));
}

async function inspectFile(file: string) {
  try {
    return (await nodeFiles().promises.stat(file)).isFile() ? undefined : "file unavailable";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "file unavailable";
    throw error;
  }
}

function addonsAllowed() {
  // Node's permission scope is singular even though the CLI flag is plural.
  return !process.execArgv.includes("--no-addons") && (process.permission?.has("addon") ?? true);
}

export function addon(file: string, exportsInUse?: () => unknown) {
  if (!file.endsWith(".node")) throw new TypeError("Pass the exact .node addon filename.");
  const access = fileAccess(file);
  let loaded: { exports: unknown } | undefined;
  return {
    ...access,
    authorize: access.authorize ?? addonsAllowed,
    acquire() {
      if (loaded) return loaded;
      if (exportsInUse) return (loaded = { exports: exportsInUse() });
      // Module resolution reads the filesystem. With only a native grant,
      // use the host's exact-file loader and retain its module for this owner.
      if (access.canInspect())
        return (loaded = { exports: nodeModule().createRequire(file)(file) as unknown });
      const addonModule = { exports: {} };
      process.dlopen(addonModule, file);
      return (loaded = addonModule);
    },
  };
}

export function ffiAllowed() {
  return process.permission?.has("ffi") ?? true;
}

export function nodeFfi() {
  return process.getBuiltinModule?.("node:ffi");
}

/** What one host wants to hear about a function before it opens the library. */
export type NativeSymbols = Readonly<
  Record<
    string,
    | { readonly args: readonly string[]; readonly returns: string }
    | { readonly arguments: readonly string[]; readonly return: string }
    | { readonly parameters: readonly string[]; readonly result: string }
  >
>;
export type OpenLibrary = { readonly exports: unknown; release(): void; node?: DynamicLibrary };

// Until the adapter returns a releasable service, the selector owns nothing.
// Only synchronous preparation can safely relinquish the library on throw.
export function prepareLibrary<Service extends { exports: unknown; release(): void }>(
  opened: OpenLibrary,
  prepare: (library: OpenLibrary) => Service,
): Service {
  try {
    return prepare(opened);
  } catch (failure) {
    return rollBack(failure, opened.release);
  }
}

export function library(file: string, symbols: NativeSymbols, system = false) {
  const access = fileAccess(file, system);
  const bun = typeof Bun !== "undefined";
  const deno = "Deno" in globalThis;
  const descriptor: NativeSymbols = structuredClone(symbols);
  for (const signature of Object.values(descriptor)) {
    if (
      !(bun
        ? "returns" in signature
        : deno
          ? "result" in signature || "type" in signature
          : "return" in signature)
    ) {
      throw new TypeError("Use the target host's FFI declaration, including its return type.");
    }
  }
  return {
    ...access,
    ...(!deno &&
      !bun && {
        authorize: ffiAllowed,
        check: (files?: string[]) => (nodeFfi() ? access.check(files) : "FFI unavailable"),
      }),
    acquire(): OpenLibrary {
      const host: FfiHost = deno
        ? Reflect.get(globalThis, "Deno")
        : nodeModule().createRequire(import.meta.url)(bun ? "bun:ffi" : "node:ffi");
      const opened = host.dlopen(file, descriptor);
      // Hand over close before reading host-owned symbols. Even a failed
      // getter must leave the adapter or selector able to release the load.
      if ("lib" in opened)
        return {
          get exports() {
            return opened.functions;
          },
          release: () => opened.lib.close(),
          node: opened.lib,
        };
      return {
        get exports() {
          return opened.symbols;
        },
        release: () => opened.close(),
      };
    },
  };
}
