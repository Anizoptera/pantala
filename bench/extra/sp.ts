// Spread-argument FFI calls: the spread itself, or the array built per call?
import { dlopen } from "bun:ffi";
const f = dlopen(`${Bun.argv[2]}/target/release/libxfer2.dylib`, { f20: { args: Array(20).fill("f64"), returns: "f64" }, args8: { args: Array(8).fill("f64"), returns: "f64" } } as never).symbols as any;
const pre20 = Array(20).fill(1), pre8 = Array(8).fill(1);
const tm = (name: string, fn: () => number) => { for (let i = 0; i < 1e5; i++) fn(); const r = [0, 0, 0].map(() => { const t = performance.now(); for (let i = 0; i < 2e6; i++) fn(); return ((performance.now() - t) * 1e6 / 2e6).toFixed(1); }); console.log(`${name}: ${r.join(" / ")} ns`); };
tm("20 literal args", () => f.f20(1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1));
tm("20 args spread from a prebuilt array", () => f.f20(...pre20));
tm("20 args spread from Array(20).fill(1) each call", () => f.f20(...Array(20).fill(1)));
tm("20 args via fn.apply(null, prebuilt)", () => f.f20.apply(null, pre20));
tm("8 literal args", () => f.args8(1,1,1,1,1,1,1,1));
tm("8 args spread from a prebuilt array", () => f.args8(...pre8));
