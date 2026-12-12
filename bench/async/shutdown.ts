// Tests the two untested steps of the termination design, one case per process. Usage: CASE=<drain|handshake> bun|node shutdown.ts <dir>
// drain: a SIGTERM listener cancels a running native bulk batch and AWAITS its completion before exiting, the async graceful step the
//   guide prescribes; run with ASYNCX_BULK_SLEEP_MS=300 so the batch is still running when the signal lands. Prints done and wall ms.
// handshake (Bun): a Worker's Rust thread floods its threadsafe JSCallback; main asks the worker to stop, the worker stops AND JOINS the
//   thread (flood_stop), closes the callback and acknowledges, and only then main terminates it. The no-handshake version segfaulted 10 of 10.
const dir = process.argv[2]!, lib = `${dir}/target/release/libasyncx.dylib`;
const say = (o: object) => console.log(JSON.stringify({ case: process.env.CASE, rt: typeof Bun !== "undefined" ? "bun" : "node", ...o }));
if (process.env.CASE === "drain") {
  const mod = { exports: {} as any }; process.dlopen(mod as never, lib); const m = mod.exports;
  let settle: (done: number) => void = () => {};
  const completed = new Promise<number>(r => { settle = r; });
  m.initBulk((_tag: number, done: number) => settle(done));
  const N = 10_000_000, xs = new Float64Array(N), out = new Float64Array(N);
  process.on("SIGTERM", async () => {
    const a = performance.now(); m.cancel(1);
    // Freeze guard only: 10x the 300 ms the batch sleeps before it starts writing.
    const done = await Promise.race([completed, new Promise<string>(r => setTimeout(() => r("TIMEOUT"), 3000))]);
    say({ completion: done, waited_ms: Math.round(performance.now() - a) }); process.exit(0);
  });
  m.bulk(xs, out, 1); setTimeout(() => process.kill(process.pid, "SIGTERM"), 50);
} else if (process.env.CASE === "napi-handshake" || process.env.CASE === "napi-noshake") {
  // A Worker that owns a napi bulk batch (sleeping ASYNCX_BULK_SLEEP_MS before it writes). handshake: main asks it to
  // stop; it cancels, AWAITS the batch's completion, replies; only then main terminates it. noshake: main terminates
  // while the batch is still running, so the batch later writes into the worker's arrays and calls its threadsafe
  // function after the worker's env is gone.
  const shake = process.env.CASE === "napi-handshake";
  const w = new Worker(URL.createObjectURL(new Blob([`
    const mod = { exports: {} }; process.dlopen(mod, ${JSON.stringify(lib)}); const m = mod.exports;
    let settle = () => {}; const completed = new Promise(r => { settle = r; });
    m.initBulk((_tag, done) => settle(done));
    const xs = new Float64Array(1000000), out = new Float64Array(1000000);
    m.bulk(xs, out, 1); postMessage("running");
    onmessage = async () => { m.cancel(1); const done = await completed; postMessage("stopped " + done); };`], { type: "application/javascript" })));
  const next = () => new Promise<string>(r => { w.onmessage = e => r(e.data); });
  await next(); await Bun.sleep(50);
  let reply = "none"; if (shake) { w.postMessage("stop"); reply = await next(); }
  w.terminate(); await Bun.sleep(700);
  say({ reply, survived: true });
} else {
  const { dlopen, JSCallback } = await import("bun:ffi");
  const S = { flood_until_stopped: { args: ["function"], returns: "void" }, flood_stop: { args: [], returns: "void" } } as const;
  const w = new Worker(URL.createObjectURL(new Blob([`import { dlopen, JSCallback } from "bun:ffi";
    const f = dlopen(${JSON.stringify(lib)}, ${JSON.stringify(S)}).symbols;
    const cb = new JSCallback(() => {}, { args: ["f64", "f64"], returns: "void", threadsafe: true });
    f.flood_until_stopped(cb); postMessage("flooding");
    onmessage = () => { f.flood_stop(); cb.close(); postMessage("stopped"); };`], { type: "application/typescript" })));
  const next = () => new Promise<string>(r => { w.onmessage = e => r(e.data); });
  await next(); await Bun.sleep(50); w.postMessage("stop"); await next(); w.terminate(); await Bun.sleep(300);
  say({ survived: true }); void dlopen; void JSCallback;
}
