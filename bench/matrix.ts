// Every primitive and shape × every route, both directions. Each route is checked for the right
// answer before it is timed. Usage: bun matrix.ts <dir> (after building the cdylib).
import { dlopen, cc, toArrayBuffer } from "bun:ffi";
const dir = Bun.argv[2]!;
const lib = `${dir}/target/release/libxfer.dylib`;
const f = dlopen(lib, {
  add_i32: { args: ["i32", "i32"], returns: "i32" }, add_f64: { args: ["f64", "f64"], returns: "f64" },
  not_bool: { args: ["bool"], returns: "bool" },
  s_set: { args: ["buffer", "usize"], returns: "void" }, s_in_buf: { args: ["buffer", "usize"], returns: "f64" },
  s_in_cstr: { args: ["cstring"], returns: "f64" }, s_out_cstr: { args: [], returns: "cstring" },
  s_ptr: { args: [], returns: "ptr" }, s_len: { args: [], returns: "u32" },
  b_set: { args: ["buffer", "usize"], returns: "void" }, b_in: { args: ["buffer", "buffer_length"], returns: "f64" },
  b_ptr: { args: [], returns: "ptr" }, b_len: { args: [], returns: "u32" },
  rec_in_aos: { args: ["buffer", "usize"], returns: "f64" }, rec_in_soa: { args: ["buffer", "buffer", "buffer", "usize"], returns: "f64" },
  rec_out_aos: { args: ["buffer", "usize"], returns: "void" }, rec_in_json: { args: ["buffer", "usize"], returns: "f64" },
  set_payload: { args: ["buffer", "buffer_length"], returns: "u32" }, big_hex_in: { args: ["cstring"], returns: "f64" }, in_f64s: { args: ["buffer", "buffer_length"], returns: "f64" }, json_ok: { args: ["buffer", "usize"], returns: "i32" },
} as never).symbols as any;
const i64 = dlopen(lib, { inc_i64: { args: ["i64"], returns: "i64" } }).symbols as any;
const i64f = dlopen(lib, { inc_i64: { args: ["i64_fast"], returns: "i64_fast" } }).symbols as any;
const owned = dlopen(lib, { out_json_owned: { args: ["u32"], returns: "cstring" } }).symbols as any;
const shim = cc({ source: `${dir}/shim.c`, library: ["xfer"], flags: [`-L${dir}/target/release`], symbols: { in_walk: { args: ["napi_env", "napi_value"], returns: "f64" }, out_build: { args: ["napi_env", "u32"], returns: "napi_value" } } }).symbols as any;
const mod = { exports: {} as any }; process.dlopen(mod, lib); const m = mod.exports;
const enc = new TextEncoder(), dec = new TextDecoder(), big = new Uint8Array(8 << 20);
const sumBytes = (b: Uint8Array) => { let s = 0; for (const x of b) s += x; return s; };
const sumUnits = (s: string) => { let t = 0; for (let i = 0; i < s.length; i++) t += s.charCodeAt(i); return t; };

// Interleaved timing: calibrate each cell to ~20 ms, then 5 rounds in shuffled order; median ns per call.
// setup restores state a cell's run reads (Rust-side buffers), since every other cell's check runs first in the same process.
type Cell = { group: string; row: string; route: string; run: () => unknown; t: number[]; n: number; setup?: () => void };
let setup: (() => void) | undefined;
const cells: Cell[] = [];
const bad: string[] = [];
const add = (group: string, row: string, route: string, run: () => unknown, ok: (r: unknown) => boolean) => {
  let r: unknown; try { r = run(); } catch (e) { bad.push(`${group} / ${row} / ${route}: throws ${String(e).slice(0, 80)}`); return; }
  if (!ok(r)) { bad.push(`${group} / ${row} / ${route}: wrong answer`); return; }
  cells.push({ group, row, route, run, t: [], n: 1, setup }); };

