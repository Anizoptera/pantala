// Each route moves the same payload; "in" routes return Rust's checksum, "out" routes return the JS value.
import { dlopen, cc, toArrayBuffer, JSCallback, CString } from "bun:ffi";
const dir = process.argv[2]!;
const lib = `${dir}/target/release/libxfer.dylib`;
const f = dlopen(lib, {
  set_payload: { args: ["buffer", "buffer_length"], returns: "u32" },
  in_json: { args: ["buffer", "usize"], returns: "f64" },
  in_cstr: { args: ["cstring"], returns: "f64" },
  in_bin: { args: ["buffer", "usize"], returns: "f64" },
  out_json_into: { args: ["u32", "buffer", "buffer_length"], returns: "i64" },
  out_bin_into: { args: ["u32", "buffer", "buffer_length"], returns: "i64" },
  out_json_owned: { args: ["u32"], returns: "ptr" },
  out_len: { args: [], returns: "u32" },
  in_f64s: { args: ["buffer", "buffer_length"], returns: "f64" },
  out_f64s: { args: ["u32"], returns: "ptr" },
  f64s_len: { args: [], returns: "u32" },
  out_events: { args: ["u32", "function"], returns: "void" },
} as never).symbols as any;
const fc = dlopen(lib, { out_json_owned: { args: ["u32"], returns: "cstring" } }).symbols as any;
const t0 = performance.now();
const shim = cc({
  source: `${dir}/shim.c`, library: ["xfer"], flags: [`-L${dir}/target/release`],
  symbols: { in_walk: { args: ["napi_env", "napi_value"], returns: "f64" }, out_build: { args: ["napi_env", "u32"], returns: "napi_value" } },
}).symbols as any;
const ccMs = performance.now() - t0;
const t1 = performance.now();
const mod = { exports: {} as any }; process.dlopen(mod, lib); const m = mod.exports;
const napiLoadMs = performance.now() - t1;

// ---- payloads ----
const tiny = { maxDepth: 64, allowComments: true, cutSuffix: "…", recover: { a: true, b: false }, select: [["a", "b"]] };
const rec = (i: number) => ({ id: i, name: `user-${i}`, ok: i % 2 === 0, score: i * 1.5 + 0.25, tags: ["a", "b"] });
let deep: any = { leaf: 1 }; for (let i = 0; i < 100; i++) deep = { a: deep };
const payloads: Record<string, unknown> = {
  "tiny object": tiny,
  "1000 tiny objects in one array": Array.from({ length: 1000 }, () => tiny),
  "flat object, 1000 keys": Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`k${i}`, i + 0.5])),
  // Array.from shares one allocation profile across all callers: after the object arrays above it
  // builds generic (Contiguous) storage, as in any app that maps objects. STORAGE=double builds the
  // same numbers by push, which keeps packed double storage; the two convert at different speeds.
  "array of 10000 floats": Bun.env.STORAGE === "double" ? (() => { const a: number[] = []; for (let i = 0; i < 10000; i++) a.push(i * 1.1); return a; })() : Array.from({ length: 10000 }, (_, i) => i * 1.1),
  "1000 records": Array.from({ length: 1000 }, (_, i) => rec(i)),
  "nested 100 deep": deep,
  "one 1 MB ASCII string": { s: "x".repeat(1 << 20) },
  "one 64K-char Unicode string": { s: "é😀ü中".repeat(1 << 14) },
};

// ---- JS side of the formats ----
const enc = new TextEncoder(), dec = new TextDecoder();
const big = new Uint8Array(64 << 20), view = new DataView(big.buffer);
const cs = (v: any): number => v === null ? 1 : typeof v === "boolean" ? 1 + +v : typeof v === "number" ? 1 + v
  : typeof v === "string" ? 1 + Buffer.byteLength(v) : Array.isArray(v) ? v.reduce((s: number, x: any) => s + cs(x), 1)
  : Object.entries(v).reduce((s, [k, x]) => s + Buffer.byteLength(k) + cs(x), 1);
const binWrite = (v: any): number => { let p = 0;
  const str = (s: string) => { const r = enc.encodeInto(s, big.subarray(p + 4)); view.setUint32(p, r.written!, true); p += 4 + r.written!; };
  const w = (v: any): void => {
    if (v === null) big[p++] = 0; else if (typeof v === "boolean") big[p++] = v ? 2 : 1;
    else if (typeof v === "number") { big[p++] = 3; view.setFloat64(p, v, true); p += 8; }
    else if (typeof v === "string") { big[p++] = 4; str(v); }
    else if (Array.isArray(v)) { big[p++] = 5; view.setUint32(p, v.length, true); p += 4; for (const x of v) w(x); }
    else { const ks = Object.keys(v); big[p++] = 6; view.setUint32(p, ks.length, true); p += 4; for (const k of ks) { str(k); w(v[k]); } } };
  w(v); return p; };
