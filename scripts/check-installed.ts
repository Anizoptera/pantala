import { $ } from "bun";
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suffix } from "bun:ffi";
import { name, version } from "../package.json";
import { checkServerless } from "./check-serverless";

// Separate processes keep the module cache and native host of one install
// from satisfying the other. The caller owns the answers and private names.
async function consumerReads(...install: [] | [string]) {
  return (await $`bun --no-addons .private/consumer.mts ${install}`.quiet().json()) as {
    binary: string;
    observed: string[];
    legacy?: boolean;
    refusedLegacy?: true;
  };
}

async function checkConsumer(dir: string) {
  const baseline = consumerReads();
  const packed = consumerReads(dir);
  await together([baseline, packed]);
  const current = await baseline;
  const candidate = await packed;
  // Independent of the exercises in the client. Dropping a call and its
  // assertion together must still fail, even if both installations agree.
  assert.deepEqual(current.observed, ["metadata", "matrix", "metadata", "catalog"]);
  assert.equal(typeof current.legacy, "boolean", "Missing installed table version evidence");
  assert(
    current.binary && candidate.binary === current.binary,
    "Native library changed between runs",
  );
  // The legacy control in service-client checks safe refusal. Here even a
  // correct refusal leaves the consumer without the answers it depends on.
  if (current.legacy || candidate.refusedLegacy) {
    assert(current.legacy && candidate.refusedLegacy, "Unexpected table compatibility result");
    assert.deepEqual(candidate.observed, [], "Legacy tables reached a service method");
    throw new Error(
      "Bun FFI substitution failed. Installed reads passed, but the packed runtime refused legacy tables before any read. Upgrade Rust and JS together, rebuild the library and regenerate the tables with cargo test.",
    );
  }
  for (const key of ["known", "matrix", "unknown", "routes"])
    assert(Object.hasOwn(current, key), "Missing installed answer for " + key);
  assert.deepEqual(candidate, current, "Packed service reads differ from the installed consumer");
  console.log("Bun FFI: packed metadata and catalog reads match the installed consumer.");
}

// Keep the importer outside this package's self-reference and paths aliases.
// Wait for every reader even on failure before removing its inputs.
async function together(jobs: PromiseLike<unknown>[]) {
  const failures = (await Promise.allSettled(jobs)).filter((r) => r.status === "rejected");
  if (failures.length)
    throw new AggregateError(
      failures.map((f) => f.reason),
      "Installed binding check failed.",
    );
}
const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== "--consumer"))
  throw new Error("Use bun run check:installed [--consumer].");