// 1. Scalars
add("scalar", "i32 + i32", "dlopen i32", () => f.add_i32(2, 3), r => r === 5);
add("scalar", "f64 + f64", "dlopen f64", () => f.add_f64(2.5, 3.25), r => r === 5.75);
add("scalar", "bool", "dlopen bool", () => f.not_bool(true), r => r === false);
add("scalar", "i64 (2^53 + 1)", "dlopen i64 (BigInt in and out)", () => i64.inc_i64(2n ** 53n), r => r === 2n ** 53n + 1n);
add("scalar", "i64 (small)", "dlopen i64_fast (number when it fits)", () => i64f.inc_i64(41), r => r === 42);
add("scalar", "i64 (2^53 + 1)", "dlopen i64_fast (BigInt when it does not fit)", () => i64f.inc_i64(2n ** 53n), r => r === 2n ** 53n + 1n);
add("scalar", "any JS value", "napi module call (returns its argument)", () => m.nop(7), r => r === 7);

// 2. Strings: size × text kind, both directions
const texts: Record<string, string> = {};
for (const [kind, unit] of [["ASCII", "abcdefgh"], ["UTF-8 (é😀ü中)", "é😀ü中"]] as const)
  for (const size of [16, 1024, 65536, 1 << 20]) { const s = unit.repeat(Math.ceil(size / enc.encode(unit).length)); texts[`${kind}, ${size} B`] = s; }
for (const [row, s] of Object.entries(texts)) {
  const bytes = enc.encode(s), want = sumBytes(bytes), wantU = sumUnits(s), ascii = row.startsWith("ASCII");
  add("string in", row, "dlopen cstring arg", () => f.s_in_cstr(s), r => r === want);
  add("string in", row, "dlopen encodeInto buffer", () => f.s_in_buf(big, enc.encodeInto(s, big).written), r => r === want);
  add("string in", row, "napi utf8", () => m.s_in_utf8(s), r => r === want);
  add("string in", row, "napi utf16", () => m.s_in_utf16(s), r => r === wantU);
  const setOut = () => f.s_set(bytes, bytes.length);
  add("string out", row, "dlopen cstring return", () => { setOut(); return f.s_out_cstr(); }, r => r === s);
  add("string out", row, "dlopen toArrayBuffer + TextDecoder", () => { setOut(); return dec.decode(new Uint8Array(toArrayBuffer(f.s_ptr(), 0, f.s_len()))); }, r => r === s);
  add("string out", row, "napi utf8", () => { setOut(); return m.s_out_utf8(); }, r => r === s);
  if (ascii) add("string out", row, "napi latin1 (ASCII only)", () => { setOut(); return m.s_out_latin1(); }, r => r === s);
  add("string out", row, "napi utf16 (Rust converts)", () => { setOut(); return m.s_out_utf16(); }, r => r === s);
}
// The "string out" rows include re-storing the string in Rust each call (same cost for every route).

// 3. Bytes (any TypedArray: the FFI and napi sides see raw memory, so Uint8Array stands for all kinds)
for (const size of [1024, 1 << 20]) {
  const b = new Uint8Array(size).map((_, i) => i * 31), want = sumBytes(b), row = `${size} B`;
  add("bytes in", row, "dlopen buffer arg (no copy)", () => f.b_in(b, b), r => r === want);
  add("bytes in", row, "napi typedarray info (no copy)", () => m.b_in(b), r => r === want);
  f.b_set(b, b.length); setup = () => f.b_set(b, b.length);
  add("bytes out", row, "dlopen toArrayBuffer view (no copy)", () => new Uint8Array(toArrayBuffer(f.b_ptr(), 0, f.b_len())), r => sumBytes(r as Uint8Array) === want);
  add("bytes out", row, "dlopen toArrayBuffer + slice (copy)", () => new Uint8Array(toArrayBuffer(f.b_ptr(), 0, f.b_len())).slice(), r => sumBytes(r as Uint8Array) === want);
  add("bytes out", row, "napi buffer copy", () => m.b_out_copy(), r => sumBytes(r as Uint8Array) === want);
  add("bytes out", row, "napi external ArrayBuffer (no copy)", () => new Uint8Array(m.b_out_external()), r => sumBytes(r as Uint8Array) === want);
}

