// Lifecycle probes. Usage: CASE=<name> bun|node life.ts <dir>. Prints what happened; the driver reads exit codes.
const dir = process.argv[2]!, lib = `${dir}/target/release/libasyncx.dylib`;
const mod = { exports: {} as any }; process.dlopen(mod as never, lib); const m = mod.exports;
const c = process.env.CASE!;
// Each job sleeps nothing; the question is whether the process waits for its completion with nothing else alive.
if (c === "tsfn-unref") { m.init(() => {}); m.promise(1).then((r: number) => console.log("resolved", r)); }
if (c === "tsfn-ref") { m.init(() => {}); m.ref(1); m.promise(1).then((r: number) => { console.log("resolved", r); m.ref(0); }); }
if (c === "async-work") { m.asyncWork(1).then((r: number) => console.log("resolved", r)); }
if (c === "jscallback-threadsafe") {
  const { dlopen, JSCallback } = await import("bun:ffi");
  const f = dlopen(lib, { submit: { args: ["u32", "f64", "f64"], returns: "void" }, set_cb: { args: ["function"], returns: "void" } }).symbols as any;
  const cb = new JSCallback((id: number, r: number) => { console.log("resolved", r); }, { args: ["f64", "f64"], returns: "void", threadsafe: true });
  f.set_cb(cb); f.submit(0, 0, 1);
}
if (c === "jscallback-closed-while-in-use") {
  const { dlopen, JSCallback } = await import("bun:ffi");
  const f = dlopen(lib, { submit: { args: ["u32", "f64", "f64"], returns: "void" }, set_cb: { args: ["function"], returns: "void" } }).symbols as any;
  let n = 0;
  const cb = new JSCallback(() => { n++; }, { args: ["f64", "f64"], returns: "void", threadsafe: true });
  f.set_cb(cb); for (let i = 0; i < 100000; i++) f.submit(0, i, i);
  cb.close();
  await Bun.sleep(300); console.log("survived; callbacks run", n);
}
console.log("main done");
