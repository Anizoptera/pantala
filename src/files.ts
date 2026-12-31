import type { LibraryFile, Platform } from "./binding";

export type Place = Extract<LibraryFile, string | { readonly href: string }>;

const isPlace = (file: LibraryFile): file is Place => typeof file === "string" || "href" in file;

/** A path as it is, or that of a `file:` URL. */
export function pathOf(file: Place): string {
  if (typeof file === "string") return file;
  const url = process.getBuiltinModule?.("node:url");
  // A browser never gets as far as loading it.
  return url ? url.fileURLToPath(file.href) : file.href;
}

/**
 * Linux has two C libraries, and a program can load only what was built for its own. Trying both does
 * not tell: some systems load the wrong one, and elsewhere its failure ends the search.
 */
function usesMusl(): boolean {
  const deno = Reflect.get(globalThis, "Deno") as { build: { env?: string } } | undefined;
  if (deno) return deno.build.env === "musl";
  const report = process.report as NodeJS.ProcessReport & { excludeNetwork?: boolean };
  // The report would look up the name of every open connection.
  const before = report.excludeNetwork ?? false;
  report.excludeNetwork = true;
  try {
    const { header } = report.getReport() as { header: { glibcVersionRuntime?: string } };
    return !header.glibcVersionRuntime;
  } finally {
    report.excludeNetwork = before;
  }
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
  const platform = platformHere();
  const file = files[platform as Platform];
  return file ? { file: pathOf(file) } : { missing: `no file for ${platform}` };
}
