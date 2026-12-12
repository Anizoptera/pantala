// Corner cases of the boundary, one per process. Usage: CASE=<name> bun edge.ts <dir>. Prints one JSON line;
// a crash shows as the process's exit signal in the driver.
import { dlopen, JSCallback, ptr } from "bun:ffi";
const dir = Bun.argv[2]!, lib = `${dir}/target/release/libasyncx.dylib`;
const S = {
  submit: { args: ["u32", "f64", "f64"], returns: "void" }, set_cb: { args: ["function"], returns: "void" },
  call_from_thread: { args: ["function"], returns: "void" }, call_here: { args: ["function", "u32"], returns: "f64" },
  hold: { args: ["ptr", "usize"], returns: "void" }, read_held: { args: [], returns: "f64" },
  panic_now: { args: [], returns: "f64" }, panic_caught: { args: [], returns: "f64" },
  store_later: { args: ["ptr", "u32"], returns: "void" }, static_addr: { args: [], returns: "f64" }, bump: { args: [], returns: "f64" },
  flood: { args: ["function", "u32"], returns: "void" }, work_sync: { args: ["f64"], returns: "f64" }, rust_pingpong: { args: ["u32"], returns: "f64" },
} as const;
const h = dlopen(lib, S as never), f = h.symbols as any;
const say = (o: object) => console.log(JSON.stringify({ case: Bun.env.CASE, ...o }));
const worker = (src: string) => new Worker(URL.createObjectURL(new Blob([`import { dlopen, JSCallback, ptr } from "bun:ffi";
  const f = dlopen(${JSON.stringify(lib)}, ${JSON.stringify(S)}).symbols; ${src}`], { type: "application/typescript" })));
