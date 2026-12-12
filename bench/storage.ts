// Which JSC storage a number array gets, what changes it, and whether a napi read changes it.
// Why: copying a JS number array to a Float64Array costs 6-7x more from generic (Contiguous)
// storage than from packed (Int32/Double), and the values never show which one you have.
// Usage: bun storage.ts <dir> [objects-first] (dir holds the napi build of this crate)
const { describe } = require("bun:jsc");
const sh = (x: unknown) => describe(x).match(/ArrayWith\w+/)?.[0];
const mod = { exports: {} as any }; process.dlopen(mod, `${Bun.argv[2]}/target/release/libxfer.dylib`); const m = mod.exports;
// Array.from and .map keep one allocation profile per built-in: earlier object arrays decide later shapes.
if (Bun.argv[3] === "objects-first") for (let k = 0; k < 20; k++) { Array.from({ length: 10 }, () => ({})); [1, 2].map(x => ({ x })); }
const byFrom = Array.from({ length: 100 }, (_, i) => i), byMap = Array(100).fill(0).map((_, i) => i);
const byPush: number[] = []; for (let i = 0; i < 100; i++) byPush.push(i);
const t = (x: number[]) => { const q = performance.now(); for (let k = 0; k < 20000; k++) Float64Array.from(x); return `${((performance.now() - q) * 1e6 / 20000).toFixed(0)} ns`; };
for (const [n, a] of [["Array.from", byFrom], [".map", byMap], ["push loop", byPush]] as const) console.log(n.padEnd(10), sh(a), "Float64Array.from:", t(a));
for (const f of ["arr_sum", "arr_sum_has", "kind"]) { const a = byPush.slice(); m[f](a); console.log(`after napi ${f}:`, sh(a)); }
