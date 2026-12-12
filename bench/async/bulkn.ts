// Bulk route over napi: the same array-in, array-out batches as bulk.ts, for Node (and Bun without bun:ffi).
// Usage: B=<batch size> node|bun bulkn.ts <dir>
const mod = { exports: {} as any }; process.dlopen(mod as never, `${process.argv[2]}/target/release/libasyncx.dylib`); const m = mod.exports;
const waiters = new Map<number, () => void>();
m.initBulk((tag: number) => { waiters.get(tag)!(); waiters.delete(tag); });
const B = +(process.env.B ?? 1000), N = B === 1 ? 2000 : 1_000_000;
const xs = new Float64Array(N).map((_, i) => i), out = new Float64Array(N);
const batch = (i: number) => new Promise<void>(r => { waiters.set(i, r); m.bulk(xs.subarray(i, i + Math.min(B, N - i)), out.subarray(i, i + Math.min(B, N - i)), i); });
const keep = setInterval(() => {}, 1 << 30);
for (let i = 0; i < 200; i++) await batch(0);
let res: object;
if (B === 1) { const t: number[] = []; for (let i = 0; i < N; i++) { const a = performance.now(); await batch(i); t.push(performance.now() - a); } t.sort((a, b) => a - b); res = { p50_us: +(t[N >> 1]! * 1e3).toFixed(2), p99_us: +(t[Math.floor(N * 0.99)]! * 1e3).toFixed(2) }; }
else { const a = performance.now(); const ps: Promise<void>[] = []; for (let i = 0; i < N; i += B) ps.push(batch(i)); await Promise.all(ps); res = { ns_per_job: +((performance.now() - a) * 1e6 / N).toFixed(2) }; }
let wrong = 0; if (B !== 1) for (let i = 0; i < N; i++) if (out[i] !== i + 1) wrong++;
console.log(JSON.stringify({ runtime: typeof Bun !== "undefined" ? "bun" : "node", B, ...res, wrong }));
clearInterval(keep);
// The bulk threadsafe function is referenced and never released here, so it would hold the process open forever.
process.exit(0);
