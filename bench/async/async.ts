// Async completion routes between a Rust worker thread and JS, under Bun and Node.
// Usage: ROUTE=<name> MODE=<lat|thr|stress|batch> bun|node async.ts <dir>   (ROUTE=list prints the routes for this runtime)
// lat: 2000 sequential awaited calls. thr: 100 000 calls in flight at once. stress: 1 000 000 calls in waves of
// 100 000, each result checked once and only once, RSS before and after. batch: thr with jobs submitted 1000 per call.
const dir = process.argv[2]!;
const lib = `${dir}/target/release/libasyncx.dylib`;
const isBun = typeof Bun !== "undefined";
const mod = { exports: {} as any };
process.dlopen(mod as never, lib);
const m = mod.exports;
type Engine = { call(x: number): Promise<number>; many?(xs: Float64Array, ids: number[]): Promise<number>[] };
const pending = new Map<number, (r: number) => void>();
let nextId = 0, dup = 0;
// ASYNCX_RESULT: 0 number, 1 a 1 KB string, 2 an object {a, b, c}. Number-only routes build the value in JS:
// the string is decoded from Rust's bytes (one copy per job), the object is made from the number.
const kind = +(process.env.ASYNCX_RESULT ?? 0);
// Default (Node): decode the payload from an external view of Rust's bytes, as the Bun drain routes do with toArrayBuffer.
let payload: () => string = (() => { const dec = new TextDecoder("latin1"); let v: Uint8Array | undefined; return () => dec.decode(v ??= new Uint8Array(m.payloadView())); })();
const shape = (r: number): any => kind === 1 ? payload() : kind === 2 ? { a: r, b: r, c: r } : r;
const settle = (id: number, r: number) => { const f = pending.get(id); if (!f) { dup++; return; } pending.delete(id); f(shape(r)); };
const buf = new Float64Array(8192);

async function engines(): Promise<Record<string, () => Promise<Engine>>> {
  const e: Record<string, () => Promise<Engine>> = {};
  const napiDrain = () => { let n; do { n = m.drain(buf); for (let i = 0; i < n * 2; i += 2) settle(buf[i]!, buf[i + 1]!); } while (n * 2 === buf.length); };
  const viaQueue = (route: number, submit: (r: number, id: number, x: number) => void, batch?: (r: number, p: Float64Array, n: number) => void): Engine => ({
    call: x => { const id = nextId++; const p = new Promise<number>(r => pending.set(id, r)); submit(route, id, x); return p; },
    many: batch && ((xs, ids) => { const ps = ids.map(id => new Promise<number>(r => pending.set(id, r))); const pairs = new Float64Array(xs.length * 2); for (let i = 0; i < xs.length; i++) { pairs[2 * i] = ids[i]!; pairs[2 * i + 1] = xs[i]!; } batch(route, pairs, xs.length); return ps; }),
  });
  e["napi tsfn: promise per job"] = async () => { m.init(() => {}); return { call: x => m.promise(x) }; };
  e["napi async_work: promise per job"] = async () => ({ call: x => m.asyncWork(x) });
  e["napi tsfn doorbell + napi drain"] = async () => { m.init(napiDrain); return viaQueue(3, m.submit); };
  e["pipe doorbell + napi drain"] = async () => {
    const fd = m.pipe();
    if (isBun) (async () => { for await (const _ of Bun.file(fd).stream()) napiDrain(); })();
    // fs.createReadStream on a pipe fd blocks a thread-pool thread in read() and process.exit then hangs; net.Socket polls the fd.
    else { const sock = new (await import("node:net")).Socket({ fd, readable: true, writable: false }); sock.on("data", napiDrain); sock.unref(); }
    return viaQueue(4, m.submit);
  };
  e["poll with setImmediate + napi drain"] = async () => {
    let armed = false;
    const tick = () => { napiDrain(); if (pending.size) setImmediate(tick); else armed = false; };
    const q = viaQueue(5, m.submit);
    return { call: x => { const p = q.call(x); if (!armed) { armed = true; setImmediate(tick); } return p; } };
  };
  if (!isBun) return e;
  const { dlopen, JSCallback } = await import("bun:ffi");
  const { toArrayBuffer } = await import("bun:ffi");
  const f = dlopen(lib, {
    payload_ptr: { args: [], returns: "ptr" },
    submit: { args: ["u32", "f64", "f64"], returns: "void" }, submit_batch: { args: ["u32", "buffer", "u32"], returns: "void" },
    drain: { args: ["buffer", "u32"], returns: "u32" }, set_cb: { args: ["function"], returns: "void" }, set_bell: { args: ["function"], returns: "void" },
    pipe_open: { args: [], returns: "i32" },
  }).symbols as any;
  { const dec = new TextDecoder("latin1"), p = f.payload_ptr(); payload = () => dec.decode(new Uint8Array(toArrayBuffer(p, 0, 1024))); }
  const ffiDrain = () => { let n; do { n = f.drain(buf, buf.length); for (let i = 0; i < n * 2; i += 2) settle(buf[i]!, buf[i + 1]!); } while (n * 2 === buf.length); };
  e["FFI threadsafe JSCallback per job"] = async () => { f.set_cb(new JSCallback((id: number, r: number) => settle(id, r), { args: ["f64", "f64"], returns: "void", threadsafe: true })); return viaQueue(0, f.submit, f.submit_batch); };
  e["FFI threadsafe JSCallback doorbell + FFI drain"] = async () => { f.set_bell(new JSCallback(ffiDrain, { args: [], returns: "void", threadsafe: true })); return viaQueue(1, f.submit, f.submit_batch); };
  e["napi tsfn doorbell + FFI drain"] = async () => { m.init(ffiDrain); return viaQueue(3, f.submit, f.submit_batch); };
  e["pipe doorbell + FFI drain"] = async () => { const fd = f.pipe_open(); (async () => { for await (const _ of Bun.file(fd).stream()) ffiDrain(); })(); return viaQueue(4, f.submit, f.submit_batch); };
  e["poll with setImmediate + FFI drain"] = async () => {
    let armed = false;
    const tick = () => { ffiDrain(); if (pending.size) setImmediate(tick); else armed = false; };
    const q = viaQueue(5, f.submit, f.submit_batch);
    const arm = () => { if (!armed) { armed = true; setImmediate(tick); } };
    return { call: x => { const p = q.call(x); arm(); return p; }, many: (xs, ids) => { const ps = q.many!(xs, ids); arm(); return ps; } };
  };
  e["waiter Worker (blocking FFI wait) + Atomics.waitAsync + FFI drain"] = async () => {
    const sab = new SharedArrayBuffer(4), flag = new Int32Array(sab);
    const w = new Worker(URL.createObjectURL(new Blob([`import { dlopen } from "bun:ffi";
      const f = dlopen(${JSON.stringify(lib)}, { wait_done: { args: [], returns: "f64" } }).symbols;
      self.onmessage = e => { const flag = new Int32Array(e.data); for (;;) { f.wait_done(); Atomics.store(flag, 0, 1); Atomics.notify(flag, 0); } };`], { type: "application/typescript" })));
    w.postMessage(sab); w.unref();
    (async () => { for (;;) { await Atomics.waitAsync(flag, 0, 0).value; Atomics.store(flag, 0, 0); ffiDrain(); } })();
    return viaQueue(6, f.submit, f.submit_batch);
  };
  e["spinning Rust worker: FFI threadsafe JSCallback doorbell + FFI drain"] = async () => { if (!process.env.ASYNCX_SPIN) throw new Error("run with ASYNCX_SPIN=1"); f.set_bell(new JSCallback(ffiDrain, { args: [], returns: "void", threadsafe: true })); return viaQueue(1, f.submit, f.submit_batch); };
  e["Worker running the call synchronously, postMessage"] = async () => {
    const w = new Worker(URL.createObjectURL(new Blob([`import { dlopen } from "bun:ffi";
      const f = dlopen(${JSON.stringify(lib)}, { work_sync: { args: ["f64"], returns: "f64" } }).symbols;
      self.onmessage = e => postMessage([e.data[0], f.work_sync(e.data[1])]);`], { type: "application/typescript" })));
    w.onmessage = (ev: MessageEvent) => settle(ev.data[0], ev.data[1]);
    return { call: x => { const id = nextId++; const p = new Promise<number>(r => pending.set(id, r)); w.postMessage([id, x]); return p; } };
  };
  return e;
}

