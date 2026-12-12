// Fixed-shape object (8 fields) in and out: C struct in a shared buffer vs JSON vs napi walk.
// Usage: bun struct.ts <dir>  (after building the cdylib as in the reference's "Rerunning").
import { dlopen, cc } from "bun:ffi";
const dir = Bun.argv[2]!;
const lib = `${dir}/target/release/libxfer.dylib`;
const f = dlopen(lib, { in_struct: { args: ["buffer"], returns: "f64" }, in_json_opts: { args: ["buffer", "usize"], returns: "f64" }, out_struct: { args: ["buffer"], returns: "void" }, out_json_opts: { args: [], returns: "cstring" } }).symbols as any;
const shim = cc({ source: `${dir}/shim.c`, library: ["xfer"], flags: [`-L${dir}/target/release`], symbols: { in_walk: { args: ["napi_env", "napi_value"], returns: "f64" } } }).symbols as any;
const o = { maxDepth: 64, maxErrors: 100, maxBuffer: 1e6, maxScalar: 4096, allowComments: true, repairBroken: false, nullPrototype: true, failFast: false };
const sb = new ArrayBuffer(40), dv = new DataView(sb), u8 = new Uint8Array(sb), enc = new TextEncoder(), big = new Uint8Array(4096);
const toStruct = () => { dv.setFloat64(0, o.maxDepth, true); dv.setFloat64(8, o.maxErrors, true); dv.setFloat64(16, o.maxBuffer, true); dv.setFloat64(24, o.maxScalar, true); u8[32] = +o.allowComments; u8[33] = +o.repairBroken; u8[34] = +o.nullPrototype; u8[35] = +o.failFast; return u8; };
const fromStruct = () => ({ maxDepth: dv.getFloat64(0, true), maxErrors: dv.getFloat64(8, true), maxBuffer: dv.getFloat64(16, true), maxScalar: dv.getFloat64(24, true), allowComments: u8[32] === 1, repairBroken: u8[33] === 1, nullPrototype: u8[34] === 1, failFast: u8[35] === 1 });
const routes: Record<string, () => unknown> = {
  "in: C struct": () => f.in_struct(toStruct()),
  "in: JSON + serde": () => f.in_json_opts(big, enc.encodeInto(JSON.stringify(o), big).written),
  "in: napi walk (cc)": () => shim.in_walk(null, o),
  "out: C struct": () => { f.out_struct(u8); return fromStruct(); },
  "out: JSON cstring + JSON.parse": () => JSON.parse(f.out_json_opts()),
};
// Struct and JSON routes must agree; the napi walk returns a generic checksum, so it is only timed.
const sum = 64 + 100 + 1e6 + 4096 + 2;
if (routes["in: C struct"]!() !== sum || routes["in: JSON + serde"]!() !== sum) throw new Error("in routes disagree");
for (const k of ["out: C struct", "out: JSON cstring + JSON.parse"]) if (JSON.stringify(routes[k]!()) !== JSON.stringify(o)) throw new Error(`${k} wrong`);
const cells = Object.entries(routes).map(([n, r]) => ({ n, r, t: [] as number[] }));
for (const c of cells) for (let i = 0; i < 2e5; i++) c.r();
for (let round = 0; round < 5; round++) for (const c of [...cells].sort(() => Math.random() - 0.5)) { const a = performance.now(); for (let i = 0; i < 1e6; i++) c.r(); c.t.push(performance.now() - a); }
for (const c of cells) { const s = c.t.sort((a, b) => a - b); console.log(`${c.n} | ${s[2]!.toFixed(0)} ns median | ${s[0]!.toFixed(0)}–${s[4]!.toFixed(0)}`); }
