import { $ } from "bun";
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suffix } from "bun:ffi";
import { name, version } from "../package.json";
import { checkServerless } from "./check-serverless";
import { together, withoutSurvivors } from "./together";
import type { ConsumerReads } from "./consumer-reads";
import { requireMatchingReads } from "./consumer-reads";

// Separate processes keep the module cache and native host of one install
// from satisfying the other. The caller owns the answers and private names.
async function consumerReads(...install: [] | [string] | [string, "recover"]) {
  const flags = install[1] === "recover" ? [] : ["--no-addons"];
  return (await $`bun ${flags} .private/consumer.mts ${install}`.quiet().json()) as ConsumerReads;
}

async function checkConsumer(dir: string) {
  const baseline = consumerReads();
  const packed = consumerReads(dir);
  const recovered = consumerReads(dir, "recover");
  await together([baseline, packed, recovered]);
  requireMatchingReads(await baseline, await packed);
  const { recovery, ...answers } = await recovered;
  assert.deepEqual(
    recovery,
    [
      ["FFI", "blocked"],
      ["Node-API", "ready"],
    ],
    "The local client must exercise Node-API with FFI unavailable.",
  );
  requireMatchingReads(await baseline, answers);
  console.log(
    "Bun FFI and Node-API recovery: packed reads, fingerprint and close sequence match the installed consumer.",
  );
}

// A release strips its symbols, and then only the module that withholds nothing may name itself.
async function requireWithheld(file: string) {
  const shipped = Buffer.from(await Bun.file(file).arrayBuffer());
  assert(shipped.includes("word_tools"), file + " names no module, so this check sees nothing.");
  for (const withheld of ["secret_tools", "secretTools", "half_later", "halfLater"])
    assert(!shipped.includes(withheld), file + " reveals the withheld name " + withheld);
}

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== "--consumer"))
  throw new Error("Use bun run check:installed [--consumer].");