const binRead = (n: number): any => { let p = 0;
  const str = () => { const l = view.getUint32(p, true); p += 4; const s = dec.decode(big.subarray(p, p + l)); p += l; return s; };
  const r = (): any => { const t = big[p++];
    switch (t) { case 0: return null; case 1: return false; case 2: return true;
      case 3: { const d = view.getFloat64(p, true); p += 8; return d; } case 4: return str();
      case 5: { const l = view.getUint32(p, true); p += 4; const a = new Array(l); for (let i = 0; i < l; i++) a[i] = r(); return a; }
      default: { const l = view.getUint32(p, true); p += 4; const o: any = {}; for (let i = 0; i < l; i++) { const k = str(); o[k] = r(); } return o; } } };
  return r(); };

// ---- routes ----
type Route = { dir: "JS → Rust" | "Rust → JS"; name: string; run: (v: unknown, id: number) => unknown; only?: string };
const FL = "array of 10000 floats";
let typed = new Float64Array(0);
// JSCallback builder: rebuilds the value from Rust events with an explicit stack.
let root: any, key = "", stack: { c: any; left: number }[] = [];
const place = (v: any) => { if (!stack.length) { root = v; return; } const t = stack[stack.length - 1]!; if (Array.isArray(t.c)) t.c.push(v); else t.c[key] = v; t.left--; while (stack.length && stack[stack.length - 1]!.left === 0) stack.pop(); };
const ev = new JSCallback((k: number, n: number, p: number, l: number) => {
  switch (k) { case 0: place(null); break; case 1: place(n === 1); break; case 2: place(n); break;
    case 3: place(l ? new CString(p, 0, Number(l)) : ""); break; case 6: key = l ? new CString(p, 0, Number(l)) : ""; break;
    default: { const c = k === 4 ? [] : {}; place(c); if (n > 0) stack.push({ c, left: n }); } } },
  { args: ["u32", "f64", "ptr", "usize"], returns: "void" });
const routes: Route[] = [
  { dir: "JS → Rust", name: "FFI: JSON.stringify + encodeInto buffer", run: v => { const r = enc.encodeInto(JSON.stringify(v), big); return f.in_json(big, r.written); } },
  { dir: "JS → Rust", name: "FFI: JSON.stringify as cstring arg", run: v => f.in_cstr(JSON.stringify(v)) },
  { dir: "JS → Rust", name: "FFI: binary format (JS DataView encoder)", run: v => f.in_bin(big, binWrite(v)) },
  { dir: "JS → Rust", name: "FFI cc() shim: Rust walks the JS object (napi)", run: v => shim.in_walk(null, v) },
  { dir: "JS → Rust", name: "napi module: Rust walks the JS object", run: v => m.in_walk(v) },
  { dir: "JS → Rust", name: "napi module: JSON.stringify string arg", run: v => m.in_json(JSON.stringify(v)) },
  { dir: "Rust → JS", name: "FFI: JSON into JS buffer + TextDecoder + JSON.parse", run: (_, id) => JSON.parse(dec.decode(big.subarray(0, Number(f.out_json_into(id, big, big))))) },
  { dir: "Rust → JS", name: "FFI: JSON in Rust buffer, toArrayBuffer view + JSON.parse", run: (_, id) => { const p = f.out_json_owned(id); return JSON.parse(dec.decode(new Uint8Array(toArrayBuffer(p, 0, f.out_len())))); } },
  { dir: "Rust → JS", name: "FFI: JSON returned as cstring + JSON.parse", run: (_, id) => JSON.parse(fc.out_json_owned(id)) },
  { dir: "Rust → JS", name: "FFI: binary format (JS DataView decoder)", run: (_, id) => binRead(Number(f.out_bin_into(id, big, big))) },
  { dir: "Rust → JS", name: "FFI cc() shim: Rust builds the JS object (napi)", run: (_, id) => shim.out_build(null, id) },
  { dir: "Rust → JS", name: "napi module: Rust builds the JS object", run: (_, id) => m.out_build(id) },
  { dir: "Rust → JS", name: "napi module: JSON string + JSON.parse", run: (_, id) => JSON.parse(m.out_json(id)) },
  { dir: "Rust → JS", name: "FFI JSCallback: Rust calls JS once per node", run: (_, id) => { root = undefined; stack = []; f.out_events(id, ev); return root; } },
  { dir: "JS → Rust", name: "FFI: Float64Array the caller already holds (raw memory)", only: FL, run: () => f.in_f64s(typed, typed) },
  { dir: "JS → Rust", name: "FFI: Float64Array.from(array) each call (raw memory)", only: FL, run: v => { const t = Float64Array.from(v as number[]); return f.in_f64s(t, t); } },
  { dir: "Rust → JS", name: "FFI: Rust f64 slice as Float64Array view (no copy)", only: FL, run: (_, id) => { const p = f.out_f64s(id); return new Float64Array(toArrayBuffer(p, 0, f.f64s_len() * 8)); } },
  { dir: "Rust → JS", name: "FFI: Rust f64 slice copied into a JS Array", only: FL, run: (_, id) => { const p = f.out_f64s(id); return Array.from(new Float64Array(toArrayBuffer(p, 0, f.f64s_len() * 8))); } },
];
typed = Float64Array.from(payloads[FL] as number[]);