const all = await engines();
const route = process.env.ROUTE!, mode = process.env.MODE ?? "lat";
if (route === "list") { console.log(JSON.stringify(Object.keys(all))); process.exit(0); }
const eng = await all[route]!();
// Hold the process open ourselves: no route here is allowed to keep it alive.
const keep = setInterval(() => {}, 1 << 30);
const out: Record<string, unknown> = { route, mode, runtime: isBun ? `bun ${Bun.version}` : `node ${process.version}` };
const check = (r: any, x: number) => kind === 1 ? typeof r === "string" && r.length === 1024 : kind === 2 ? r.a === x + 1 && r.c === x + 1 : r === x + 1;
let wrong = 0;
if (mode === "lat") {
  for (let i = 0; i < 200; i++) await eng.call(i);
  const t: number[] = [];
  for (let i = 0; i < 2000; i++) { const a = performance.now(); if (!check(await eng.call(i), i)) wrong++; t.push(performance.now() - a); }
  t.sort((a, b) => a - b);
  out.p50_us = +(t[1000]! * 1e3).toFixed(2); out.p99_us = +(t[1980]! * 1e3).toFixed(2);
} else {
  const N = mode === "stress" ? 1_000_000 : 100_000, wave = 100_000;
  if (mode === "stress") { await eng.call(0); (globalThis as any).gc?.(); }
  const rss0 = process.memoryUsage().rss;
  const a = performance.now();
  let got = 0;
  for (let base = 0; base < N; base += wave) {
    let ps: Promise<number>[];
    if (mode === "batch") {
      if (!eng.many) { console.log(JSON.stringify({ ...out, skipped: "no batch submit on this route" })); process.exit(0); }
      ps = [];
      for (let c = 0; c < wave; c += 1000) { const xs = new Float64Array(1000).map((_, i) => base + c + i); const ids = Array.from({ length: 1000 }, () => nextId++); ps.push(...eng.many(xs, ids)); }
    } else ps = Array.from({ length: wave }, (_, i) => eng.call(base + i));
    const rs = await Promise.all(ps);
    for (let i = 0; i < rs.length; i++) { got++; if (!check(rs[i]!, base + i)) wrong++; }
  }
  const ms = performance.now() - a;
  out.ops = N; out.ns_per_op = +((ms * 1e6) / N).toFixed(0); out.mops_s = +(N / ms / 1e3).toFixed(2);
  out.received = got; out.rss_growth_mb = +((process.memoryUsage().rss - rss0) / 1048576).toFixed(1);
}
out.wrong = wrong; out.duplicates = dup; out.left_pending = pending.size;
console.log(JSON.stringify(out));
clearInterval(keep);
process.exit(0);
