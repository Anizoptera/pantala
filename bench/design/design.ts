// Probes for "Designing the API" in native-boundary.md. Every cell runs in its own fresh process (this script spawns
// itself with CELL set), so one cell's garbage and JIT state never reach another. All times are printed with units.
// Usage: bun design.ts <dir>   (dir = a build of this crate: cargo rustc --release --lib)
import { dlopen, JSCallback, ptr } from "bun:ffi";
const dir = Bun.argv[2]!, lib = `${dir}/target/release/libdesignx.dylib`;
const cell = process.env.CELL;

if (!cell) {
  const cells = [
    "handle:ptr", "handle:slab", "handle:locked", "handle:stale",
    ...[1_000_000, 100_000, 10_000, 1_000, 100].map(c => `chunk:${c}`),
    ...[1, 64, 1024, 16384].map(c => `cancel:${c}`),
    "dlopen", "dual:ffi-first", "dual:napi-first", "uv:ok", "uv:stub",
  ];
  const t0 = performance.now();
  for (const c of cells) {
    const p = Bun.spawnSync(["bun", import.meta.path, dir], { env: { ...process.env, CELL: c } });
    const out = p.stdout.toString().trim(), err = p.stderr.toString().trim();
    console.log(p.exitCode === 0 ? out : `${c} | FAILED exit ${p.exitCode}: ${err.slice(-300)}`);
  }
  console.log(`study wall time ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(0);
}

const [kind, arg] = cell.split(":") as [string, string | undefined];

if (kind === "dlopen") {
  // Two capability modules each open the same library for their own symbols: is the second open free?
  const a = performance.now(); dlopen(lib, { ptr_get: { args: ["ptr"], returns: "f64" } }); const b = performance.now();
  dlopen(lib, { slab_get: { args: ["f64"], returns: "f64" } }); const c = performance.now();
  console.log(`dlopen | first ${((b - a) * 1e3).toFixed(1)} µs | second, same library ${((c - b) * 1e3).toFixed(1)} µs`);
  process.exit(0);
}

if (kind === "uv") {
  // libuv on POSIX Bun: uv_hrtime is a polyfill; uv_loop_alive is a crash stub. Expected: uv:ok prints, uv:stub ends
  // the process (the driver then shows FAILED with the exit code and Bun's crash report) and never prints its last line.
  const m = { exports: {} }; process.dlopen(m, lib);
  const u = dlopen(lib, { uvok: { args: [], returns: "f64" }, uvstub: { args: [], returns: "f64" } }).symbols;
  if (arg === "ok") console.log(`uv:ok | uv_hrtime returned ${u.uvok() > 0 ? "a positive time" : "0"}`);
  else { try { u.uvstub(); } catch (e) { console.log(`uv:stub | threw ${e}`); } console.log("uv:stub | process survived the stub call"); }
  process.exit(0);
}

if (kind === "dual") {
  // One file opened by bun:ffi and by process.dlopen in one process: does a static written through one route read back
  // through the other? Both load orders, both write directions.
  const loadFfi = () => dlopen(lib, { shared_set: { args: ["f64"], returns: "void" }, shared_get: { args: [], returns: "f64" } }).symbols;
  const loadNapi = () => { const m = { exports: {} as { get(): number; set(v: number): void } }; process.dlopen(m, lib); return m.exports; };
  const [ffi, napi] = arg === "ffi-first" ? (() => { const a = loadFfi(); return [a, loadNapi()] as const; })() : (() => { const b = loadNapi(); return [loadFfi(), b] as const; })();
  ffi.shared_set(42); const napiSees = napi.get();
  napi.set(7); const ffiSees = ffi.shared_get();
  console.log(`dual:${arg} | ffi wrote 42, napi read ${napiSees} | napi wrote 7, ffi read ${ffiSees} | shared ${napiSees === 42 && ffiSees === 7}`);
  process.exit(0);
}

const f = dlopen(lib, {
  ptr_new: { args: ["f64"], returns: "ptr" }, ptr_get: { args: ["ptr"], returns: "f64" },
  slab_new: { args: ["f64"], returns: "f64" }, slab_get: { args: ["f64"], returns: "f64" }, slab_close: { args: ["f64"], returns: "i32" },
  locked_new: { args: ["f64"], returns: "f64" }, locked_get: { args: ["f64"], returns: "f64" },
  set_bell: { args: ["function"], returns: "void" }, cancel: { args: [], returns: "void" },
  run: { args: ["ptr", "u32", "u32", "u32", "u32"], returns: "void" },
}).symbols;

if (kind === "handle") {
  if (arg === "stale") {
    const h = f.slab_new(7), before = f.slab_get(h), closed = f.slab_close(h), after = f.slab_get(h), again = f.slab_close(h);
    console.log(`handle:stale | get before close ${before} | close returned ${closed} | get after close ${after} | second close returned ${again}`);
    process.exit(0);
  }
  // The caller's act: a method on a JS object that holds its handle, called on many live objects.
  const make = { ptr: f.ptr_new, slab: f.slab_new, locked: f.locked_new }[arg as "ptr" | "slab" | "locked"];
  const get = { ptr: f.ptr_get, slab: f.slab_get, locked: f.locked_get }[arg as "ptr" | "slab" | "locked"] as (h: number) => number;
  class Thing { constructor(readonly h: number) {} get() { return get(this.h); } }
  const things = Array.from({ length: 64 }, (_, i) => new Thing(make(i) as number));
  const N = 4_000_000, rounds: number[] = [];
  let sum = 0;
  for (let r = 0; r < 5; r++) {
    const a = performance.now();
    for (let i = 0; i < N; i++) sum += things[i & 63]!.get();
    rounds.push((performance.now() - a) * 1e6 / N);
  }
  rounds.sort((x, y) => x - y);
  const expect = N * 5 * 31.5; // mean of 0..63 is 31.5, each round sums N values
  console.log(`handle:${arg} | ${rounds[2]!.toFixed(2)} ns per call (rounds ${rounds[0]!.toFixed(2)}–${rounds[4]!.toFixed(2)}) | sum ok ${sum === expect}`);
  process.exit(0);
}

// Batches: a JS-owned output array, Rust rings bell(done, last) per chunk and at the end.
const keep = setInterval(() => {}, 1 << 30); // a threadsafe JSCallback does not hold Bun open (measured in the guide)
const n = kind === "chunk" ? 1_000_000 : 1_000_000;
const out = new Float64Array(n);
let resolveEnd!: (v: { done: number; at: number }) => void;
const end = new Promise<{ done: number; at: number }>(r => (resolveEnd = r));
let bells = 0, firstAt = 0;
const bell = new JSCallback((done: number, last: number) => {
  bells++;
  if (bells === 1) firstAt = performance.now();
  if (last === 1) resolveEnd({ done, at: performance.now() });
}, { args: ["f64", "f64"], returns: "void", threadsafe: true });
f.set_bell(bell.ptr);

if (kind === "chunk") {
  const chunk = Number(arg);
  const a = performance.now();
  f.run(ptr(out), n, chunk, 0, 1024);
  const r = await end;
  let wrong = 0; for (let k = 0; k < n; k++) if (out[k] !== k + 1) wrong++;
  const expectBells = Math.ceil(n / chunk);
  console.log(`chunk:${chunk} | total ${(r.at - a).toFixed(2)} ms | first result usable after ${(firstAt - a).toFixed(3)} ms | bells ${bells} (expected ${expectBells}) | wrong ${wrong}`);
} else {
  // Cancel: 1 µs per job, 1 000 000 jobs (about 1 s), cancelled 50 ms in; time from cancel() to the final bell.
  const check = Number(arg);
  f.run(ptr(out), n, n, 1000, check);
  await Bun.sleep(50);
  const c = performance.now(); f.cancel();
  const r = await end;
  console.log(`cancel:${check} | stop latency ${((r.at - c) * 1e3).toFixed(0)} µs | jobs run ${r.done} of ${n}`);
}
clearInterval(keep);
bell.close();
process.exit(0);