// ---- correctness first: every route must give the same answer ----
const ids: Record<string, number> = {};
for (const [name, v] of Object.entries(payloads)) { const b = enc.encode(JSON.stringify(v)); ids[name] = f.set_payload(b, b); }
const bad: string[] = [];
for (const [pn, v] of Object.entries(payloads)) { const want = cs(v), wantText = JSON.stringify(v);
  for (const r of routes) { if (r.only && r.only !== pn) continue; let got = r.run(v, ids[pn]!); if (got instanceof Float64Array) got = Array.from(got);
    if (r.dir === "JS → Rust" ? Math.abs((got as number) - want) > 1e-6 * Math.abs(want) : JSON.stringify(got) !== wantText) bad.push(`${r.name} on ${pn}`); } }
if (bad.length) { console.log("WRONG ANSWERS:\n" + bad.join("\n")); process.exit(1); }

// ---- timing: per route × payload, iterations sized to about 20 ms per round, 5 rounds interleaved in shuffled order ----
const cells = routes.flatMap(r => Object.keys(payloads).filter(pn => !r.only || r.only === pn).map(pn => ({ r, pn, iters: 1, t: [] as number[] })));
// One cell per fresh process (run.ts): cells sharing a process charge each other's garbage collection.
const only = Bun.env.CELL;
if (only === "count") { console.log(cells.length); process.exit(0); }
if (only !== undefined) cells.splice(0, cells.length, cells[+only]!);
for (const c of cells) { const v = payloads[c.pn], id = ids[c.pn]!; let n = 1;
  for (;;) { const a = performance.now(); for (let i = 0; i < n; i++) c.r.run(v, id); if (performance.now() - a > 20) break; n *= 2; } c.iters = n; }
for (let round = 0; round < 5; round++) { const order = [...cells].sort(() => Math.random() - 0.5);
  for (const c of order) { const v = payloads[c.pn], id = ids[c.pn]!; const a = performance.now(); for (let i = 0; i < c.iters; i++) c.r.run(v, id); c.t.push((performance.now() - a) * 1e6 / c.iters); } }
if (only !== undefined) { const c = cells[0]!; console.log(JSON.stringify({ group: c.r.dir, row: c.pn, route: c.r.name, t: c.t })); process.exit(0); }
const fmt = (ns: number) => ns < 1e3 ? `${ns.toFixed(0)} ns` : ns < 1e6 ? `${(ns / 1e3).toFixed(1)} µs` : `${(ns / 1e6).toFixed(2)} ms`;
console.log(JSON.stringify({ ccCompileMs: +ccMs.toFixed(1), napiLoadMs: +napiLoadMs.toFixed(2), bun: Bun.version,
  jsonBytes: Object.fromEntries(Object.entries(payloads).map(([k, v]) => [k, Buffer.byteLength(JSON.stringify(v))])) }));
for (const pn of Object.keys(payloads)) { console.log(`\n## ${pn}`);
  for (const dir of ["JS → Rust", "Rust → JS"]) { const rows = cells.filter(c => c.pn === pn && c.r.dir === dir).map(c => { const s = [...c.t].sort((a, b) => a - b); return { n: c.r.name, med: s[2]!, lo: s[0]!, hi: s[4]! }; }).sort((a, b) => a.med - b.med);
    for (const x of rows) console.log(`${dir} | ${x.n} | ${fmt(x.med)} | ${fmt(x.lo)}–${fmt(x.hi)} | ${(x.med / rows[0]!.med).toFixed(2)}x`); } }
