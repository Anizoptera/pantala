// Text out, every route in ONE process with interleaved rounds, so routes timed in different harnesses or runs can
// be ranked against each other. Usage: bun strout.ts <dir>. Prints ns per call, best of 5 rounds.
import { dlopen, CString } from "bun:ffi";
const lib = `${Bun.argv[2]}/target/release/libxfer.dylib`;
const f = dlopen(lib, { s_set: { args: ["buffer", "usize"], returns: "void" }, s_out_cstr: { args: [], returns: "cstring" }, s_ptr: { args: [], returns: "ptr" }, s_len: { args: [], returns: "u32" } } as never).symbols as any;
const mod = { exports: {} as any }; process.dlopen(mod, lib); const m = mod.exports;
for (const [kind, unit] of [["ASCII", "a"], ["mostly ASCII", "hello wörld "]] as const) for (const n of [1024, 65536]) {
  let s = ""; while (Buffer.byteLength(s) < n) s += unit; while (Buffer.byteLength(s) > n) s = s.slice(0, -1);
  const b = new TextEncoder().encode(s); f.s_set(b, b.length); const len = f.s_len();
  const routes: [string, () => string][] = [["cstring return", () => f.s_out_cstr()], ["CString(ptr, 0, len)", () => new CString(f.s_ptr(), 0, len)], ["napi utf8", () => m.s_out_utf8()]];
  if (kind === "ASCII") routes.push(["napi latin1", () => m.s_out_latin1()]);
  for (const [name, fn] of routes) if (fn() !== s) throw new Error(`${name} wrong for ${kind} ${n}`);
  const best = new Map<string, number>(); const it = n > 4096 ? 2000 : 50000;
  for (let round = 0; round < 5; round++) for (const [name, fn] of [...routes].sort(() => Math.random() - 0.5)) { const t = performance.now(); for (let i = 0; i < it; i++) fn(); const ns = (performance.now() - t) * 1e6 / it; best.set(name, Math.min(best.get(name) ?? Infinity, ns)); }
  console.log(`${kind} ${n} B: ` + [...best].sort((a, b) => a[1] - b[1]).map(([k, v]) => `${k} ${v.toFixed(0)} ns`).join(" | "));
}

// Text in, the same method: each route must give the same byte sum (the in-functions return one).
const g = dlopen(lib, { s_in_buf: { args: ["buffer", "usize"], returns: "f64" }, s_in_cstr: { args: ["cstring"], returns: "f64" } } as never).symbols as any;
const enc = new TextEncoder(), scratch = new Uint8Array(4 << 20);
for (const [kind, unit] of [["ASCII", "a"], ["mostly ASCII", "hello wörld "], ["non-ASCII", "é"]] as const) for (const n of [1024, 65536]) {
  let s = ""; while (Buffer.byteLength(s) < n) s += unit; while (Buffer.byteLength(s) > n) s = s.slice(0, -1);
  const routes: [string, () => number][] = [["encodeInto reused buffer + buffer arg", () => { const w = enc.encodeInto(s, scratch).written; return g.s_in_buf(scratch, w); }], ["cstring arg", () => g.s_in_cstr(s)], ["napi utf8", () => m.s_in_utf8(s)]];
  const want = routes[0]![1](); for (const [name, fn] of routes) if (fn() !== want) throw new Error(`${name} disagrees for ${kind} ${n}`);
  const best = new Map<string, number>(); const it = n > 4096 ? 2000 : 50000;
  for (let round = 0; round < 5; round++) for (const [name, fn] of [...routes].sort(() => Math.random() - 0.5)) { const t = performance.now(); for (let i = 0; i < it; i++) fn(); const ns = (performance.now() - t) * 1e6 / it; best.set(name, Math.min(best.get(name) ?? Infinity, ns)); }
  console.log(`IN ${kind} ${n} B: ` + [...best].sort((a, b) => a[1] - b[1]).map(([k, v]) => `${k} ${v.toFixed(0)} ns`).join(" | "));
}
