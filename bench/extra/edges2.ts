// What bun:ffi does with inputs its docs describe but the timing harness never feeds it.
// Each case prints its observed outcome; nothing here is timed. Usage: bun edges2.ts <dir>
import { dlopen, ptr, JSCallback, CFunction, linkSymbols, toArrayBuffer, read, CString } from "bun:ffi";
const lib = `${Bun.argv[2]!}/target/release/libxfer2.dylib`;
const t = (a: string[], r: string) => ({ args: a, returns: r });
const f = dlopen(lib, { first_byte: t(["buffer", "buffer_length"], "i32"), keep: t(["buffer"], "void"), kept_byte: t(["usize"], "u32"), nop_addr: t([], "ptr"), nop: t([], "void"), text: t(["usize"], "ptr") } as never).symbols as any;
const fp = dlopen(lib, { first_byte: t(["ptr", "usize"], "i32") } as never).symbols as any;
// A returned Error is labelled as returned: ptr() on an empty view returns a TypeError instead of throwing.
const show = (name: string, run: () => unknown) => { let out: string; try { const v = run(); out = v instanceof Error ? `returns ${v.name} (not thrown): ${v.message.slice(0, 70)}` : String(v); } catch (e) { out = `throws ${(e as Error).name}: ${(e as Error).message.slice(0, 90)}`; } console.log(`${name} | ${out}`); };
// buffer argument kinds
const u = new Uint8Array([9, 8, 7]);
show("buffer: DataView over [9,8,7]", () => f.first_byte(new DataView(u.buffer), new DataView(u.buffer)));
show("buffer: subarray(1) of [9,8,7]", () => { const s = u.subarray(1); return f.first_byte(s, s); });
show("buffer: SharedArrayBuffer-backed Uint8Array", () => { const s = new Uint8Array(new SharedArrayBuffer(4)); s[0] = 5; return f.first_byte(s, s); });
show("buffer: plain ArrayBuffer (not a view)", () => { const b = new Uint8Array([4]).buffer; return f.first_byte(b, b); });
show("buffer: detached by transfer()", () => { const b = new Uint8Array([3]); b.buffer.transfer(); return f.first_byte(b, b); });
show("buffer: zero-length Uint8Array", () => { const z = new Uint8Array(0); return f.first_byte(z, z); });
show("buffer: resizable buffer grown after the view", () => { const ab = new ArrayBuffer(2, { maxByteLength: 8 }); const v = new Uint8Array(ab); v[0] = 6; ab.resize(8); return `${f.first_byte(v, v)} (view length now ${v.length})`; });
show("ptr arg given a Uint8Array (auto-conversion)", () => fp.first_byte(u, 3));
show("ptr arg given a BigInt address", () => fp.first_byte(BigInt(ptr(u)), 3));
show("ptr(): detached buffer", () => { const b = new Uint8Array([1]); b.buffer.transfer(); return ptr(b); });
show("ptr(u, 2) against ptr(u.subarray(2))", () => `${ptr(u, 2) - ptr(u)} / ${ptr(u.subarray(2)) - ptr(u)}`);
show("ptr(): zero-length Uint8Array", () => ptr(new Uint8Array(0)));
// Pointer stability across GC for a small typed array Rust keeps
const small = new Uint8Array(16); small[3] = 42; const p0 = ptr(small); f.keep(small);
const junk: unknown[] = []; for (let i = 0; i < 200000; i++) junk.push(new Uint8Array(16), { i }); junk.length = 0; Bun.gc(true); Bun.gc(true);
small[3] = 77;
show("small (16 B) typed array: ptr() equal after 400k allocations + 2 full GCs", () => ptr(small) === p0);
show("small typed array: Rust reads the byte JS wrote after GC through its kept pointer (want 77)", () => f.kept_byte(3));
// toArrayBuffer without a length, read.* on 64-bit, CString forms
const tp = f.text(5);
show("toArrayBuffer(p) with no length on 'aaaaa\\0'", () => toArrayBuffer(tp).byteLength);
show("CString(p) / CString(p, 1) / CString(p, 0, 3)", () => `${new CString(tp)} / ${new CString(tp, 1)} / ${new CString(tp, 0, 3)}`);
show("read.i64 / read.u64 / read.ptr return types", () => `${typeof read.i64(tp, 0)} / ${typeof read.u64(tp, 0)} / ${typeof read.ptr(tp, 0)}`);
show("read.u8 at offset beyond a JS-known length (no bounds)", () => read.u8(tp, 5));
// CFunction / linkSymbols built from a raw address
const addr = f.nop_addr();
show("CFunction from nop_addr()", () => { const c = new CFunction({ args: [], returns: "void", ptr: addr }); c(); return "called"; });
show("linkSymbols from nop_addr()", () => { const l = linkSymbols({ x: { args: [], returns: "void", ptr: addr } } as never); (l.symbols as any).x(); return "called"; });
show("dlopen symbol exposes .ptr", () => typeof (f.nop as any).ptr);
// JSCallback memory: created and dropped without close(), against closed
const rss = () => process.memoryUsage().rss;
for (const mode of ["closed", "not closed"]) {
  Bun.gc(true); const a = rss(); const keepRefs: JSCallback[] = [];
  for (let i = 0; i < 20000; i++) { const cb = new JSCallback(() => {}, { args: [], returns: "void" }); if (mode === "closed") cb.close(); else keepRefs.push(cb); }
  keepRefs.length = 0; Bun.gc(true); Bun.gc(true);
  console.log(`20000 JSCallbacks ${mode}, then dropped and GC'd | RSS +${((rss() - a) / 1024 / 1024).toFixed(1)} MB`);
}
