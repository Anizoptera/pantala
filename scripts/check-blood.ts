import { $ } from "bun";
import { suffix } from "bun:ffi";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireCompiler } from "./blood-build";
import { buildExample } from "./cargo-example";
import { everyName } from "./every-name";
import { together } from "./together";

// Rust and Blood call each other without JavaScript in between. One program for each direction does
// every job of docs/other-languages.md, and ends at the first one that fails. A second client asks
// everything of the service that the other languages call.
await requireCompiler();
const dir = await mkdtemp(join(tmpdir(), "native-boundary-blood-"));
const env = { ...process.env, XDG_CACHE_HOME: join(dir, "cache"), TS_RS_EXPORT_DIR: dir };
const cargo = ["--locked", "-p", "native-boundary", "--features", "calls"];

/** A workspace with one of our packages, what an example generates for it, and that example to link. */
async function workspace(name: string, source: string, example: string, features: string) {
  const root = join(dir, name);
  const linked = join(root, name, "vendor/lib");
  await cp(source, join(root, name), { recursive: true });
  await mkdir(linked, { recursive: true });
  const options = ["--locked", "-p", "native-boundary", "--features", features];
  await $`cargo test ${options} --example ${example}`
    .cwd("rust")
    .env({ ...env, NATIVE_BOUNDARY_BLOOD: root, TS_RS_EXPORT_DIR: join(dir, `${name}-ts`) })
    .quiet();
  const library = ["--crate-type", "staticlib"];
  await buildExample(example, join(linked, `lib${example}.a`), [...options, ...library]);
  const members = `Workspace { members: ["${name}", "bindings", "native_boundary"] }\n`;
  await Bun.write(join(root, "workspace.blood"), members);
  return root;
}

const blood = (root: string, ...args: string[]) =>
  $`blood ${args}`.cwd(root).env(env).quiet().nothrow();

/** Both programs take under a second. One that hangs is killed and named. */
async function run(program: string, ...args: string[]) {
  const running = Bun.spawn([program, ...args], { env, stderr: "pipe", timeout: 60_000 });
  const said = await new Response(running.stderr).text();
  const code = await running.exited;
  return { code, said: `${program} ${args} ended with ${running.signalCode ?? code}.\n${said}` };
}

async function bloodCallsRust() {
  const root = await workspace("program", "scripts/blood-program", "blood_calls", "blood");
  const program = join(root, "program.out");
  const built = await blood(root, "build", "program.main", "-o", program);
  assert(!built.exitCode, built.stderr.toString());
  const all = await run(program);
  assert(!all.code, all.said);
  // A plain C function cannot say that it failed, so both of these end the program.
  assert((await run(program, "panic")).code, "A panic came back as an answer.");
  assert((await run(program, "crash")).code, "Rust went on after a crash in Blood.");
  // The name of the entry holds the fingerprint of every signature.
  const bindings = join(root, "bindings/Jobs.blood");
  const generated = await Bun.file(bindings).text();
  const renamed = generated.replace(
    /(nb_jobs_\w*)(\w)"/,
    (_, start, last) => `${start}${last === "0" ? "1" : "0"}"`,
  );
  assert.notEqual(renamed, generated);
  await Bun.write(bindings, renamed);
  const other = await blood(root, "build", "program.main", "-o", join(root, "other.out"));
  assert(other.exitCode && /nb_jobs_/.test(other.stderr.toString()), "Another build was linked.");
}

/** The jobs that the Java client does, against the same library. Each test has a process of its own. */
async function clientOfService() {
  const features = "blood,chrono-impl,serde-json-impl";
  const root = await workspace("client", "scripts/blood-client", "service", features);
  const client = await blood(root, "test", "client", "native_boundary");
  assert(!client.exitCode, client.stdout.toString() + client.stderr.toString());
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
  await together([bloodCallsRust(), clientOfService(), rustCallsBlood(), everyName("blood")]);
} finally {
  await rm(dir, { recursive: true, force: true });
}
