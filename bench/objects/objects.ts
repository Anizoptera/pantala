// Records out: which route hands JS an array of N plain objects fastest? Every cell runs in a fresh process (CELL set),
// so one cell's garbage and JIT state never reach another; run 2 reverses the cell order. Each cell compares its whole
// output with a JS reference (`check`) and prints ok=false on any mismatch; cell "plant" compares with a wrong reference
// and must print ok=false, proving the check can fail. Cell = route:shape:records; shapes in lib.rs's header.
// Usage: bun objects.ts <dir>   (dir = a build of this crate: cargo rustc --release --lib -- -C link-arg=-undefined -C link-arg=dynamic_lookup)
import { dlopen, ptr } from "bun:ffi";
import { heapStats } from "bun:jsc";
const dir = Bun.argv[2]!, lib = `${dir}/target/release/libobjx.dylib`;
const cell = process.env.CELL;
// Routes: json; napi_naive/named/keys/withprops (lib.rs `build` modes); js_build (a JS loop that knows the shape);
// js_tape: a generic tape (any shape, nested too, keys sent once per call, numbers as raw f64), walked by JS with
// computed keys: the unknown-shape rival of JSON; js_build_nest: js_build for the nested shape.
// Ways a JS loop can turn Rust's string bytes into the `s` field (js_build: one decode of all bytes, then slice by
// Rust's BYTE offsets, right only for ASCII): js_decode_each decodes each record's bytes; js_latin1 uses
// Buffer#latin1Slice per record (Latin-1 text only); js_intern decodes each distinct byte run once and reuses the
// string (wins only when values repeat: shape "rep"); js_strings_only builds just the strings (no objects).
// Correct for any text (the rivals of slicing by byte offsets, which is right only while every byte is one JS unit):
// js_build_u: Rust counts end offsets in UTF-16 units, then one decode + slice; js_build_16: Rust writes UTF-16, one
// TextDecoder("utf-16le") + slice; js_utf8slice: Buffer#utf8Slice per record; js_scan: byte offsets from Rust, JS checks
// decoded length === byte length (true only when every byte became one unit) and else counts units itself.
const anyTextRoutes = ["js_build_u", "js_build_16", "js_decode_each", "js_utf8slice", "js_scan"];
// The study rows, chosen so every route that can win a job runs beside its rivals in the same study. The four older
// napi styles and js_intern are not rerun: their earlier rows already lost to napi_withprops and slice by margins
// no change here can close. js_build on "uni" is expected to print ok=false: it shows the byte-offset defect.
if (!cell) {
  const cells: string[] = [];
  for (const n of [10, 1000, 100_000]) {
    for (const r of ["json", "napi_withprops", "js_build", "js_tape"]) cells.push(`${r}:num3:${n}`);
    for (const r of ["json", "napi_withprops", "js_build", "js_build_u", "js_tape"]) cells.push(`${r}:mix:${n}`, `${r}:uni:${n}`);
    for (const r of ["json", "napi_withprops", "js_tape"]) cells.push(`${r}:het:${n}`);
    for (const r of ["json", "napi_withprops", "js_build_nest", "js_tape"]) cells.push(`${r}:nest:${n}`);
  }
  for (const n of [1000, 100_000]) {
    for (const r of ["json", "napi_withprops", "js_build", "js_tape"]) cells.push(`${r}:rep:${n}`);
    for (const r of [...anyTextRoutes.filter(r => r !== "js_build_u"), "js_latin1"]) cells.push(`${r}:mix:${n}`);
    for (const r of anyTextRoutes.filter(r => r !== "js_build_u")) cells.push(`${r}:uni:${n}`);
  }
  cells.push("plant:num3:1000");
  const t0 = performance.now();
  for (const run of [1, 2]) for (const c of run === 1 ? cells : [...cells].reverse()) {
    const p = Bun.spawnSync(["bun", import.meta.path, dir], { env: { ...process.env, CELL: c } });
    console.log(`run${run} ` + (p.exitCode === 0 ? p.stdout.toString().trim() : `${c} | FAILED exit ${p.exitCode}: ${p.stderr.toString().trim().slice(-300)}`));
  }
  console.log(`study wall time ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(0);
}
const [route, shape, ns] = cell.split(":") as [string, string, string];
const n = Number(ns), withS = ["num3", "mix", "rep", "uni", "het", "nest"].indexOf(shape); // the Rust shape code
const f = dlopen(lib, {
  json_out: { args: ["u32", "u32"], returns: "cstring" },
  cols_out: { args: ["ptr", "ptr", "ptr", "u32", "u32"], returns: "void" },
  cols_out_u: { args: ["ptr", "ptr", "ptr", "u32", "u32"], returns: "u32" }, // returns text bytes written
  cols_out_16: { args: ["ptr", "ptr", "ptr", "u32", "u32"], returns: "void" },
  tape_out: { args: ["ptr", "ptr", "ptr", "ptr", "u32", "u32"], returns: "u32" }, // returns text bytes written
}).symbols;
const m = { exports: {} as Record<string, (n: number, s: number) => object[]> }; process.dlopen(m, lib); const napi = m.exports;
// Sized for the largest shape: nested records take 5 f64, about 20 tape ops and 16 text bytes ("uni") or 11 UTF-16 units.
const ops = new Uint8Array(n * 24 + 64), fl = new Float64Array(n * 5), by = new Uint8Array(n * 16 + 64), of = new Uint32Array(n + 16);
const u16 = new Uint16Array(n * 12), dec16 = new TextDecoder("utf-16le");
const dec = new TextDecoder();
const buf = Buffer.from(by.buffer, by.byteOffset, by.byteLength) as Buffer & { latin1Slice(s: number, e: number): string; utf8Slice(s: number, e: number): string };
type R = { a: number; b: number; c: number; s?: string };
const run: () => R[] = {
  json: () => JSON.parse(f.json_out(n, withS) as unknown as string),
  plant: () => JSON.parse(f.json_out(n, withS) as unknown as string),
  napi_naive: () => napi.naive!(n, withS) as R[],
  napi_named: () => napi.named!(n, withS) as R[],
  napi_keys: () => napi.keys!(n, withS) as R[],
  napi_withprops: () => napi.withprops!(n, withS) as R[],
  js_build: () => {
    f.cols_out(ptr(fl), ptr(by), ptr(of), n, withS);
    const out = new Array<R>(n);
    if (withS) {
      const all = dec.decode(by.subarray(0, of[n - 1]));
      let start = 0;
      for (let i = 0; i < n; i++) { const end = of[i]!; out[i] = { a: fl[i * 3]!, b: fl[i * 3 + 1]!, c: fl[i * 3 + 2]!, s: all.slice(start, end) }; start = end; }
    } else for (let i = 0; i < n; i++) out[i] = { a: fl[i * 3]!, b: fl[i * 3 + 1]!, c: fl[i * 3 + 2]! };
    return out;
  },
  js_tape: () => {
    // Layout: lib.rs `tape_out`. One decode covers the key names and every string; leaves are read inline in the
    // container loops, so only nested containers cost a call.
    const len = f.tape_out(ptr(ops), ptr(fl), ptr(by), ptr(of), n, withS);
    const nk = ops[0]!, all = dec.decode(by.subarray(0, len)), keys = new Array<string>(nk);
    let oi = 1, fi = 0, si = 0, start = 0;
    for (; si < nk; si++) { const end = of[si]!; keys[si] = all.slice(start, end); start = end; }
    const str = () => { const end = of[si++]!, s = all.slice(start, end); start = end; return s; };
    const arr = (): unknown[] => {
      const c = ops[oi++]!, a = new Array<unknown>(c);
      for (let k = 0; k < c; k++) { const t = ops[oi++]; a[k] = t === 0 ? fl[fi++]! : t === 1 ? str() : t === 2 ? obj() : arr(); }
      return a;
    };
    const obj = (): Record<string, unknown> => {
      const c = ops[oi++]!, o: Record<string, unknown> = {};
      for (let k = 0; k < c; k++) { const key = keys[ops[oi++]!]!, t = ops[oi++]; o[key] = t === 0 ? fl[fi++]! : t === 1 ? str() : t === 2 ? obj() : arr(); }
      return o;
    };
    const out = new Array<R>(n);
    for (let i = 0; i < n; i++) { oi++; out[i] = obj() as unknown as R; } // every record is an object (tag 2)
    return out;
  },
  js_build_u: () => {
    const len = f.cols_out_u(ptr(fl), ptr(by), ptr(of), n, withS);
    const all = dec.decode(by.subarray(0, len)), out = new Array<R>(n);
    let start = 0;
    for (let i = 0; i < n; i++) { const end = of[i]!; out[i] = { a: fl[i * 3]!, b: fl[i * 3 + 1]!, c: fl[i * 3 + 2]!, s: all.slice(start, end) }; start = end; }
    return out;
  },
  js_build_16: () => {
    f.cols_out_16(ptr(fl), ptr(u16), ptr(of), n, withS);
    const all = dec16.decode(u16.subarray(0, of[n - 1])), out = new Array<R>(n);
    let start = 0;
    for (let i = 0; i < n; i++) { const end = of[i]!; out[i] = { a: fl[i * 3]!, b: fl[i * 3 + 1]!, c: fl[i * 3 + 2]!, s: all.slice(start, end) }; start = end; }
    return out;
  },
  js_utf8slice: () => objectsWith((s, e) => buf.utf8Slice(s, e)),
  js_scan: () => {
    f.cols_out(ptr(fl), ptr(by), ptr(of), n, withS);
    const total = of[n - 1]!, all = dec.decode(by.subarray(0, total)), out = new Array<R>(n);
    if (all.length === total) { // every byte became one unit, so byte offsets are unit offsets
      let start = 0;
      for (let i = 0; i < n; i++) { const end = of[i]!; out[i] = { a: fl[i * 3]!, b: fl[i * 3 + 1]!, c: fl[i * 3 + 2]!, s: all.slice(start, end) }; start = end; }
      return out;
    }
    let b = 0, u = 0, start = 0; // count units per record: one per lead byte, two for a 4-byte lead (valid UTF-8 only)
    for (let i = 0; i < n; i++) {
      for (const end = of[i]!; b < end; b++) { const x = by[b]!; if ((x & 0xc0) !== 0x80) u++; if (x >= 0xf0) u++; }
      out[i] = { a: fl[i * 3]!, b: fl[i * 3 + 1]!, c: fl[i * 3 + 2]!, s: all.slice(start, u) }; start = u;
    }
    return out;
  },
  js_build_nest: () => {
    // Known nested shape, built from the tape's typed arrays by a loop that names every field.
    const len = f.tape_out(ptr(ops), ptr(fl), ptr(by), ptr(of), n, withS);
    const all = dec.decode(by.subarray(0, len)), out = new Array<R>(n);
    let start = of[ops[0]! - 1]!;
    for (let i = 0, fi = 0; i < n; i++, fi += 5) {
      const end = of[ops[0]! + i]!;
      out[i] = { a: fl[fi]!, b: { c: fl[fi + 1]!, d: [fl[fi + 2]!, fl[fi + 3]!, fl[fi + 4]!] }, s: all.slice(start, end) } as unknown as R; start = end;
    }
    return out;
  },
  js_decode_each: () => objectsWith((s, e) => dec.decode(by.subarray(s, e))),
  js_latin1: () => objectsWith((s, e) => buf.latin1Slice(s, e)),
  js_intern: () => {
    // Key = FNV-1a hash of the bytes; a hit is reused only after its bytes compare equal, so a collision decodes anew.
    const seen = new Map<number, { s: number; e: number; str: string }[]>();
    return objectsWith((s, e) => {
      let h = 0x811c9dc5; for (let k = s; k < e; k++) h = Math.imul(h ^ by[k]!, 0x01000193);
      const bucket = seen.get(h);
      if (bucket) for (const c of bucket) if (c.e - c.s === e - s && sameBytes(c.s, s, e - s)) return c.str;
      const str = buf.latin1Slice(s, e);
      (bucket ?? seen.set(h, []).get(h)!).push({ s, e, str });
      return str;
    });
  },
  js_strings_only: () => {
    f.cols_out(ptr(fl), ptr(by), ptr(of), n, withS);
    const all = dec.decode(by.subarray(0, of[n - 1])), out = new Array<string>(n);
    let start = 0; for (let i = 0; i < n; i++) { const end = of[i]!; out[i] = all.slice(start, end); start = end; }
    return out as unknown as R[];
  },
}[route]!;
function objectsWith(text: (start: number, end: number) => string): R[] {
  f.cols_out(ptr(fl), ptr(by), ptr(of), n, withS);
  const out = new Array<R>(n);
  let start = 0;
  for (let i = 0; i < n; i++) { const end = of[i]!; out[i] = { a: fl[i * 3]!, b: fl[i * 3 + 1]!, c: fl[i * 3 + 2]!, s: text(start, end) }; start = end; }
  return out;
}
function sameBytes(a: number, b: number, len: number) { for (let k = 0; k < len; k++) if (by[a + k] !== by[b + k]) return false; return true; }
// Correctness: every record, every value and key order, against a JS reference of lib.rs's records (JSON.stringify of
// both). The "plant" cell compares against a reference with one key renamed, so it must print ok=false.
const pad = (i: number) => String(i).padStart(7, "0");
const wantS = (i: number, s = withS) => s === 3 ? `ñ${pad(i)}日😀` : `n${pad(s === 2 ? i % 16 : i)}`;
const ref = (i: number): unknown => {
  if (withS === 4) { const j = i % 8; return Object.fromEntries([j, (j + 1) % 8, (j + 3) % 8].map(k => ["abcdefgh"[k]!, i + k])); }
  if (withS === 5) return { a: i, b: { c: i * 0.5, d: [i, i + 1, i + 2] }, s: wantS(i, 1) };
  const o: Record<string, unknown> = { a: i, b: i * 0.5, [route === "plant" ? "d" : "c"]: -i };
  if (withS) o.s = wantS(i);
  return o;
};
const want = JSON.stringify(route === "js_strings_only" ? Array.from({ length: n }, (_, i) => wantS(i)) : Array.from({ length: n }, (_, i) => ref(i)));
const check = (out: R[]) => out.length === n && JSON.stringify(out) === want;
let ok = check(run());
// Median and mean both: the median drops the rounds that paid for a garbage collection, which flatters routes that
// allocate more; the mean charges every round its share.
const times: number[] = []; const budget = performance.now() + 150;
while (times.length < 7 || (performance.now() < budget && times.length < 2000)) {
  const a = performance.now(); const out = run(); times.push(performance.now() - a);
  if (times.length === 1) ok &&= check(out);
}
const mean = times.reduce((x, y) => x + y, 0) / times.length * 1e6;
times.sort((x, y) => x - y);
const med = times[times.length >> 1]! * 1e6;
// Memory: live bytes per record while the caller holds the whole result (meaningful at 100k records). Read as JSC's
// live GC heap plus the external memory its cells report (`heapStats`, after a full collection): it gave 56 B per
// 3-number object both in a fresh process and after 200 batches of churn. `memoryUsage().current` is NOT usable here:
// it counts allocator blocks, which a heap grown by the timing loop reuses, so it read 0-10 B per record. What a kept
// subset retains (a `slice`d string pins its parent text) is measured by `retain.ts`, not here: this reading of a small
// kept set moved 1.6-5.6 KB per kept string with what ran before.
const live = () => { Bun.gc(true); const h = heapStats(); return h.heapSize + h.extraMemorySize; };
const m0 = live(); const held = run(); const m1 = live();
console.log(`${cell} | ${(med / n).toFixed(1)} ns per record | mean ${(mean / n).toFixed(1)} | ${(med / 1e3).toFixed(1)} µs per call | rounds ${times.length} | live B per record ${((m1 - m0) / n).toFixed(0)} | ok ${ok && held.length === n}`);
process.exit(0);
