import { $ } from "bun";
import { suffix } from "bun:ffi";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireCompiler } from "./blood-build";
import { buildExample } from "./cargo-example";
import { together } from "./together";

// Rust and Blood call each other without JavaScript in between. One program for each direction does
// every job of docs/other-languages.md, and ends at the first one that fails.
await requireCompiler();
const dir = await mkdtemp(join(tmpdir(), "native-boundary-blood-"));
const env = { ...process.env, XDG_CACHE_HOME: join(dir, "cache"), TS_RS_EXPORT_DIR: dir };
const cargo = ["--locked", "-p", "native-boundary", "--features", "calls"];

/** Both programs take under a second. One that hangs is killed and named. */
async function run(program: string, ...args: string[]) {
  const running = Bun.spawn([program, ...args], { env, stderr: "pipe", timeout: 60_000 });
  const said = await new Response(running.stderr).text();
  const code = await running.exited;
  return { code, said: `${program} ${args} ended with ${running.signalCode ?? code}.\n${said}` };
}

async function bloodCallsRust() {
  await cp("scripts/blood-program", join(dir, "program"), { recursive: true });
  await mkdir(join(dir, "program/vendor/lib"), { recursive: true });
  await $`cargo test ${cargo} --example blood_calls`.cwd("rust").env(env).quiet();
  await buildExample("blood_calls", join(dir, "program/vendor/lib/libblood_calls.a"), cargo);
  const { jobs } = await import(join(dir, "jobs.ts"));
  const source = await Bun.file("scripts/blood-program/program.blood").text();
  const build = async (symbol: string, name: string) => {
    await Bun.write(join(dir, "program/program.blood"), source.replace("JOBS_SYMBOL", symbol));
    return $`blood build program.main -o ${name}`
      .cwd(join(dir, "program"))
      .env(env)
      .quiet()
      .nothrow();
  };
  const built = await build(jobs.symbol, "program");
  assert(!built.exitCode, built.stderr.toString());
  const program = join(dir, "program/program");
  const all = await run(program);
  assert(!all.code, all.said);
  // A plain C function cannot say that it failed, so both of these end the program.
  assert((await run(program, "panic")).code, "A panic came back as an answer.");
  assert((await run(program, "crash")).code, "Rust went on after a crash in Blood.");
  // The name of the entry holds the fingerprint of every signature.
  const other = await build(
    jobs.symbol.replace(/.$/, (last: string) => (last === "0" ? "1" : "0")),
    "other",
  );
  assert(other.exitCode && /nb_jobs_/.test(other.stderr.toString()), "Another build was linked.");
}

async function rustCallsBlood() {
  const library = join(dir, "library", "library." + suffix);
  await cp("scripts/blood-library", join(dir, "library"), { recursive: true });
  await $`blood build library --emit cdylib -o ${library}`
    .cwd(join(dir, "library"))
    .env(env)
    .quiet();
  const host = join(dir, "blood_host");
  await buildExample("blood_host", host, cargo);
  const all = await run(host, library);
  assert(!all.code, all.said);
}

try {
  await together([bloodCallsRust(), rustCallsBlood()]);
} finally {
  await rm(dir, { recursive: true, force: true });
}
