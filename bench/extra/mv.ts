// Does JSC move typed-array storage that Rust holds a pointer to? 1000 arrays, 1-256 B, pointers taken by `buffer`.
import { dlopen, ptr } from "bun:ffi";
const f = dlopen(`${Bun.argv[2]}/target/release/libxfer2.dylib`, { keep_many: { args: ["buffer"], returns: "void" }, kept_many_byte: { args: ["usize"], returns: "u32" }, kept_many_addr: { args: ["usize"], returns: "f64" } } as never).symbols as any;
const arrs: Uint8Array[] = [];
for (let i = 0; i < 1000; i++) { const a = new Uint8Array(1 + (i % 256)); a[0] = 1; arrs.push(a); f.keep_many(a); }
let junk: unknown[] = [];
for (let round = 0; round < 20; round++) { for (let i = 0; i < 200000; i++) junk.push(new Uint8Array(1 + (i % 64)), { i }, "s" + i); junk = []; Bun.gc(true); }
let moved = 0, stale = 0;
for (let i = 0; i < 1000; i++) { arrs[i]![0] = 2; if (f.kept_many_byte(i) !== 2) stale++; if (ptr(arrs[i]!) !== f.kept_many_addr(i)) moved++; }
console.log(`1000 arrays after 20 rounds of 600k allocations + full GC: Rust read a stale byte ${stale} times; ptr() differs from the kept address ${moved} times`);