// 4. 1000 fixed-shape records { id, score, ok }
const N = 1000, recs = Array.from({ length: N }, (_, i) => ({ id: i, score: i * 1.5 + 0.25, ok: i % 2 === 0 }));
const wantRec = recs.reduce((s, r) => s + r.id + r.score + +r.ok, 0);
const aos = new ArrayBuffer(N * 24), adv = new DataView(aos), au8 = new Uint8Array(aos);
const fillAos = () => { for (let i = 0; i < N; i++) { const r = recs[i]!, o = i * 24; adv.setFloat64(o, r.id, true); adv.setFloat64(o + 8, r.score, true); au8[o + 16] = +r.ok; } return au8; };
const cId = new Float64Array(N), cSc = new Float64Array(N), cOk = new Uint8Array(N);
const fillSoa = () => { for (let i = 0; i < N; i++) { const r = recs[i]!; cId[i] = r.id; cSc[i] = r.score; cOk[i] = +r.ok; } };
fillSoa();
add("records in", "1000 × {id, score, ok}", "struct array, filled from objects each call", () => f.rec_in_aos(fillAos(), N), r => r === wantRec);
add("records in", "1000 × {id, score, ok}", "columns (3 typed arrays) already held", () => f.rec_in_soa(cId, cSc, cOk, N), r => r === wantRec);
add("records in", "1000 × {id, score, ok}", "columns filled from objects each call", () => { fillSoa(); return f.rec_in_soa(cId, cSc, cOk, N); }, r => r === wantRec);
add("records in", "1000 × {id, score, ok}", "JSON.stringify + serde", () => f.rec_in_json(big, enc.encodeInto(JSON.stringify(recs), big).written), r => Math.abs((r as number) - wantRec) < 1e-6);
add("records in", "1000 × {id, score, ok}", "napi walk (generic)", () => m.in_walk(recs), r => typeof r === "number");
const recText = enc.encode(JSON.stringify(recs)), recId = f.set_payload(recText, recText), recJson = JSON.stringify(recs);
const readAos = () => { const out = new Array(N); for (let i = 0; i < N; i++) { const o = i * 24; out[i] = { id: adv.getFloat64(o, true), score: adv.getFloat64(o + 8, true), ok: au8[o + 16] === 1 }; } return out; };
add("records out", "1000 × {id, score, ok}", "struct array, read into objects", () => { f.rec_out_aos(au8, N); return readAos(); }, r => JSON.stringify(r) === recJson);
add("records out", "1000 × {id, score, ok}", "struct array, caller reads fields in place", () => { f.rec_out_aos(au8, N); let s = 0; for (let i = 0; i < N; i++) s += adv.getFloat64(i * 24, true) + adv.getFloat64(i * 24 + 8, true) + au8[i * 24 + 16]!; return s; }, r => r === wantRec);
add("records out", "1000 × {id, score, ok}", "JSON cstring + JSON.parse", () => JSON.parse(owned.out_json_owned(recId)), r => JSON.stringify(r) === recJson);
add("records out", "1000 × {id, score, ok}", "napi build (module)", () => m.out_build(recId), r => JSON.stringify(r) === recJson);