const msg = (w: Worker) => new Promise<any>(r => { w.onmessage = e => r(e.data); });
switch (Bun.env.CASE) {
  case "floor-rust-pingpong": say({ ns_per_trip: f.rust_pingpong(100000) }); break;
  case "floor-setImmediate": { const n = 100000, a = performance.now(); for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); say({ ns_per_yield: (performance.now() - a) * 1e6 / n }); break; }
  case "same-lib-main-and-worker": {
    // dlopen of one path in two threads: one library instance, so Rust statics are shared.
    const w = worker(`postMessage([f.static_addr(), f.bump()]);`);
    const [addr, n] = await msg(w); say({ main_static: f.static_addr(), worker_static: addr, counter_after_worker: n, counter_after_main: f.bump() }); w.terminate(); break;
  }
  case "same-lib-concurrent-calls": {
    // Main and 4 workers hammer one shared atomic counter through the same library at once.
    const ws = Array.from({ length: 4 }, () => worker(`self.onmessage = () => { for (let i = 0; i < 1e6; i++) f.bump(); postMessage(0); };`));
    const done = ws.map(msg); ws.forEach(w => w.postMessage(0)); for (let i = 0; i < 1e6; i++) f.bump(); await Promise.all(done);
    say({ counter: f.bump() - 1, expected: 5e6 }); ws.forEach(w => w.terminate()); break;
  }
  case "napi-main-and-worker": {
    const m = { exports: {} as any }; process.dlopen(m as never, lib);
    const w = new Worker(URL.createObjectURL(new Blob([`const m = { exports: {} }; process.dlopen(m, ${JSON.stringify(lib)}); postMessage([m.exports.staticAddr(), m.exports.envAddr()]);`], { type: "application/typescript" })));
    const [wa, we] = await msg(w); say({ main_static: m.exports.staticAddr(), worker_static: wa, main_env: m.exports.envAddr(), worker_env: we }); w.terminate(); break;
  }
  case "plain-callback-from-rust-thread": { let hit = 0; const cb = new JSCallback(() => { hit++; }, { args: ["f64", "f64"], returns: "void" }); f.call_from_thread(cb); await Bun.sleep(100); say({ survived: true, callback_ran: hit }); break; }
  case "napi-env-from-rust-thread": { const m = { exports: {} as any }; process.dlopen(m as never, lib); say({ survived: true, napi_status: m.exports.napiFromThread() }); break; }
  case "callback-closed-while-in-use": { let n = 0; const cb = new JSCallback(() => { n++; }, { args: ["f64", "f64"], returns: "void", threadsafe: true }); f.flood(cb, 300); await Bun.sleep(50); cb.close(); await Bun.sleep(400); say({ survived: true, calls_seen: n }); break; }
  case "callback-dropped-then-gc": { let n = 0; (() => { const cb = new JSCallback(() => { n++; }, { args: ["f64", "f64"], returns: "void", threadsafe: true }); f.set_cb(cb.ptr); })(); Bun.gc(true); await Bun.sleep(50); Bun.gc(true); f.submit(0, 1, 1); await Bun.sleep(100); say({ survived: true, calls_seen: n }); break; }
  case "buffer-held-after-gc": {
    (() => { const b = new Uint8Array(1 << 20).fill(1); f.hold(ptr(b), b.length); })();
    const before = f.read_held(); for (let i = 0; i < 20; i++) { new Uint8Array(1 << 20).fill(7); Bun.gc(true); }
    say({ survived: true, sum_at_hold: 1 << 20, sum_before_gc: before, sum_after_gc: f.read_held() }); break;
  }
  case "buffer-transferred-while-held": {
    const b = new Uint8Array(1 << 16).fill(1); f.hold(ptr(b), b.length); const moved = structuredClone(b.buffer, { transfer: [b.buffer] });
    say({ survived: true, js_length_after_transfer: b.length, rust_reads: f.read_held(), new_owner_bytes: moved.byteLength }); break;
  }
  case "js-throws-in-callback": { const cb = new JSCallback(() => { throw new Error("boom"); }, { args: ["f64", "f64"], returns: "f64" }); let caught = "none"; try { f.call_here(cb, 1); } catch (e) { caught = String(e); } say({ survived: true, caught }); break; }
  case "rust-panic-uncaught": say({ result: f.panic_now() }); break;
  case "rust-panic-caught": say({ survived: true, result: f.panic_caught() }); break;
  case "reentrant-callback": { const cb = new JSCallback((i: number) => f.work_sync(i), { args: ["f64", "f64"], returns: "f64" }); say({ sum: f.call_here(cb, 1000), expected: 500500 }); break; }
  case "exit-during-flood": { const cb = new JSCallback(() => {}, { args: ["f64", "f64"], returns: "void", threadsafe: true }); f.flood(cb, 2000); await Bun.sleep(50); say({ exiting: true }); process.exit(0); }
  case "terminate-worker-during-flood": {
    const w = worker(`const cb = new JSCallback(() => {}, { args: ["f64", "f64"], returns: "void", threadsafe: true }); f.flood(cb, 2000); postMessage(0);`);
    await msg(w); await Bun.sleep(50); w.terminate(); await Bun.sleep(500); say({ survived: true }); break;
  }
  case "lib-close-during-thread": {
    // The only handle closed while a Rust thread still runs the library's code and calls JS.
    let n = 0; const cb = new JSCallback(() => { n++; }, { args: ["f64", "f64"], returns: "void", threadsafe: true });
    f.flood(cb, 300); await Bun.sleep(50); h.close(); const at = n; await Bun.sleep(400); say({ survived: true, calls_at_close: at, calls_after: n - at }); break;
  }
  case "call-after-close": { h.close(); let r: unknown; try { r = f.bump(); } catch (e) { r = String(e); } say({ survived: true, result: r }); break; }
  case "worker-closes-its-handle": {
    // A Worker opens the same path, calls, closes its own handle; the main thread keeps calling through its handle.
    const w = worker(`const g = dlopen(${JSON.stringify(lib)}, { bump: { args: [], returns: "f64" } }); const v = g.symbols.bump(); g.close(); postMessage(v);`);
    const v = await msg(w); w.terminate(); say({ survived: true, worker_saw: v, main_after: f.bump() }); break;
  }
  case "return-types": {
    const t = (returns: string) => typeof (dlopen(lib, { payload_ptr: { args: [], returns } } as never).symbols as any).payload_ptr();
    say({ usize: t("usize"), ptr: t("ptr"), u64_fast: t("u64_fast"), i64: t("i64") }); break;
  }
  case "atomics-wait-native-store": {
    const sab = new SharedArrayBuffer(4), i32 = new Int32Array(sab);
    f.store_later(ptr(i32), 50); const a = performance.now(); const r = await Atomics.waitAsync(i32, 0, 0, 500).value;
    say({ waitAsync: r, waited_ms: Math.round(performance.now() - a), value: i32[0] }); break;
  }
}
