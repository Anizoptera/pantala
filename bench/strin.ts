// Text in: first conversion of distinct FLAT strings (decoded from bytes, as JSON.parse or the network produce them),
// each passed once, against one string passed repeatedly. Why: a `cstring` argument's UTF-8 copy is cached on the
// string object, so a probe that reuses one string times the cache (85 ns / 5 µs at 1 KB / 64 KB, any text), not the
// conversion a caller with new strings pays. Usage: bun strin.ts <dir> (the napi build of this crate).
import { dlopen } from "bun:ffi";
const lib = `${Bun.argv[2]}/target/release/libxfer.dylib`;
const g = dlopen(lib, { s_in_buf: { args: ["buffer", "usize"], returns: "f64" }, s_in_cstr: { args: ["cstring"], returns: "f64" } } as never).symbols as any;
const mod = { exports: {} as any }; process.dlopen(mod, lib); const m = mod.exports;
const enc = new TextEncoder(), dec = new TextDecoder(), scratch = new Uint8Array(4 << 20);
const routes: [string, (s: string) => unknown][] = [["cstring arg", s => g.s_in_cstr(s)], ["encodeInto reused buffer + buffer arg", s => g.s_in_buf(scratch, enc.encodeInto(s, scratch).written)], ["napi utf8", s => m.s_in_utf8(s)], ["napi utf16", s => m.s_in_utf16(s)]];
for (const [size, count] of [[1024, 20000], [65536, 600]] as const) for (const [kind, unit] of [["ASCII", "a"], ["mostly ASCII", "hello wörld "], ["non-ASCII", "é"]] as const) {
  let base = ""; while (Buffer.byteLength(base) < size) base += unit;
  const out: string[] = [];
  for (const [name, fn] of routes) {
    const set = Array.from({ length: count }, (_, i) => dec.decode(enc.encode(String.fromCharCode(65 + (i % 26)) + base.slice(1))));
    const a = performance.now(); for (const s of set) fn(s); const first = (performance.now() - a) * 1e6 / count;
    const s0 = set[0]!; const b = performance.now(); for (let i = 0; i < count; i++) fn(s0); const same = (performance.now() - b) * 1e6 / count;
    out.push(`${name} ${first.toFixed(0)} ns (same string ${same.toFixed(0)} ns)`);
  }
  console.log(`${kind} ${size} B, distinct flat strings: ${out.join(" | ")}`);
}
