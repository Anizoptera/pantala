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

// libuv: implemented (uv.rs fns and watcher_entry_points! macro args, or a BUN_EXPORT C++ definition),
// polyfilled (uv-polyfills*.c), or a crash stub (the `unsupported! { … }` list in uv_stubs.rs). Layout of Bun 1.5:
// 1.4 kept these in uv_posix.rs, uv-posix-polyfills*.c and uv-posix-stubs.c; a missing file stops the run.
const uvRs = await read("src/runtime/napi/uv.rs");
const uvImpl = new Set([...defs(uvRs, /fn\s+(uv_\w+)\s*\(/g),
  ...[...uvRs.matchAll(/watcher_entry_points!\(\s*\w+,([^)]*)\)/g)].flatMap(m => m[1]!.split(",").map(s => s.trim()).filter(Boolean))]);
const allCpp = (await $`git -C ${src} ls-files src/jsc/bindings`.text()).split("\n").filter(f => /\.cpp$/.test(f));
for (const f of allCpp) { const t = await read(f).catch(() => ""); for (const n of defs(t, /BUN_EXPORT\s+[\w\s\*]+?\b(uv_\w+)\s*\(/g)) uvImpl.add(n); }
const polyFiles = (await $`git -C ${src} ls-files src/jsc/bindings`.text()).split("\n").filter(f => /uv-polyfills[\w-]*\.c$/.test(f));
if (!polyFiles.length) { console.error("no uv-polyfills*.c under src/jsc/bindings"); process.exit(1); }
const uvPoly = defs((await Promise.all(polyFiles.map(read))).join("\n"), /^[A-Za-z_][\w \*]*?\b(uv_\w+)\s*\([^;]*\)\s*\{/gm);
// Every line of the macro body must be one `uv_name,`: any other line stops the run, so a format change cannot
// silently shrink the stub class.
const stubBody = (await read("src/runtime/napi/uv_stubs.rs")).split(/\nunsupported!\s*\{/)[1]?.split("\n}")[0];
if (!stubBody) { console.error("uv_stubs.rs: `unsupported! { … }` not found"); process.exit(1); }
const uvStub = new Set<string>();
for (const raw of stubBody.split("\n")) {
  const line = raw.trim();
  if (!line || line.startsWith("//")) continue;
  const m = line.match(/^(uv_\w+),?$/);
  if (!m) { console.error(`unexpected line in unsupported!: ${line}`); process.exit(1); }
  uvStub.add(m[1]!);
}
const uv = exp.filter(s => s.startsWith("uv_")).sort();
const uvClass = (n: string) => uvImpl.has(n) ? "implemented" : uvPoly.has(n) ? "polyfill" : uvStub.has(n) ? "stub" : "UNLOCATED";

// Second instrument: Bun's declared export list `src/symbols.txt` (the linker input, one `_name` per line), read as
// data. 1.5 removed the stub generator input 1.4 was checked against. It fails differently from the source regexes
// above: they find definitions, it names what Bun promises to export. Checked together with the binary: declared and
// exported libuv names must match, every exported name must fall in exactly one class, and none may stay unlocated;
// any disagreement stops the run instead of publishing a wrong class.
const declared = new Set((await read("src/symbols.txt")).split("\n").map(l => l.trim().replace(/^_/, "")).filter(s => s.startsWith("uv_")));
const diff = (a: Iterable<string>, b: Set<string>) => [...a].filter(x => !b.has(x));
const exported = new Set(uv);
const mismatch = [...diff(declared, exported).map(n => `declared in symbols.txt, not exported by the binary: ${n}`),
  ...diff(exported, declared).map(n => `exported by the binary, not declared in symbols.txt: ${n}`),
  ...uv.filter(n => uvStub.has(n) && (uvImpl.has(n) || uvPoly.has(n))).map(n => `both a stub and implemented or polyfilled: ${n}`),
  ...uv.filter(n => uvClass(n) === "UNLOCATED").map(n => `exported but in no class: ${n}`)];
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
const label: Record<string, string> = { implemented: "Implemented on Bun's event loop (`src/runtime/napi/uv.rs`, `uv_tty_reset_mode` in `wtf-bindings.cpp`)", polyfill: "Header-only polyfills that work (`uv-polyfills*.c`)", stub: "Crash stubs: calling one aborts the process with an unsupported-function message (`uv_stubs.rs`)", UNLOCATED: "UNLOCATED by this generator" };
for (const k of ["implemented", "polyfill", "stub", "UNLOCATED"]) { const xs = uv.filter(n => uvClass(n) === k); if (xs.length) out.push(`- ${label[k]} (${xs.length}): ${list(xs)}`); }
out.push(`\n## V8 and node:: C++ API (${cxx.length})\n\nItanium C++ ABI names, demangled. Crash stubs (\`V8_UNIMPLEMENTED()\` in \`src/jsc/bindings/v8\`): ${unimpl.length ? list(unimpl) : "none found"}.\n`);
const byClass = new Map<string, string[]>();
for (const n of cxxNames) { const m = n.match(/^((?:v8|node)(?:::\w+)*?)::(?:~?\w+|operator[^(]*)\(/); const k = m ? m[1]! : "other"; (byClass.get(k) ?? byClass.set(k, []).get(k)!).push(n); }
for (const [k, xs] of [...byClass].sort()) out.push(`- \`${k}\` (${xs.length}): ${xs.map(x => "`" + x.replace(k + "::", "") + "`").join(", ")}`);
out.push(`\n## Other exports (${rest.length})\n\n${list(rest)}`);
console.log(out.join("\n"));
console.error(`napi ${napi.length} (UNLOCATED ${napi.filter(n => napiWhere(n) === "UNLOCATED").length}) | uv ${uv.length}: impl ${uv.filter(n => uvClass(n) === "implemented").length} poly ${uv.filter(n => uvClass(n) === "polyfill").length} stub ${uv.filter(n => uvClass(n) === "stub").length} UNLOCATED ${uv.filter(n => uvClass(n) === "UNLOCATED").length} | cxx ${cxx.length} | unimplemented ${unimpl.join(",")} | other ${rest.length}`);
