// CASE=napi-tsfn-in-static-two-envs: main and a Worker each call init(), which stores its threadsafe functions in
// process-wide statics, so the Worker's overwrite the main thread's. Then the main thread asks for a promise.
// CASE=slow-<route>: a 300 ms job with nothing else holding the process open.
const dir = process.argv[2]!, lib = `${dir}/target/release/libasyncx.dylib`;
const mod = { exports: {} as any }; process.dlopen(mod as never, lib); const m = mod.exports;
const c = process.env.CASE!;
if (c === "napi-tsfn-in-static-two-envs") {
  m.init(() => {});
  const w = new Worker(URL.createObjectURL(new Blob([`const m = { exports: {} }; process.dlopen(m, ${JSON.stringify(lib)}); m.exports.init(() => {}); postMessage(0); setInterval(() => {}, 1000);`], { type: "application/typescript" })));
  await new Promise(r => { w.onmessage = r; });
  const t = setTimeout(() => { console.log(JSON.stringify({ case: c, main_promise: "never resolved in 2 s" })); process.exit(0); }, 2000);
  const v = await m.promise(41); clearTimeout(t); console.log(JSON.stringify({ case: c, main_promise: v })); process.exit(0);
}
if (c === "slow-tsfn-unref") { m.init(() => {}); m.slowPromise(300).then((r: number) => console.log("resolved", r)); }
if (c === "slow-tsfn-ref") { m.init(() => {}); m.ref(1); m.slowPromise(300).then((r: number) => { console.log("resolved", r); m.ref(0); }); }
if (c === "slow-jscallback-threadsafe") {
  const { dlopen, JSCallback } = await import("bun:ffi");
  const f = dlopen(lib, { submit_slow: { args: ["u32"], returns: "void" }, set_cb: { args: ["function"], returns: "void" } }).symbols as any;
  f.set_cb(new JSCallback(() => console.log("resolved 1"), { args: ["f64", "f64"], returns: "void", threadsafe: true }));
  f.submit_slow(300);
}
console.log("main done");
