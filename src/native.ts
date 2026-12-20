import { createRequire } from "node:module";
import { isAbsolute } from "node:path";
import { statSync } from "node:fs";
import { stat } from "node:fs/promises";
import type { NativeSymbols } from "./binding";

// Resolve through the host only after admission. In particular, importing
// node:ffi at module scope breaks even an addon-only build with FFI disabled.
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
        lib: { close(): void };
      };
}

export function fileAccess(file: string) {
  if (typeof file !== "string" || !isAbsolute(file) || file.includes("\0")) {
    throw new TypeError("Pass an absolute native library filename.");
  }
  const deno = (
    globalThis as {
      Deno?: {
        permissions: { querySync(spec: { name: "ffi"; path: string }): { state: string } };
      };
    }
  ).Deno;
  return {
    ...(deno && {
      authorize: () => deno.permissions.querySync({ name: "ffi", path: file }).state === "granted",
    }),
    // A missing file before entry is distinguishable from a failed symbol
    // lookup. Both can produce the same exception after dlopen.
    check: () =>
      statSync(file, { throwIfNoEntry: false })?.isFile() ? undefined : "file unavailable",
    async checkAsync() {
      try {
        return (await stat(file)).isFile() ? undefined : "file unavailable";
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return "file unavailable";
        throw error;
      }
    },
  };
}

function addonsAllowed() {
  return !process.execArgv.includes("--no-addons") && (process.permission?.has("addons") ?? true);
}

export function addon(file: string) {
  if (!file.endsWith(".node")) throw new TypeError("Pass the exact .node addon filename.");
  const access = fileAccess(file);
  return {
    ...access,
    authorize: access.authorize ?? addonsAllowed,
    acquire: () => ({ exports: createRequire(file)(file) as unknown }),
  };
}

export function ffiAllowed() {
  return process.permission?.has("ffi") ?? true;
}

export function nodeFfi() {
  return process.getBuiltinModule?.("node:ffi");
}

export function library(file: string, symbols: NativeSymbols) {
  const access = fileAccess(file);
  const bun = typeof Bun !== "undefined";
  const deno = "Deno" in globalThis;
  const descriptor: NativeSymbols = structuredClone(symbols);
  for (const signature of Object.values(descriptor)) {
    if (!(bun ? "returns" in signature : deno ? "result" in signature : "return" in signature)) {
      throw new TypeError("Use the target host's FFI declaration, including its return type.");
    }
  }
  return {
    ...access,
    ...(!deno &&
      !bun && {
        authorize: ffiAllowed,
        check: () => (nodeFfi() ? access.check() : "FFI unavailable"),
        checkAsync: async () => (nodeFfi() ? access.checkAsync() : "FFI unavailable"),
      }),
    acquire() {
      const host: FfiHost = deno
        ? Reflect.get(globalThis, "Deno")
        : createRequire(file)(bun ? "bun:ffi" : "node:ffi");
      const opened = host.dlopen(file, descriptor);
      if ("lib" in opened) return { exports: opened.functions, release: () => opened.lib.close() };
      return { exports: opened.symbols, release: () => opened.close() };
    },
  };
}
