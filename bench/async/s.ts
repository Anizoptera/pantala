// CASE=strings-bytes|strings-bytes-lazy|strings-built: 100 batches × 1000 strings of 1 KB, ns per string.
// CASE=cancel: one 10 000 000-job batch cancelled right after submit; must complete exactly once, with a prefix done.
// CASE=terminate: a Worker submits a bulk batch (worker delayed 200 ms by ASYNCX_BULK_SLEEP_MS) and is terminated.
const dir = process.argv[2]!, lib = `${dir}/target/release/libasyncx.dylib`;
const mod = { exports: {} as any }; process.dlopen(mod as never, lib); const m = mod.exports;
const c = process.env.CASE!, keep = setInterval(() => {}, 1 << 30);
const say = (o: object) => { console.log(JSON.stringify({ case: c, runtime: typeof Bun !== "undefined" ? "bun" : "node", ...o })); clearInterval(keep); process.exit(0); };
if (c.startsWith("strings")) {
  const waiters = new Map<number, (a: any) => void>(); let total = 0, bad = 0;
  m.initStrings((tag: number, arr: string[] | undefined) => { waiters.get(tag)!(arr); waiters.delete(tag); });
  const n = 1000, batches = 100, dec = new TextDecoder("latin1");
  const run = async (i: number) => {
    if (c === "strings-built") { const arr: string[] = await new Promise(r => { waiters.set(i, r); m.strings(n, null, null, i); }); for (const s of arr) { total++; if (s.length !== 1024) bad++; } return; }
    const bytes = new Uint8Array(n * 1024), offs = new Uint32Array(n);
    await new Promise(r => { waiters.set(i, r); m.strings(n, bytes, offs, i); });
    if (c === "strings-bytes-lazy") { total += n; if (offs[n - 1] !== n * 1024) bad++; return; }
    let start = 0; for (let k = 0; k < n; k++) { const s = dec.decode(bytes.subarray(start, offs[k])); start = offs[k]!; total++; if (s.length !== 1024) bad++; }
  };
  for (let i = 0; i < 5; i++) await run(1e6 + i);
  total = 0; const a = performance.now(); await Promise.all(Array.from({ length: batches }, (_, i) => run(i)));
  say({ ns_per_string: +((performance.now() - a) * 1e6 / (n * batches)).toFixed(1), total, bad });
}
if (c === "cancel") {
  const N = 10_000_000, xs = new Float64Array(N).map((_, i) => i), out = new Float64Array(N); let bells = 0, done = -1;
  m.initBulk((_tag: number, d: number) => { bells++; done = d; });
  m.cancel(0); m.bulk(xs, out, 0); m.cancel(1);
  await new Promise(r => setTimeout(r, 500)); m.cancel(0);
  let prefixOk = true; for (let i = 0; i < done; i++) if (out[i] !== i + 1) { prefixOk = false; break; }
  say({ bells, done, of: N, done_is_prefix_correct: prefixOk, untouched_after_done: done < N ? out[done] === 0 : null });
}
if (c === "terminate") {
  const w = new (await import("node:worker_threads")).Worker(`const { parentPort } = require("node:worker_threads"); const m = { exports: {} }; process.dlopen(m, ${JSON.stringify(lib)});
    m.exports.initBulk(() => parentPort.postMessage("bell")); const xs = new Float64Array(1e6), out = new Float64Array(1e6); m.exports.bulk(xs, out, 1); parentPort.postMessage("submitted");`, { eval: true });
  let bell = false; await new Promise(r => w.on("message", (x: string) => { if (x === "bell") bell = true; else r(0); }));
  await new Promise(r => setTimeout(r, 20)); await w.terminate(); await new Promise(r => setTimeout(r, 600));
  say({ survived: true, bell_before_terminate: bell });
}