// Keep the importer outside this package's self-reference and path aliases.
// A hard kill skips finally. Identify the owner so abandoned installs can be
// distinguished from concurrent checks between reads.
const dir = await mkdtemp(join(tmpdir(), `native-boundary-install-${process.pid}-`));
try {
  // rustc names intermediate objects after the output stem on both targets.
  const library = join(dir, "native-scale." + suffix);
  const wasm = join(dir, "scale.wasm");
  const client = join(dir, "client.mts");
  const service = join(dir, "service." + suffix);
  const serviceAddon = join(dir, "service.node");
  const withheldClient = join(dir, "withheld-client.mts");
  const serviceExact = join(dir, "service-exact." + suffix);
  const serviceWasm = join(dir, "service.wasm");
  const serviceClient = join(dir, "service-client.mts");
  const permissions = join(dir, "worker-permission.mts");
  const shapes = join(dir, "shapes." + suffix);
  const cClient = join(dir, "c-client.mts");
  const wasmClient = join(dir, "wasm-client.mts");
  const workerClient = join(dir, "worker-client.mts");
  const blood = join(dir, "blood." + suffix);
  const bloodClient = join(dir, "blood-client.mts");
  const bloodModule = join(dir, "blood.wasm");
  const installed = join(dir, "node_modules", name);
  const archive = join(dir, name + "-" + version + ".tgz");
  // The standalone fixture bypasses Cargo, so it needs the same target and linker explicitly.
  const nativeTarget = process.env.CARGO_BUILD_TARGET;
  const cc = nativeTarget && process.env.CC ? process.env.CC : "cc";
  const nativeFlags = nativeTarget ? ["--target", nativeTarget, "-C", "linker=" + cc] : [];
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
    $`${compile} ${nativeFlags} -o ${library}`,
    $`${compile} --target wasm32-unknown-unknown -o ${wasm}`,
    mkdir(installed, { recursive: true }),
    copyFile("scripts/installed.mts", client),
    copyFile("scripts/service-client.mts", serviceClient),
    copyFile("scripts/worker-permission.mts", permissions),
    copyFile("scripts/bridge-shapes-client.mts", join(dir, "bridge-shapes-client.mts")),
    copyFile("scripts/every-value.mts", join(dir, "every-value.mts")),
    copyFile("scripts/every-ending.mts", join(dir, "every-ending.mts")),
    copyFile("scripts/every-choice.mts", join(dir, "every-choice.mts")),
    copyFile("scripts/withheld-client.mts", withheldClient),
    copyFile("scripts/c-client.mts", cClient),
    copyFile("scripts/wasm-client.mts", wasmClient),
    copyFile("scripts/worker-client.mts", workerClient),
    copyFile("scripts/blood-client.mts", bloodClient),
    copyFile("scripts/blood-module-client.mts", join(dir, "blood-module-client.mts")),
    copyFile("scripts/browser-client.mts", join(dir, "browser-client.mts")),
    copyFile("scripts/crash.wasm", bloodModule),
    $`${cc} -shared -fPIC -O1 -Wall -Werror scripts/blood.c -o ${blood}`,
    $`${cc} -shared -fPIC -O1 -Wall -Werror scripts/shapes.c -o ${shapes}`,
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
        const lines =
          await $`cd rust && cargo rustc ${example} ${target} --message-format=json -- -C strip=symbols`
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
      // Another crate in the same build can turn these on, and then serde_json carries every number
      // and every object another way.
      const exact = "serde_json/arbitrary_precision,serde_json/preserve_order";
      await copyFile(await build(["--features", exact]), serviceExact);
      await copyFile(await build(["--target", "wasm32-unknown-unknown"]), serviceWasm);
      await together([service, serviceWasm].map(requireWithheld));
    })(),
    Bun.write(
      join(dir, "package.json"),
      JSON.stringify({ type: "module", dependencies: { [name]: version } }),
    ),
  ]);
  await $`tar -xzf ${archive} -C ${installed} --strip-components 1`;
  const builds = [service, serviceWasm, serviceAddon];
  const restricted = `--permission --allow-fs-read=${dir} --allow-fs-write=${dir}`.split(" ");
  const clients = together([
    // Each launch forbids or lacks the routes it names.
    $`bun --no-addons ${withheldClient} Node-API ${builds}`,
    $`node --no-addons ${withheldClient} Node-API ${builds}`,
    $`node --no-experimental-ffi ${withheldClient} FFI ${builds}`,
    $`node ${restricted} --allow-ffi --allow-worker ${withheldClient} Node-API ${builds}`,
    $`node ${restricted} --allow-addons --allow-worker ${withheldClient} FFI ${builds}`,
    // This service listens on a worker, so no worker means no native route.
    $`node ${restricted} --allow-addons --allow-ffi ${withheldClient} FFI,Node-API ${builds}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read ${withheldClient} FFI ${service} ${serviceWasm}`,
    ...(args.length ? [checkConsumer(dir)] : []),
    $`tsc --ignoreConfig --strict --declaration --emitDeclarationOnly --target es2022 --module nodenext --lib es2023 --types node --typeRoots node_modules/@types --allowImportingTsExtensions ${client} ${serviceClient} ${cClient} ${bloodClient} ${permissions} ${workerClient} ${withheldClient}`,
    $`node --permission --allow-fs-read=${dir} --allow-ffi --allow-addons ${permissions} ${service} ${serviceAddon}`,
    $`node --permission --allow-fs-read=${dir} --allow-ffi --allow-worker --allow-addons ${permissions} ${service} ${serviceAddon}`,
    $`tsc --ignoreConfig --strict --noEmit --target es2022 --module nodenext --lib es2023,dom,dom.iterable --types node --typeRoots node_modules/@types --allowImportingTsExtensions ${join(dir, "browser-client.mts")} ${wasmClient}`,
    $`bun ${wasmClient}`,
    $`node ${wasmClient}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual ${wasmClient}`,
    $`bun ${workerClient} FFI ${service}`,
    $`bun ${workerClient} Node-API ${serviceAddon}`,
    $`node ${workerClient} FFI ${service}`,
    $`node ${workerClient} Node-API ${serviceAddon}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-ffi --allow-read ${workerClient} FFI ${service}`,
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
    $`bun ${serviceClient} ${serviceExact} ${serviceWasm} ${serviceAddon}`,
    $`node ${serviceClient} ${service} ${serviceWasm} ${serviceAddon}`,
    // Records must arrive where making code from text is forbidden.
    // Eval workers inherit the launcher's input mode. Keep the restricted client in ESM.
    $`cd ${dir} && node --disallow-code-generation-from-strings --input-type=module -e 'import "./service-client.mts"' ${serviceClient} ${service} ${serviceWasm} ${serviceAddon}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read=${serviceWasm} --allow-ffi=${service} ${serviceClient} ${service} ${serviceWasm}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read --allow-ffi ${serviceClient} ${service} ${serviceWasm}`,
    $`bun ${client} ${library} ${wasm}`,
    $`node ${client} ${library} ${wasm}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read=${wasm} --allow-ffi=${library} ${client} ${library} ${wasm}`,
  ]);
  await withoutSurvivors(dir, clients);
} finally {
  await rm(dir, { recursive: true, force: true });
}
