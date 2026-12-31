import type { LibraryFile, Platform } from "./binding";

export type Place = Extract<LibraryFile, string | { readonly href: string }>;

const isPlace = (file: LibraryFile): file is Place => typeof file === "string" || "href" in file;

/** A path as it is, or that of a `file:` URL. `import.meta.resolve` gives such a URL as a string. */
export function pathOf(file: Place): string {
  const url = typeof file === "string" ? file : file.href;
  if (typeof file === "string" && !/^file:/i.test(file)) return file;
  // A browser never gets as far as loading it.
  return process.getBuiltinModule?.("node:url").fileURLToPath(url) ?? url;
}

/**
 * Linux has two C libraries, and a program can load only what was built for its own. Trying both does
 * not tell: some systems load the wrong one, and elsewhere its failure ends the search. What this
 * program has in its memory does. The report of Node.js tells too, but it waits for every worker, and
 * for ever for one that waits in native code.
 */
function usesMusl(): boolean {
  const deno = Reflect.get(globalThis, "Deno") as { build: { env?: string } } | undefined;
  if (deno) return deno.build.env === "musl";
  const { readFileSync } = process.getBuiltinModule("node:fs");
  return readFileSync("/proc/self/maps", "latin1").includes("/ld-musl-");
}

/** What this program runs on, in the words of `Platform`. */
function platformHere(): string {
  const { platform, arch } = process;
  return `${platform}-${arch}${platform === "linux" ? (usesMusl() ? "-musl" : "-gnu") : ""}`;
}

/** The file for this program, or why there is none. */
export function fileHere(files: LibraryFile): { file: string } | { missing: string } {
  if (isPlace(files)) return { file: pathOf(files) };
  // Browsers have no files and never look here.
  if (typeof globalThis.process?.getBuiltinModule !== "function")
    return { missing: "FFI unavailable" };
  let platform: string;
  try {
    platform = platformHere();
  } catch {
    // Only a program that restricts itself gets here, and it decides what it may read.
    return { missing: "cannot tell glibc from musl without reading /proc/self/maps" };
  }
  const file = files[platform as Platform];
  return file ? { file: pathOf(file) } : { missing: `no file for ${platform}` };
}
