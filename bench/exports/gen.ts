// Lists every symbol a Bun executable exports to native code, classified by what Bun's source does with it, as the
// Markdown body of native-api-symbols.md. The export list comes from the binary (what a module can link against); the
// class comes from the matching Bun source tag (whether calling it works). Regenerate on every Bun upgrade.
// Usage: bun gen.ts <bun executable> <bun source checkout at the matching bun-v<version> tag>   > ../../native-api-symbols.md
// Needs on macOS: dyld_info, c++filt. `nm -gU` is wrong here: it reads the stripped symbol table and prints 1 symbol.
import { $ } from "bun";
const [bin, src] = Bun.argv.slice(2) as [string, string];
const version = (await $`${bin} --version`.text()).trim();
const tag = (await $`git -C ${src} describe --tags --exact-match`.nothrow().text()).trim() || "UNTAGGED";
if (tag !== `bun-v${version}`) { console.error(`source tag ${tag} does not match binary ${version}`); process.exit(1); }
const exp = (await $`dyld_info -exports ${bin}`.text()).split("\n").slice(2).map(l => l.trim().split(/\s+/)[1]).filter(Boolean).map(s => s!.replace(/^_/, ""));
const read = (p: string) => Bun.file(`${src}/${p}`).text();
const defs = (t: string, re: RegExp) => new Set([...t.matchAll(re)].map(m => m[1]!));
const demangle = async (names: string[]) => (await $`c++filt -_ < ${Buffer.from(names.map(s => "_" + s).join("\n"))}`.text()).split("\n").filter(Boolean);