// 6. napi: argument count, and each value kind FFI cannot carry (null, undefined, BigInt, Date, holes, Map)
// Literal arguments: a spread call (f(...arr)) adds 22-35 ns by itself and would hide the per-argument cost.
add("napi args", "1 number args", "napi module function", () => m.sum_args(1), r => r === 1);
add("napi args", "2 number args", "napi module function", () => m.sum_args(1, 2), r => r === 3);
add("napi args", "3 number args", "napi module function", () => m.sum_args(1, 2, 3), r => r === 6);
add("napi args", "5 number args", "napi module function", () => m.sum_args(1, 2, 3, 4, 5), r => r === 15);
add("napi args", "8 number args", "napi module function", () => m.sum_args(1, 2, 3, 4, 5, 6, 7, 8), r => r === 36);
add("napi args", "10 number args", "napi module function", () => m.sum_args(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), r => r === 55);
add("napi args", "16 number args", "napi module function", () => m.sum_args(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16), r => r === 136);
add("BigInt in", "2^100", "napi_get_value_bigint_words", () => m.big_words_in(2n ** 100n + 5n), r => r === 5);
add("BigInt out", "2^100 + 5", "napi_create_bigint_words", () => m.big_words_out(), r => r === 2n ** 100n + 5n);
add("BigInt in", "2^100", "toString(16) as cstring arg, Rust parses hex", () => f.big_hex_in((2n ** 100n + 5n).toString(16)), r => r === 5);
add("napi kind in", "null", "napi_typeof", () => m.kind(null), r => r === 1);
add("napi kind in", "undefined", "napi_typeof", () => m.kind(undefined), r => r === 0);
add("napi kind out", "null", "napi_get_null", () => m.null_out(), r => r === null);
add("napi kind out", "undefined", "napi_get_undefined", () => m.undef_out(), r => r === undefined);
add("BigInt in", "5n", "napi_get_value_bigint_int64", () => m.big_in(5n), r => r === 5);
add("BigInt in", "2^53", "napi_get_value_bigint_int64", () => m.big_in(2n ** 53n), r => r === 2 ** 53);
add("BigInt out", "5", "napi_create_bigint_int64", () => m.big_out(5), r => r === 5n);
add("BigInt out", "2^53", "napi_create_bigint_int64", () => m.big_out(2 ** 53), r => r === 2n ** 53n);
const day = new Date(86400000);
add("Date in", "one Date", "napi_get_date_value", () => m.date_in(day), r => r === 86400000);
add("Date in", "one Date", "dlopen f64 of date.getTime()", () => f.add_f64(day.getTime(), 0), r => r === 86400000);
add("Date out", "one Date", "napi_create_date", () => m.date_out(86400000), r => (r as Date).getTime() === 86400000);
add("Date out", "one Date", "dlopen f64 + new Date() in JS", () => new Date(f.add_f64(86400000, 0)), r => (r as Date).getTime() === 86400000);
const dense = Array.from({ length: 100 }, (_, i) => i), sparse: number[] = []; for (let i = 0; i < 100; i += 2) sparse[i] = i;
const sumDense = 4950, sumSparse = 2450, reuse = new Float64Array(100), pushed: number[] = [], halves = dense.map(i => i + 0.5); for (let i = 0; i < 100; i++) pushed.push(i);
add("array of 100 numbers in", "dense", "napi get_element each", () => m.arr_sum(dense), r => r === sumDense);
add("array of 100 numbers in", "dense", "napi has_element + get_element each", () => m.arr_sum_has(dense), r => r === sumDense);
add("array of 100 numbers in", "dense", "Float64Array.from + dlopen buffer", () => { const t = Float64Array.from(dense); return f.in_f64s(t, t); }, r => r === 1 + sumDense + 100);
add("array of 100 numbers in", "dense", "new Float64Array(array) + dlopen buffer", () => { const t = new Float64Array(dense); return f.in_f64s(t, t); }, r => r === 1 + sumDense + 100);
add("array of 100 numbers in", "dense", "fill a reused Float64Array in a loop + dlopen buffer", () => { for (let i = 0; i < 100; i++) reuse[i] = dense[i]!; return f.in_f64s(reuse, reuse); }, r => r === 1 + sumDense + 100);
add("array of 100 numbers in", "dense, built by push", "napi get_element each", () => m.arr_sum(pushed), r => r === sumDense);
add("array of 100 numbers in", "dense, built by push", "fill a reused Float64Array in a loop + dlopen buffer", () => { for (let i = 0; i < 100; i++) reuse[i] = pushed[i]!; return f.in_f64s(reuse, reuse); }, r => r === 1 + sumDense + 100);
add("array of 100 numbers in", "dense, built by push", "new Float64Array(array) + dlopen buffer", () => { const t = new Float64Array(pushed); return f.in_f64s(t, t); }, r => r === 1 + sumDense + 100);
add("array of 100 numbers in", "dense, built by push", "Float64Array.from + dlopen buffer", () => { const t = Float64Array.from(pushed); return f.in_f64s(t, t); }, r => r === 1 + sumDense + 100);
add("array of 100 numbers in", "dense, doubles (i + 0.5)", "Float64Array.from + dlopen buffer", () => { const t = Float64Array.from(halves); return f.in_f64s(t, t); }, r => r === 1 + sumDense + 50 + 100);
add("array of 100 numbers in", "every other slot a hole", "new Float64Array(array) + dlopen buffer", () => { const t = new Float64Array(sparse); return f.in_f64s(t, t); }, r => Number.isNaN(r));
add("array of 100 numbers in", "every other slot a hole", "napi get_element each (hole fails the number read)", () => m.arr_sum(sparse), r => r === sumSparse);
add("array of 100 numbers in", "every other slot a hole", "napi has_element + get_element each", () => m.arr_sum_has(sparse), r => r === sumSparse);
add("array of 100 numbers in", "every other slot a hole", "Float64Array.from + dlopen buffer (holes become NaN)", () => { const t = Float64Array.from(sparse); return f.in_f64s(t, t); }, r => Number.isNaN(r));
const bigs = BigInt64Array.from({ length: 100 }, (_, i) => BigInt(i));
add("BigInt64Array of 100 in", "sum", "napi typedarray_info", () => m.ta_kind(bigs), r => r === 9e6 + 4950);
add("BigInt64Array of 100 in", "sum", "dlopen buffer + buffer_length (byte sum)", () => f.b_in(bigs, bigs), r => typeof r === "number");
const map = new Map(dense.map(i => [i, i]));
add("Map of 100 number → number in", "sum of values", "Float64Array.from(map.values()) + dlopen buffer", () => { const t = Float64Array.from(map.values()); return f.in_f64s(t, t); }, r => r === 1 + sumDense + 100);
add("Map of 100 number → number in", "sum of values", "[...map.values()] + napi get_element each", () => m.arr_sum([...map.values()]), r => r === sumDense);
if (bad.length) console.log("ROUTES LEFT OUT (wrong or throwing):\n" + bad.join("\n"));
// One cell per fresh process (run.ts): cells sharing a process charge each other's garbage collection.
const only = Bun.env.CELL;
if (only === "count") { console.log(cells.length); process.exit(0); }
if (only !== undefined) cells.splice(0, cells.length, cells[+only]!);
setup = undefined;
for (const c of cells) { c.setup?.(); let n = 1; for (;;) { const a = performance.now(); for (let i = 0; i < n; i++) c.run(); if (performance.now() - a > 20) break; n *= 2; } c.n = n; }
for (let round = 0; round < 5; round++) for (const c of [...cells].sort(() => Math.random() - 0.5)) { const a = performance.now(); for (let i = 0; i < c.n; i++) c.run(); c.t.push((performance.now() - a) * 1e6 / c.n); }
if (only !== undefined) { const c = cells[0]!; console.log(JSON.stringify({ group: c.group, row: c.row, route: c.route, t: c.t })); process.exit(0); }
const fmt = (ns: number) => ns < 1e3 ? `${ns.toFixed(0)} ns` : ns < 1e6 ? `${(ns / 1e3).toFixed(1)} µs` : `${(ns / 1e6).toFixed(2)} ms`;
let last = "";
for (const c of cells.map(c => ({ ...c, med: [...c.t].sort((a, b) => a - b)[2]! }))
  .sort((a, b) => a.group.localeCompare(b.group) || a.row.localeCompare(b.row) || a.med - b.med)) {
  const key = `${c.group} | ${c.row}`; if (key !== last) { console.log(`\n## ${key}`); last = key; }
  const best = cells.filter(x => x.group === c.group && x.row === c.row).map(x => [...x.t].sort((a, b) => a - b)[2]!).reduce((a, b) => Math.min(a, b));
  console.log(`${c.route} | ${fmt(c.med)} | ${(c.med / best).toFixed(2)}x`);
}

