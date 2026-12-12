// Open termination questions, one child process per case. Usage: bun layer.ts <dir> (parent) | child modes below.
import { spawn } from "node:child_process";
import { openSync, writeSync, closeSync, writeFileSync, renameSync, readFileSync, statSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const [dir, mode, arg] = [process.argv[2]!, process.argv[3], process.argv[4]];
const libPath = `${dir}/target/release/libexitx.dylib`;
const ffi = async () => { const { dlopen } = await import("bun:ffi"); return dlopen(libPath, { arm_flush: { args: ["u32"], returns: "void" }, start_writer: { args: [], returns: "void" }, start_holder: { args: ["u32"], returns: "void" }, try_flock: { args: ["cstring"], returns: "i32" } } as never).symbols as any; };
if (mode === "flush") { // arg: live | held-block | held-try
  const f = await ffi();
  f.arm_flush(arg === "held-try" ? 1 : 0);
  if (arg === "live") f.start_writer(); else f.start_holder(3000);
  setTimeout(() => process.exit(0), 100);
} else if (mode === "lock") { const f = await ffi(); console.log(`child flock ${f.try_flock(arg)}`); setInterval(() => {}, 1000); }
else if (mode === "write") { // arg: inplace | rename; writes 4 MB of one repeated byte, alternating a/b, forever
  const file = process.argv[5]!; let v = 97, w = 0; console.log("ready");
  for (;;) { const b = Buffer.alloc(4 << 20, v); v = v === 97 ? 98 : 97; if (arg === "inplace") writeFileSync(file, b); else if (arg === "chunked") { const fd = openSync(file, "w"); for (let o = 0; o < b.length; o += 65536) writeSync(fd, b, o, 65536); closeSync(fd); } else { writeFileSync(file + ".tmp", b); renameSync(file + ".tmp", file); } if (++w % 4 === 0) process.stdout.write(` w=${w}`); }
} else if (mode === "sig") { // arg: plain | counted; SIGTERM listener runs a 2 s async shutdown
  let n = 0; const t0 = Date.now();
  process.on("SIGTERM", async () => { n++; if (arg === "counted" && n > 1) { console.log(`second signal at ${Date.now() - t0} ms: forced exit`); process.exit(130); } if (n > 1) return; await new Promise(r => setTimeout(r, 2000)); console.log(`graceful done at ${Date.now() - t0} ms`); process.exit(0); });
  console.log("ready"); setInterval(() => {}, 1000);
} else {
  const rt = (m: string, ...a: string[]) => ["bun", import.meta.path, dir, m, ...a];
  // Spawns one child; after its "ready" line, sends each (signal, delay) pair once. Records how the child ended.
  const run = (argv: string[], kills: [NodeJS.Signals, number][] = []) => new Promise<{ code: number | null; sig: string | null; ms: number; out: string }>(res => {
    const t = Date.now(); const c = spawn(argv[0]!, argv.slice(1)); let out = "", armed = false;
    c.stdout.on("data", d => { out += d; if (!armed && out.includes("ready")) { armed = true; for (const [sg, ms] of kills) setTimeout(() => c.kill(sg), ms); } });
    c.stderr.on("data", d => out += d); c.on("exit", (code, sig) => res({ code, sig, ms: Date.now() - t, out: out.trim().replace(/\n/g, " | ").slice(0, 200) }));
  });
  for (const a of ["live", "held-block", "held-try"]) for (let k = 0; k < 3; k++) { const r = await run(rt("flush", a)); console.log(`flush ${a}: exit ${r.code} after ${r.ms} ms | ${r.out}`); }
  const tmp = mkdtempSync(`${tmpdir()}/nb-layer-`), lockf = `${tmp}/lock`;
  for (let k = 0; k < 3; k++) {
    const c = spawn("bun", [import.meta.path, dir, "lock", lockf]); await new Promise(r => c.stdout.once("data", r));
    const held = spawn("bun", [import.meta.path, dir, "lock", lockf]); const heldOut = await new Promise<string>(r => held.stdout.once("data", d => r(String(d).trim()))); held.kill("SIGKILL");
    c.kill("SIGKILL"); await new Promise(r => c.on("exit", r));
    const after = spawn("bun", [import.meta.path, dir, "lock", lockf]); const afterOut = await new Promise<string>(r => after.stdout.once("data", d => r(String(d).trim()))); after.kill("SIGKILL");
    console.log(`flock: second process while holder alive -> ${heldOut}; after holder SIGKILLed -> ${afterOut} (0 = acquired)`);
  }
  for (const how of ["inplace", "chunked", "rename"]) { let torn = 0, missing = 0, writes = 0; const N = 30;
    for (let k = 0; k < N; k++) { const file = `${tmp}/f-${how}-${k}`; const r = await run(rt("write", how, file), [["SIGKILL", 20 + Math.floor(Math.random() * 60)]]); if (r.sig !== "SIGKILL") { console.log(`child not killed by SIGKILL: ${r.code} ${r.sig}`); continue; } writes += Number(/w=(\d+)/.exec(r.out)?.[1] ?? 0);
      let ok = false; try { const b = readFileSync(file); ok = b.length === 4 << 20 && b.every(x => x === b[0]); } catch { missing++; continue; } if (!ok) torn++; }
    console.log(`SIGKILL during ${how} 4 MB writes: torn ${torn} of ${N}, missing ${missing}; writes completed before the kills, summed: ${writes}`); }
  for (const how of ["plain", "counted"]) for (let k = 0; k < 2; k++) { const r = await run(rt("sig", how), [["SIGTERM", 50], ["SIGTERM", 300]]); console.log(`two SIGTERMs (50, 300 ms), ${how} listener: exit ${r.code ?? r.sig} after ${r.ms} ms | ${r.out}`); }
  rmSync(tmp, { recursive: true });
}
