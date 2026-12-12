// Routes the first matrix left out, timed one cell per fresh process (run.ts). Usage: bun x2.ts <dir>
import { dlopen, toArrayBuffer, ptr, read, JSCallback, CFunction, linkSymbols, CString } from "bun:ffi";
const lib = `${Bun.argv[2]!}/target/release/libxfer2.dylib`;
const t = (a: string[], r: string) => ({ args: a, returns: r });
const f = dlopen(lib, {
  id_i8: t(["i8"], "i8"), id_u8: t(["u8"], "u8"), id_i16: t(["i16"], "i16"), id_u16: t(["u16"], "u16"), id_u32: t(["u32"], "u32"),
  id_u64: t(["u64"], "u64"), id_f32: t(["f32"], "f32"), id_char: t(["char"], "char"), nop: t([], "void"),
  args8: t(Array(8).fill("f64"), "f64"),
  sum_len: { ...t(["buffer", "usize"], "f64"), }, sum_bl: t(["buffer", "buffer_length"], "f64"), sum_ptr: t(["ptr", "usize"], "f64"),
  give: t(["usize"], "ptr"), dealloc_ptr: t([], "ptr"), freed: t([], "f64"), lend: t(["usize"], "ptr"), into: t(["buffer", "usize"], "void"),
  out_struct: t(["buffer"], "void"), out_struct_p: t(["ptr"], "void"),
  call_n: t(["function", "u32"], "void"),
  mtext: t(["usize"], "ptr"), u32_in: t(["u32"], "f64"), ident: t(["f64"], "f64"), count_call: t(["f64"], "f64"),
  f20: t(Array(20).fill("f64"), "f64"), i20: t(Array(20).fill("i32"), "i32"),
  text: t(["usize"], "ptr"), nop_addr: t([], "ptr"),
  f1: t(["f64"], "f64"), f2: t(Array(2).fill("f64"), "f64"), f3: t(Array(3).fill("f64"), "f64"), f5: t(Array(5).fill("f64"), "f64"),
  f9: t(Array(9).fill("f64"), "f64"), f10: t(Array(10).fill("f64"), "f64"), i8x: t(Array(8).fill("i32"), "i32"), i10: t(Array(10).fill("i32"), "i32"),
  m16: t([...Array(8).fill("f64"), ...Array(8).fill("i32")], "f64"),
  one_bool: t(["bool"], "i32"), one_i64: t(["i64"], "i64"), one_ptr: t(["ptr"], "i32"), one_buf: t(["buffer"], "i32"), one_cstr: t(["cstring"], "i32"),
  mix: t(["i32", "f64", "bool", "buffer", "usize", "cstring", "i64"], "f64"), mixp: t(["i32", "f64", "bool", "ptr", "u64_fast", "ptr", "i64_fast"], "f64"),
  packed10: t(["ptr"], "f64"), packed10b: t(["buffer"], "f64"),
} as never).symbols as any;
const u64f = dlopen(lib, { id_u64: t(["u64_fast"], "u64_fast"), one_i64: t(["i64_fast"], "i64_fast") } as never).symbols as any;
const cells: { group: string; row: string; route: string; run: () => unknown; t: number[]; n: number }[] = [];
const bad: string[] = [];
const add = (group: string, row: string, route: string, run: () => unknown, ok: (r: unknown) => boolean) => {
  let r: unknown; try { r = run(); } catch (e) { bad.push(`${group}/${row}/${route}: throws ${String(e).slice(0, 80)}`); return; }
  if (!ok(r)) { bad.push(`${group}/${row}/${route}: wrong answer ${String(r).slice(0, 40)}`); return; }
  cells.push({ group, row, route, run, t: [], n: 1 });
};
// 1. Remaining scalar types and call shapes
add("scalar", "i8", "dlopen", () => f.id_i8(-5), r => r === -4);
add("scalar", "u8", "dlopen", () => f.id_u8(200), r => r === 201);
add("scalar", "i16", "dlopen", () => f.id_i16(-300), r => r === -299);
add("scalar", "u16", "dlopen", () => f.id_u16(60000), r => r === 60001);
add("scalar", "u32", "dlopen", () => f.id_u32(4e9), r => r === 4e9 + 1);
add("scalar", "u64", "dlopen u64 (BigInt)", () => f.id_u64(2n ** 63n), r => r === 2n ** 63n + 1n);
add("scalar", "u64", "dlopen u64_fast (number when it fits)", () => u64f.id_u64(41), r => r === 42);
add("scalar", "f32", "dlopen", () => f.id_f32(1.5), r => r === 2.5);
add("scalar", "char", "dlopen", () => f.id_char(64), r => r === 65);
add("scalar", "no args, void", "dlopen", () => f.nop(), r => r === undefined);
add("scalar", "8 × f64 args", "dlopen", () => f.args8(1, 2, 3, 4, 5, 6, 7, 8), r => r === 36);
// 2. Byte input: how the pointer and length cross
for (const n of [1024, 1 << 20]) {
  const b = new Uint8Array(n).map((_, i) => i), want = b.reduce((s, x) => s + x, 0), p = ptr(b), row = `${n} B`;
  add("bytes in", row, "buffer + length as usize", () => f.sum_len(b, n), r => r === want);
  add("bytes in", row, "buffer + buffer_length", () => f.sum_bl(b, b), r => r === want);
  add("bytes in", row, "ptr(b) each call + usize", () => f.sum_ptr(ptr(b), n), r => r === want);
  add("bytes in", row, "ptr taken once + usize", () => f.sum_ptr(p, n), r => r === want);
}
// 3. Byte output: who owns the memory
const dealloc = f.dealloc_ptr();
for (const n of [1024, 1 << 20]) {
  const want = (n / 256) * (255 * 256 / 2), row = `${n} B`, keep = new Uint8Array(n);
  const s = (a: ArrayBuffer | Uint8Array) => { const u = a instanceof Uint8Array ? a : new Uint8Array(a); let x = 0; for (let i = 0; i < u.length; i += 1) x += u[i]!; return x; };
  add("bytes out", row, "Rust gives ownership: toArrayBuffer + deallocator", () => s(toArrayBuffer(f.give(n), 0, n, n as never, dealloc)), r => r === want);
  add("bytes out", row, "Rust lends: toArrayBuffer view (read before next call)", () => s(toArrayBuffer(f.lend(n), 0, n)), r => r === want);
  add("bytes out", row, "Rust lends: toArrayBuffer().slice() copy", () => s(toArrayBuffer(f.lend(n), 0, n).slice(0)), r => r === want);
  add("bytes out", row, "Rust writes into a reused JS buffer", () => { f.into(keep, n); return s(keep); }, r => r === want);
  add("bytes out", row, "Rust writes into a new JS buffer", () => { const u = new Uint8Array(n); f.into(u, n); return s(u); }, r => r === want);
}
// 4. Fixed-shape struct out: how JS reads the fields
const sb = new ArrayBuffer(40), dv = new DataView(sb), f64v = new Float64Array(sb, 0, 4), u8v = new Uint8Array(sb, 32, 4), sp = ptr(new Uint8Array(sb));
const wantS = 64 + 100 + 1e6 + 4096 + 2;
add("struct out", "4 f64 + 4 u8", "DataView getters", () => { f.out_struct(dv); return dv.getFloat64(0, true) + dv.getFloat64(8, true) + dv.getFloat64(16, true) + dv.getFloat64(24, true) + dv.getUint8(32) + dv.getUint8(33) + dv.getUint8(34) + dv.getUint8(35); }, r => r === wantS);
add("struct out", "4 f64 + 4 u8", "Float64Array + Uint8Array views", () => { f.out_struct(dv); return f64v[0]! + f64v[1]! + f64v[2]! + f64v[3]! + u8v[0]! + u8v[1]! + u8v[2]! + u8v[3]!; }, r => r === wantS);
add("struct out", "4 f64 + 4 u8", "ptr arg + read.f64/read.u8", () => { f.out_struct_p(sp); return read.f64(sp, 0) + read.f64(sp, 8) + read.f64(sp, 16) + read.f64(sp, 24) + read.u8(sp, 32) + read.u8(sp, 33) + read.u8(sp, 34) + read.u8(sp, 35); }, r => r === wantS);
// 5. Callbacks: cost per native → JS call (1000 calls per cell run)
let hits = 0;
const cb = new JSCallback((x: number) => { hits += x; return true; }, { args: ["f64"], returns: "bool" });
add("callback", "1000 calls from Rust, same thread", "JSCallback object", () => { hits = 0; f.call_n(cb, 1000); return hits; }, r => r === 499500);
add("callback", "1000 calls from Rust, same thread", "JSCallback .ptr", () => { hits = 0; f.call_n(cb.ptr, 1000); return hits; }, r => r === 499500);
// 6. Argument combinations (arity, mixed types, many arguments against one packed buffer)
add("arity f64", "0 args", "dlopen", () => f.nop(), r => r === undefined);
add("arity f64", "1 arg", "dlopen", () => f.f1(1), r => r === 1);
add("arity f64", "2 args", "dlopen", () => f.f2(1, 2), r => r === 3);
add("arity f64", "3 args", "dlopen", () => f.f3(1, 2, 3), r => r === 6);
add("arity f64", "5 args", "dlopen", () => f.f5(1, 2, 3, 4, 5), r => r === 15);
add("arity f64", "8 args", "dlopen", () => f.args8(1, 2, 3, 4, 5, 6, 7, 8), r => r === 36);
add("arity f64", "9 args (9th on the stack)", "dlopen", () => f.f9(1, 2, 3, 4, 5, 6, 7, 8, 9), r => r === 45);
add("arity f64", "10 args", "dlopen", () => f.f10(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), r => r === 55);
add("arity i32", "8 args", "dlopen", () => f.i8x(1, 2, 3, 4, 5, 6, 7, 8), r => r === 36);
add("arity i32", "10 args (2 on the stack)", "dlopen", () => f.i10(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), r => r === 55);
add("arity mixed", "8 f64 + 8 i32 (16 args, all in registers)", "dlopen", () => f.m16(1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4, 5, 6, 7, 8), r => r === 72);
const one = new Uint8Array([7, 0]), oneP = ptr(one), cs = new Uint8Array([104, 105, 0]), csP = ptr(cs);
add("one arg by type", "bool", "dlopen", () => f.one_bool(true), r => r === 1);
add("one arg by type", "i64 (BigInt in)", "dlopen i64", () => f.one_i64(5n), r => r === 6n);
add("one arg by type", "i64 (BigInt 2^53 in)", "dlopen i64", () => f.one_i64(2n ** 53n), r => r === 2n ** 53n + 1n);
add("one arg by type", "i64 (BigInt 2^31 in)", "dlopen i64", () => f.one_i64(2n ** 31n), r => r === 2n ** 31n + 1n);
add("one arg by type", "i64 (BigInt -5 in)", "dlopen i64", () => f.one_i64(-5n), r => r === -4n);
add("one arg by type", "i64 (number 2^40 in)", "dlopen i64_fast", () => u64f.one_i64(2 ** 40), r => r === 2 ** 40 + 1);
add("one arg by type", "i64 (number in)", "dlopen i64_fast", () => u64f.one_i64(5), r => r === 6);
add("one arg by type", "pointer", "ptr taken once", () => f.one_ptr(oneP), r => r === 7);
add("one arg by type", "pointer", "buffer (Uint8Array)", () => f.one_buf(one), r => r === 7);
add("one arg by type", "C string", "cstring from a JS string", () => f.one_cstr("hi"), r => r === 2);
add("one arg by type", "C string", "ptr to NUL-ended bytes taken once", () => f.one_ptr(csP), r => r === 104);
add("mixed 7 args", "i32 f64 bool bytes len cstring i64", "convenient types (buffer, cstring, BigInt i64)", () => f.mix(1, 2, true, one, 2, "hi", 3n), r => r === 1 + 2 + 1 + 7 + 2 + 2 + 3);
add("mixed 7 args", "i32 f64 bool bytes len cstring i64", "fast types (ptr once, u64_fast, ptr once, i64_fast)", () => f.mixp(1, 2, true, oneP, 2, csP, 3), r => r === 18);
const pk = new Float64Array(10).fill(1), pkP = ptr(pk);
add("10 f64 values", "sum", "10 arguments", () => f.f10(1, 1, 1, 1, 1, 1, 1, 1, 1, 1), r => r === 10);
add("10 f64 values", "sum", "one Float64Array, ptr taken once, JS writes fields", () => { for (let i = 0; i < 10; i++) pk[i] = 1; return f.packed10(pkP); }, r => r === 10);
add("10 f64 values", "sum", "one Float64Array passed as buffer, JS writes fields", () => { for (let i = 0; i < 10; i++) pk[i] = 1; return f.packed10b(pk); }, r => r === 10);
// 7. Docs-described routes: reading a fresh pointer, text from a pointer, calls through CFunction/linkSymbols
const lp = f.lend(32), lpWant = 0 + 1 + 2 + 3;
add("fresh pointer, 4 u8 reads", "32 B Rust lends", "read.u8 x4", () => { const q = f.lend(32); return read.u8(q, 0) + read.u8(q, 1) + read.u8(q, 2) + read.u8(q, 3); }, r => r === lpWant);
add("fresh pointer, 4 u8 reads", "32 B Rust lends", "new DataView(toArrayBuffer) + getUint8 x4", () => { const d = new DataView(toArrayBuffer(f.lend(32), 0, 32)); return d.getUint8(0) + d.getUint8(1) + d.getUint8(2) + d.getUint8(3); }, r => r === lpWant);
add("fresh pointer, 4 u8 reads", "32 B Rust lends", "new Uint8Array(toArrayBuffer) x4", () => { const d = new Uint8Array(toArrayBuffer(f.lend(32), 0, 32)); return d[0]! + d[1]! + d[2]! + d[3]!; }, r => r === lpWant);
add("fresh pointer, 1 f64 read", "32 B Rust lends", "read.f64", () => read.f64(f.lend(32), 0), r => typeof r === "number");
add("fresh pointer, 1 f64 read", "32 B Rust lends", "new Float64Array(toArrayBuffer)[0]", () => new Float64Array(toArrayBuffer(f.lend(32), 0, 32))[0], r => typeof r === "number");
const dec = new TextDecoder(), tcs = dlopen(lib, { text: t(["usize"], "cstring") } as never).symbols as any;
for (const n of [16, 1024, 65536]) {
  const want = "a".repeat(n), row = `${n} ASCII bytes`;
  add("text out from a pointer", row, "returns cstring", () => tcs.text(n), r => r === want);
  add("text out from a pointer", row, "ptr + new CString(p) (finds the NUL)", () => new CString(f.text(n)), r => r === want);
  add("text out from a pointer", row, "ptr + new CString(p, 0, n)", () => new CString(f.text(n), 0, n), r => r === want);
  add("text out from a pointer", row, "ptr + TextDecoder over toArrayBuffer(p, 0, n)", () => dec.decode(new Uint8Array(toArrayBuffer(f.text(n), 0, n))), r => r === want);
}
const na = f.nop_addr(), cfn = new CFunction({ args: [], returns: "void", ptr: na }), lsy = (linkSymbols({ x: { args: [], returns: "void", ptr: na } } as never).symbols as any).x;
add("call route, no args", "nop", "dlopen symbol", () => f.nop(), r => r === undefined);
add("call route, no args", "nop", "CFunction from an address", () => cfn(), r => r === undefined);
add("call route, no args", "nop", "linkSymbols from an address", () => lsy(), r => r === undefined);
// 8. Remaining open cells: mixed text, u32 alone, 20 arguments, a function with an atomic against a pure one
const mcs = dlopen(lib, { mtext: t(["usize"], "cstring") } as never).symbols as any, mdec = new TextDecoder();
for (const n of [16, 1024, 65536]) {
  const want = mdec.decode(new Uint8Array(toArrayBuffer(f.mtext(n), 0, n))), row = `${n} B, "hello wörld " repeated`;
  add("mixed text out", row, "returns cstring", () => mcs.mtext(n), r => r === want);
  add("mixed text out", row, "new CString(p, 0, n)", () => new CString(f.mtext(n), 0, n), r => r === want);
  add("mixed text out", row, "TextDecoder over toArrayBuffer(p, 0, n)", () => mdec.decode(new Uint8Array(toArrayBuffer(f.mtext(n), 0, n))), r => r === want);
}
add("one arg by type", "u32 (returns f64)", "dlopen u32", () => f.u32_in(7), r => r === 7);
add("arity f64", "20 args", "dlopen", () => f.f20(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1), r => r === 20);
add("arity i32", "20 args", "dlopen", () => f.i20(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1), r => r === 20);
add("callee work", "f64 identity", "dlopen, pure function", () => f.ident(1), r => r === 1);
add("callee work", "f64 identity", "dlopen, function also does an atomic fetch_add", () => f.count_call(1), r => r === 1);
if (bad.length) console.error("ROUTES LEFT OUT:\n" + bad.join("\n"));
const only = Bun.env.CELL;
if (only === "count") { console.log(cells.length); process.exit(0); }
if (only !== undefined) cells.splice(0, cells.length, cells[+only]!);
for (const c of cells) { let n = 1; for (;;) { const a = performance.now(); for (let i = 0; i < n; i++) c.run(); if (performance.now() - a > 20) break; n *= 2; } c.n = n; }
for (let round = 0; round < 5; round++) for (const c of cells) { const a = performance.now(); for (let i = 0; i < c.n; i++) c.run(); c.t.push((performance.now() - a) * 1e6 / c.n); }
const c = cells[0]!; console.log(JSON.stringify({ group: c.group, row: c.row, route: c.route, t: c.t }));
