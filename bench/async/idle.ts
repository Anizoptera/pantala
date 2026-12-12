// CPU time the process spends over 1 s after its last job, per worker kind.
import { dlopen, JSCallback } from "bun:ffi";
const f = dlopen(`${Bun.argv[2]}/target/release/libasyncx.dylib`, { submit: { args: ["u32", "f64", "f64"], returns: "void" }, set_bell: { args: ["function"], returns: "void" }, drain: { args: ["buffer", "u32"], returns: "u32" } }).symbols as any;
const b = new Float64Array(64); f.set_bell(new JSCallback(() => f.drain(b, 64), { args: [], returns: "void", threadsafe: true }));
f.submit(1, 0, 0); await Bun.sleep(20);
const c0 = process.cpuUsage(); await Bun.sleep(1000); const c = process.cpuUsage(c0);
console.log(JSON.stringify({ worker: process.env.ASYNCX_SPIN_US ? `spin ${process.env.ASYNCX_SPIN_US} µs then park` : process.env.ASYNCX_SPIN ? "spin forever" : "park", idle_cpu_ms_per_s: Math.round((c.user + c.system) / 1000) }));