// napi: defined in C++ (napi*.cpp, Napi*.cpp) or Rust (napi_body.rs)
const cppFiles = (await $`git -C ${src} ls-files src/jsc/bindings`.text()).split("\n").filter(f => /\/(napi|Napi)\w*\.cpp$/.test(f));
const napiC = defs((await Promise.all(cppFiles.map(read))).join("\n"), /\b((?:napi|node_api)_\w+)\s*\(\s*(?:napi_env|node_api_basic_env|napi_async_cleanup_hook_handle|const|void|uint32_t|napi_\w+)/g);
const napiR = defs(await read("src/runtime/napi/napi_body.rs"), /fn\s+((?:napi|node_api)_\w+)\s*\(/g);
const napi = exp.filter(s => /^(napi|node_api)_/.test(s)).sort();
const napiWhere = (n: string) => napiC.has(n) ? "C++" : napiR.has(n) ? "Rust" : "UNLOCATED";

// libuv: implemented (uv_posix.rs fns and watcher_entry_points! macro args, or a BUN_EXPORT C++ definition),
// polyfilled (uv-posix-polyfills*.c), or a crash stub (uv-posix-stubs.c)
const uvRs = await read("src/runtime/napi/uv_posix.rs");
const uvImpl = new Set([...defs(uvRs, /fn\s+(uv_\w+)\s*\(/g),
  ...[...uvRs.matchAll(/watcher_entry_points!\(\s*\w+,([^)]*)\)/g)].flatMap(m => m[1]!.split(",").map(s => s.trim()).filter(Boolean))]);
const allCpp = (await $`git -C ${src} ls-files src/jsc/bindings`.text()).split("\n").filter(f => /\.cpp$/.test(f));
for (const f of allCpp) { const t = await read(f).catch(() => ""); for (const n of defs(t, /BUN_EXPORT\s+[\w\s\*]+?\b(uv_\w+)\s*\(/g)) uvImpl.add(n); }
const polyFiles = (await $`git -C ${src} ls-files src/jsc/bindings`.text()).split("\n").filter(f => /uv-posix-polyfills[\w-]*\.c$/.test(f));
const uvPoly = defs((await Promise.all(polyFiles.map(read))).join("\n"), /^[A-Za-z_][\w \*]*?\b(uv_\w+)\s*\([^;]*\)\s*\{/gm);
const uvStub = defs(await read("src/jsc/bindings/uv-posix-stubs.c"), /^[A-Za-z_][\w \*]*?\b(uv_\w+)\s*\([^;]*\)\s*\{/gm);
const uv = exp.filter(s => s.startsWith("uv_")).sort();
const uvClass = (n: string) => uvImpl.has(n) ? "implemented" : uvPoly.has(n) ? "polyfill" : uvStub.has(n) ? "stub" : "UNLOCATED";

// Second instrument: Bun's own stub generator input (`generate_uv_posix_stubs_constants.ts`), whose `symbols` array
// lists every name Bun stubs, with the implemented and polyfilled ones commented out. It is third-party code, so it is
// read as data, never imported (importing would execute it): only `"uv_…",` lines count, comment lines name the
// non-stubs, and any other line inside the array stops the run, so a format change cannot pass silently.
// The two instruments fail differently (regex over C/C++/Rust definitions versus Bun's declared list); any
// disagreement stops the run instead of publishing a wrong class.
const constants = await read("src/jsc/bindings/libuv/generate_uv_posix_stubs_constants.ts");
const body = constants.split("export const symbols = [")[1]?.split("\n];")[0];
if (!body) { console.error("generate_uv_posix_stubs_constants.ts: `export const symbols = [ … ];` not found"); process.exit(1); }
const declaredStub = new Set<string>(), declaredNot = new Set<string>();
for (const raw of body.split("\n")) {
  const line = raw.trim();
  let m: RegExpMatchArray | null;
  if (!line || (line.startsWith("//") && !/"uv_/.test(line))) continue;
  if ((m = line.match(/^"(uv_\w+)",?$/))) declaredStub.add(m[1]!);
  else if ((m = line.match(/^\/\/\s*"(uv_\w+)",?$/))) declaredNot.add(m[1]!);
  else { console.error(`unexpected line in the symbols array: ${line}`); process.exit(1); }
}
const diff = (a: Set<string>, b: Set<string>) => [...a].filter(x => !b.has(x));
const regexNot = new Set([...uvImpl, ...uvPoly].filter(n => uv.includes(n)));
const mismatch = [...diff(declaredStub, uvStub).map(n => `declared stub, not found in uv-posix-stubs.c: ${n}`),
  ...diff(uvStub, declaredStub).map(n => `stub in uv-posix-stubs.c, not declared: ${n}`),
  ...diff(declaredNot, regexNot).map(n => `declared non-stub, not found implemented or polyfilled: ${n}`),
  ...diff(regexNot, declaredNot).map(n => `implemented or polyfilled, not declared non-stub: ${n}`)];
if (mismatch.length) { console.error(`libuv classification disagrees with Bun's own list:\n${mismatch.join("\n")}`); process.exit(1); }

// V8 and node:: C++ API: demangled; a definition calling V8_UNIMPLEMENTED() is a crash stub
const cxx = exp.filter(s => s.startsWith("_Z"));
const cxxNames = await demangle(cxx);
const v8Src = (await Promise.all((await $`git -C ${src} ls-files src/jsc/bindings/v8`.text()).split("\n").filter(f => f.endsWith(".cpp")).map(read))).join("\n");
const unimpl = [...v8Src.matchAll(/\n([^\n{};]*?\b(\w+)\s*\([^)]*\)[^{;]*)\{\s*V8_UNIMPLEMENTED\(\)/g)].map(m => m[2]!);
const rest = exp.filter(s => !/^(napi|node_api)_/.test(s) && !s.startsWith("uv_") && !s.startsWith("_Z"));

const list = (xs: string[]) => xs.map(x => "`" + x + "`").join(", ");
const out: string[] = [];
out.push(`<!-- Generated by native-boundary-bench/exports/gen.ts from ${version} (${process.platform}) and source tag ${tag}. Do not edit by hand. -->`);
out.push(`\n${exp.length} exported symbols: napi ${napi.length}, libuv ${uv.length}, C++ (V8 and node::) ${cxx.length}, other ${rest.length}.`);
out.push(`\n## Node-API (${napi.length})\n\nWhere each is defined (C++ \`src/jsc/bindings/napi*.cpp\`, Rust \`src/runtime/napi/napi_body.rs\`). UNLOCATED means this generator did not find it, not that it is missing.\n`);
for (const where of ["C++", "Rust", "UNLOCATED"]) { const xs = napi.filter(n => napiWhere(n) === where); if (xs.length) out.push(`- ${where} (${xs.length}): ${list(xs)}`); }
out.push(`\n## libuv (${uv.length})\n`);
const label: Record<string, string> = { implemented: "Implemented on Bun's event loop (`src/runtime/napi/uv_posix.rs`, `uv_tty_reset_mode` in `wtf-bindings.cpp`)", polyfill: "Header-only polyfills that work (`uv-posix-polyfills*.c`)", stub: "Crash stubs: calling one aborts the process with an unsupported-function message (`uv-posix-stubs.c`)", UNLOCATED: "UNLOCATED by this generator" };
for (const k of ["implemented", "polyfill", "stub", "UNLOCATED"]) { const xs = uv.filter(n => uvClass(n) === k); if (xs.length) out.push(`- ${label[k]} (${xs.length}): ${list(xs)}`); }
out.push(`\n## V8 and node:: C++ API (${cxx.length})\n\nItanium C++ ABI names, demangled. Crash stubs (\`V8_UNIMPLEMENTED()\` in \`src/jsc/bindings/v8\`): ${unimpl.length ? list(unimpl) : "none found"}.\n`);
const byClass = new Map<string, string[]>();
for (const n of cxxNames) { const m = n.match(/^((?:v8|node)(?:::\w+)*?)::(?:~?\w+|operator[^(]*)\(/); const k = m ? m[1]! : "other"; (byClass.get(k) ?? byClass.set(k, []).get(k)!).push(n); }
for (const [k, xs] of [...byClass].sort()) out.push(`- \`${k}\` (${xs.length}): ${xs.map(x => "`" + x.replace(k + "::", "") + "`").join(", ")}`);
out.push(`\n## Other exports (${rest.length})\n\n${list(rest)}`);
console.log(out.join("\n"));
console.error(`napi ${napi.length} (UNLOCATED ${napi.filter(n => napiWhere(n) === "UNLOCATED").length}) | uv ${uv.length}: impl ${uv.filter(n => uvClass(n) === "implemented").length} poly ${uv.filter(n => uvClass(n) === "polyfill").length} stub ${uv.filter(n => uvClass(n) === "stub").length} UNLOCATED ${uv.filter(n => uvClass(n) === "UNLOCATED").length} | cxx ${cxx.length} | unimplemented ${unimpl.join(",")} | other ${rest.length}`);