const dir = await mkdtemp(join(tmpdir(), "native-boundary-install-"));
try {
  // rustc names intermediate objects after the output stem on both targets.
  const library = join(dir, "native-scale." + suffix);
  const wasm = join(dir, "scale.wasm");
  const client = join(dir, "client.mts");
  const service = join(dir, "service." + suffix);
  const serviceAddon = join(dir, "service.node");
  const serviceWasm = join(dir, "service.wasm");
  const serviceClient = join(dir, "service-client.mts");
  const shapes = join(dir, "shapes." + suffix);
  const cClient = join(dir, "c-client.mts");
  const blood = join(dir, "blood." + suffix);
  const bloodClient = join(dir, "blood-client.mts");
  const bloodModule = join(dir, "blood.wasm");
  const installed = join(dir, "node_modules", name);
  const archive = join(dir, name + "-" + version + ".tgz");
  const compile = [
    "rustc",
    "scripts/scale.rs",
    "--edition=2024",
    "--crate-type=cdylib",
    "-O",
    "-Dwarnings",
  ];
  await together([
    $`bun run pack:local ${dir}`.quiet(),
    $`${compile} -o ${library}`,
    $`${compile} --target wasm32-unknown-unknown -o ${wasm}`,
    mkdir(installed, { recursive: true }),
    copyFile("scripts/installed.mts", client),
    copyFile("scripts/service-client.mts", serviceClient),
    copyFile("scripts/bridge-shapes-client.mts", join(dir, "bridge-shapes-client.mts")),
    copyFile("scripts/c-client.mts", cClient),
    copyFile("scripts/blood-client.mts", bloodClient),
    copyFile("scripts/blood-module-client.mts", join(dir, "blood-module-client.mts")),
    copyFile("scripts/browser-client.mts", join(dir, "browser-client.mts")),
    copyFile("scripts/crash.wasm", bloodModule),
    $`cc -shared -fPIC -O1 -Wall -Werror scripts/blood.c -o ${blood}`,
    $`cc -shared -fPIC -O1 -Wall -Werror scripts/shapes.c -o ${shapes}`,
    // One Cargo call at a time, or each waits for the other's build lock.
    (async () => {
      const example = [
        "--locked",
        "-p",
        "native-boundary",
        "--features",
        "calls,chrono-impl,serde-json-impl",
        "--example",
        "service",
      ];
      await $`cd rust && cargo test ${example}`.quiet().env({
        ...process.env,
        TS_RS_EXPORT_DIR: dir,
        TS_RS_IMPORT_EXTENSION: "js",
      });
      const build = async (target: string[]) => {
        const lines = await $`cd rust && cargo build ${example} ${target} --message-format=json`
          .quiet()
          .text();
        const file = lines
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { target?: { name: string }; filenames?: string[] })
          .findLast((message) => message.target?.name === "service")?.filenames?.[0];
        if (!file) throw new Error("Cargo built no service library.");
        return file;
      };
      const native = await build([]);
      await copyFile(native, service);
      await copyFile(native, serviceAddon);
      await copyFile(await build(["--target", "wasm32-unknown-unknown"]), serviceWasm);
    })(),
    Bun.write(
      join(dir, "package.json"),
      JSON.stringify({ type: "module", dependencies: { [name]: version } }),
    ),
  ]);
  await $`tar -xzf ${archive} -C ${installed} --strip-components 1`;
  await together([
    ...(args.length ? [checkConsumer(dir)] : []),
    $`tsc --ignoreConfig --strict --declaration --emitDeclarationOnly --target es2022 --module nodenext --lib es2023 --types node --typeRoots node_modules/@types --allowImportingTsExtensions ${client} ${serviceClient} ${cClient} ${bloodClient}`,
    $`tsc --ignoreConfig --strict --noEmit --target es2022 --module nodenext --lib es2023,dom,dom.iterable --types node --typeRoots node_modules/@types --allowImportingTsExtensions ${join(dir, "browser-client.mts")}`,
    $`bun ${cClient} ${shapes}`,
    $`node ${cClient} ${shapes}`,
    // C needs a pointer to call JavaScript, which Deno grants only for every library.
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-ffi ${cClient} ${shapes}`,
    // Printed, because it names what a machine could not run.
    $`bun ${bloodClient} ${blood} ${shapes} ${bloodModule}`
      .text()
      .then((said) => said && console.log(said)),
    $`node ${bloodClient} ${blood} ${shapes} ${bloodModule}`,
    // It reads the crash message through a pointer, which Deno grants only for every library.
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-ffi --allow-read ${bloodClient} ${blood} ${shapes} ${bloodModule}`,
    checkServerless(dir, installed, serviceWasm),
    $`bun ${serviceClient} ${service} ${serviceWasm} ${serviceAddon}`,
    $`node ${serviceClient} ${service} ${serviceWasm} ${serviceAddon}`,
    // Records must arrive where making code from text is forbidden.
    $`node --disallow-code-generation-from-strings ${serviceClient} ${service} ${serviceWasm} ${serviceAddon}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read=${serviceWasm} --allow-ffi=${service} ${serviceClient} ${service} ${serviceWasm}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read --allow-ffi ${serviceClient} ${service} ${serviceWasm}`,
    $`bun ${client} ${library} ${wasm}`,
    $`node ${client} ${library} ${wasm}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read=${wasm} --allow-ffi=${library} ${client} ${library} ${wasm}`,
  ]);
} finally {
  await rm(dir, { recursive: true, force: true });
}
