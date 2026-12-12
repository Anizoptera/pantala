// Per-arity cost around the cliff, one process per arity, f64 args all 1.
import { dlopen } from "bun:ffi";
const n = +Bun.argv[3]!;
const f = dlopen(`${Bun.argv[2]}/target/release/libxfer2.dylib`, { [n === 20 ? "f20" : `g${n}`]: { args: Array(n).fill("f64"), returns: "f64" } } as never).symbols as any;
const fn = f[n === 20 ? "f20" : `g${n}`]; const a = Array(n).fill(1);
if (fn(...a) !== n) throw new Error("wrong");
const run = (k: number) => { let s = 0; const t = performance.now(); for (let i = 0; i < k; i++) s += n === 15 ? fn(1,1,1,1,1,1,1,1,1,1,1,1,1,1,1) : n === 16 ? fn(1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1) : n === 17 ? fn(1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1) : n === 18 ? fn(1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1) : n === 19 ? fn(1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1) : fn(1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1); return (performance.now() - t) * 1e6 / k; };
run(1e5); const r = [run(2e6), run(2e6), run(2e6)].map(x => x.toFixed(1));
console.log(`${n} f64 args: ${r.join(" / ")} ns per call`);
