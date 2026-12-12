// Bulk async route: JS hands Rust an input array and an output array it keeps referenced; Rust fills the output
// and rings one doorbell per batch. No promise, map entry or drain per job. Usage: B=<batch size> bun bulk.ts <dir>
import { dlopen, JSCallback, ptr } from "bun:ffi";
const f = dlopen(`${Bun.argv[2]}/target/release/libasyncx.dylib`, { submit_bulk: { args: ["ptr", "ptr", "u32", "f64"], returns: "void" }, set_bulk_bell: { args: ["function"], returns: "void" } }).symbols as any;
const waiters = new Map<number, () => void>();
f.set_bulk_bell(new JSCallback((tag: number) => { waiters.get(tag)!(); waiters.delete(tag); }, { args: ["f64"], returns: "void", threadsafe: true }));
const B = +(process.env.B ?? 1000), N = B === 1 ? 2000 : 1_000_000;
const xs = new Float64Array(N).map((_, i) => i), out = new Float64Array(N);
const px = ptr(xs), po = ptr(out);
const batch = (i: number) => new Promise<void>(r => { waiters.set(i, r); f.submit_bulk(px + i * 8, po + i * 8, Math.min(B, N - i), i); });
for (let i = 0; i < 200; i++) await batch(0); // warm-up
const keep = setInterval(() => {}, 1 << 30);
let res: object;
if (B === 1) { const t: number[] = []; for (let i = 0; i < N; i++) { const a = performance.now(); await batch(i); t.push(performance.now() - a); } t.sort((a, b) => a - b); res = { p50_us: +(t[N >> 1]! * 1e3).toFixed(2), p99_us: +(t[Math.floor(N * 0.99)]! * 1e3).toFixed(2) }; }
else { const a = performance.now(); const ps: Promise<void>[] = []; for (let i = 0; i < N; i += B) ps.push(batch(i)); await Promise.all(ps); res = { ns_per_job: +((performance.now() - a) * 1e6 / N).toFixed(2) }; }
let wrong = 0; for (let i = 0; i < (B === 1 ? N : N); i++) if (B !== 1 && out[i] !== i + 1) wrong++;
console.log(JSON.stringify({ B, N, ...res, wrong }));
clearInterval(keep);