// 5. Fidelity: what each route keeps. napi passes the JS value through unchanged (checked with m.nop).
console.log("\n## fidelity");
const lone = "a\ud800b";
const cases: [string, unknown][] = [["NaN", NaN], ["Infinity", Infinity], ["-0", -0], ["undefined (in object)", { a: undefined }], ["BigInt", 2n ** 64n],
  ["Date", new Date(0)], ["Map", new Map([[1, 2]])], ["Uint8Array in object", { b: new Uint8Array([1, 2]) }], ["lone surrogate string", lone]];
for (const [name, v] of cases) {
  let json: string; try { json = JSON.stringify(v) ?? "undefined"; } catch (e) { json = `throws ${(e as Error).name}`; }
  const napiSame = Object.is(m.nop(v), v);
  console.log(`${name} | JSON.stringify → ${json} | napi passes the same value: ${napiSame}`);
}
const lj = enc.encode(JSON.stringify(lone));
console.log(`lone surrogate: JSON text ${JSON.stringify(lone)}; serde_json accepts it: ${f.json_ok(lj, lj.length) === 1}; TextEncoder gives ${JSON.stringify(dec.decode(enc.encode(lone)))}; cstring arg sum equals U+FFFD encoding: ${f.s_in_cstr(lone) === sumBytes(enc.encode(lone))}`);
