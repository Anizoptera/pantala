// Does a small typed array's memory move under GC after ptr()? JSC keeps small typed arrays inside the GC heap,
// so a pointer taken once and used later by an async writer would go stale if it moved.
import { ptr, dlopen } from "bun:ffi";
const f = dlopen(`${Bun.argv[2]}/target/release/libasyncx.dylib`, { hold: { args: ["ptr", "usize"], returns: "void" }, read_held: { args: [], returns: "f64" } }).symbols as any;
const out: Record<string, unknown> = {};
for (const n of [8, 64, 1024, 1 << 20]) {
  const keep: Uint8Array[] = [];
  const a = new Uint8Array(n).fill(3); const p0 = ptr(a); f.hold(p0, n);
  for (let i = 0; i < 50; i++) { for (let j = 0; j < 2000; j++) keep.push(new Uint8Array(n)); if (keep.length > 20000) keep.length = 0; Bun.gc(true); }
  a.fill(5); // JS writes through its own (possibly moved) storage; Rust reads through the old pointer
  out[`${n} B`] = { pointer_same: ptr(a) === p0, rust_sees_js_write: f.read_held() === 5 * n };
}
console.log(JSON.stringify(out));
