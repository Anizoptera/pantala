import type { DynamicLibrary } from "node:ffi";
import { rollBack } from "./release";
import { LIBC, firstUse } from "./first-use";

// Browsers load this file too and have none of these modules. Importing node:ffi at the top would
// also break an addon-only build where FFI is disabled.
const nodeModule = () => process.getBuiltinModule("node:module");
const nodeFiles = () => process.getBuiltinModule("node:fs");

// Loading node:fs on Deno can spend a frame before the first stat even
// starts. Both readers follow links and expose missing paths as ENOENT.
type DenoFile = { isFile: boolean; atime: Date | null; ctime: Date | null };
type DenoFiles = {
  stat(path: string): Promise<DenoFile>;
  statSync(path: string): DenoFile;
  permissions: {
    querySync(spec: { name: "ffi" | "read"; path?: string }): { state: string };
  };
};
const denoFiles = () => (globalThis as { Deno?: DenoFiles }).Deno;

function inspectionFailure(error: unknown) {
  if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") return "file unavailable";
  throw error;
}

export const hasNativeLoader = () => typeof globalThis.process?.getBuiltinModule === "function";

// Some hosts expose Node's permission API but implement no checks.
// Only that explicit refusal lets selection continue. Unexpected errors
// must still reach the caller as a failed check.
function permitted(scope: "worker" | "addon" | "ffi" | "fs.read", file?: string) {
  try {
    return process.permission?.has(scope, file) ?? true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ERR_METHOD_NOT_IMPLEMENTED")
      return false;
    throw error;
  }
}

// Node checks worker creation separately from loading. Test before entry
// while another build is safe, and again for a worker started on demand.
export function workerAllowed() {
  return typeof Bun !== "undefined" || "Deno" in globalThis || permitted("worker");
}

export function nativeAccess(
  host: { check(files?: string[]): string | undefined; authorize?: () => boolean },
  needsWorker: boolean,
) {
  const check = (files?: string[]) =>
    !needsWorker || workerAllowed() ? host.check(files) : "worker permission denied";
  return { ...host, later: true, check };
}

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

function fileAccess(file: string, system = false) {
  const { isAbsolute } = process.getBuiltinModule("node:path");
  if (typeof file !== "string" || !file || (!system && !isAbsolute(file)) || file.includes("\0")) {
    throw new TypeError("Pass an absolute native library filename.");
  }
  const deno = denoFiles();
  function canInspect() {
    return deno
      ? deno.permissions.querySync({ name: "read", path: file }).state === "granted"
      : permitted("fs.read", file);
  }
  return {
    canInspect,
    ...(deno && {
      authorize: () => deno.permissions.querySync({ name: "ffi", path: file }).state === "granted",
      canCallback: () => deno.permissions.querySync({ name: "ffi" }).state === "granted",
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
      try {
        const found = deno
          ? deno.statSync(file).isFile
          : nodeFiles().statSync(file, { throwIfNoEntry: false })?.isFile();
        return found ? undefined : "file unavailable";
      } catch (error) {
        return inspectionFailure(error);
      }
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
    const found = await (denoFiles() ?? nodeFiles().promises).stat(file);
    if (!(typeof found.isFile === "function" ? found.isFile() : found.isFile))
      return "file unavailable";
    await firstUse(file, found);
    return;
  } catch (error) {
    return inspectionFailure(error);
  }
}

// The system loader looks a file up without loading it. Deno grants that to a caller who may load
// everything. Others can only compare the exports, which a wrapper hides.
function isLoaded(file: string) {
  if (process.platform === "win32") return false;
  const apple = process.platform === "darwin";
  const loader = library(
    apple ? LIBC : "libc.so.6",
    { dlopen: { parameters: ["buffer", "i32"], result: "pointer" } },
    true,
  );
  if (!loader.authorize?.()) return false;
  const { exports, release } = loader.acquire();
  const { dlopen } = exports as { dlopen(path: Uint8Array, flags: number): object | null };
  // RTLD_LAZY | RTLD_NOLOAD. An answer also keeps the library loaded, as its threads need anyway.
  const found = dlopen(new TextEncoder().encode(file + "\0"), 1 | (apple ? 0x10 : 4));
  release();
  return found !== null;
}

function addonsAllowed() {
  // Node's permission scope is singular even though the CLI flag is plural.
  return !process.execArgv.includes("--no-addons") && permitted("addon");
}

export function addon(file: string, exportsInUse?: () => unknown) {
  if (!file.endsWith(".node")) throw new TypeError("Pass the exact .node addon filename.");
  const access = fileAccess(file);
  let loaded: { exports: unknown } | undefined;
  return {
    ...access,
    authorize: access.authorize ?? addonsAllowed,
    // A caller can supply exports from another file, and loading this one then runs its code. Once it
    // is loaded, only the port fingerprint can confirm that the exports lead to it.
    fileIsLoaded: () =>
      !exportsInUse ||
      nodeModule().createRequire(file).cache[file]?.exports === loaded?.exports ||
      isLoaded(file),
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
  return permitted("ffi");
}

export function nodeFfi() {
  return process.getBuiltinModule?.("node:ffi");
}

// Bun exposes FFI directly. Building a module resolver for every port and
// library adds synchronous work before the caller can receive its first answer.
export function bunFfi() {
  return (process.getBuiltinModule("bun:ffi") ??
    nodeModule().createRequire(import.meta.url)("bun:ffi")) as typeof import("bun:ffi");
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
export function prepareLibrary<Library extends { release?(): void }, Service extends OpenLibrary>(
  opened: Library,
  prepare: (library: Library) => Service,
): Service {
  try {
    return prepare(opened);
  } catch (failure) {
    return rollBack(failure, () => opened.release?.());
  }
}

export function library(file: string, symbols: NativeSymbols, system = false) {
  const access = fileAccess(file, system);
  const bun = typeof Bun !== "undefined";
  const deno = "Deno" in globalThis;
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
        : bun
          ? (bunFfi() as unknown as FfiHost)
          : nodeFfi();
      if (!host) throw new Error("Node FFI became unavailable before loading.");
      const opened = host.dlopen(file, symbols);
      return "lib" in opened
        ? { exports: opened.functions, release: () => opened.lib.close(), node: opened.lib }
        : { exports: opened.symbols, release: () => opened.close() };
    },
  };
}
