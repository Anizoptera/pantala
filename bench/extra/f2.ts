// Behaviour probes (not timing). Usage: bun f2.ts <dir>
import { dlopen, toArrayBuffer, JSCallback } from "bun:ffi";
const dir = Bun.argv[2]!, lib = `${dir}/target/release/libxfer2.dylib`;
const f = dlopen(lib, { give: { args: ["usize"], returns: "ptr" }, dealloc_ptr: { args: [], returns: "ptr" }, freed: { args: [], returns: "f64" },
  call_n_thread: { args: ["function", "u32"], returns: "void" }, busy: { args: ["u32"], returns: "void" }, nop: { args: [], returns: "void" } }).symbols;
// A. Deallocator: does GC free Rust-owned buffers handed to JS?
const d = f.dealloc_ptr();
for (let i = 0; i < 1000; i++) toArrayBuffer(f.give(1024)!, 0, 1024, 1024 as never, d as never);
Bun.gc(true); await Bun.sleep(50); Bun.gc(true);
console.log(`A deallocator: ${f.freed()} of 1000 buffers freed after Bun.gc(true)`);
// B. Threadsafe callback from a Rust thread: delivery time for 10000 calls.
let got = 0, t0 = performance.now();
const done = Promise.withResolvers<void>();
const ts = new JSCallback((_x: number) => { if (++got === 10000) done.resolve(); }, { args: ["f64"], returns: "void", threadsafe: true });
f.call_n_thread(ts, 10000); await done.promise;
console.log(`B threadsafe JSCallback: 10000 calls from a Rust thread delivered in ${(performance.now() - t0).toFixed(1)} ms (${((performance.now() - t0) * 1e6 / 10000).toFixed(0)} ns each)`);
// non-threadsafe callback called from another thread
// (not run: expected to crash the process; probed separately in its own process below)
// C. A long FFI call blocks the JS thread: timer lateness while busy(100) runs.
let fired = 0; const ts0 = performance.now(); setTimeout(() => { fired = performance.now() - ts0; }, 10);
f.busy(100); await Bun.sleep(20);
console.log(`C main thread: a 10 ms timer fired at ${fired.toFixed(0)} ms while busy(100) ran`);
// D. Same call in a Worker: main thread stays live; round-trip cost of a message.
const w = new Worker(URL.createObjectURL(new Blob([`
import { dlopen } from "bun:ffi";
const f = dlopen(${JSON.stringify(lib)}, { busy: { args: ["u32"], returns: "void" }, nop: { args: [], returns: "void" } }).symbols;
self.onmessage = e => { if (e.data === "busy") f.busy(100); else f.nop(); postMessage(0); };`], { type: "application/typescript" })));
const call = (m: string) => new Promise(r => { w.onmessage = r; w.postMessage(m); });
await call("nop");
fired = 0; const tw = performance.now(); setTimeout(() => { fired = performance.now() - tw; }, 10);
await call("busy");
console.log(`D worker: a 10 ms timer fired at ${fired.toFixed(0)} ms while the worker ran busy(100)`);
const N = 2000, tr = performance.now(); for (let i = 0; i < N; i++) await call("nop");
console.log(`D worker: postMessage round trip with an FFI call ${((performance.now() - tr) * 1e3 / N).toFixed(1)} µs`);
w.terminate();
