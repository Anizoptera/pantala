import { $ } from "bun";
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suffix } from "bun:ffi";
import { name, version } from "../package.json";
import { buildBlood } from "./blood-build";
import { buildExample } from "./cargo-example";
import { checkServerless } from "./check-serverless";
import { useOldestHosts } from "./oldest-hosts";
import { together, withoutSurvivors } from "./together";

// Compare the minified client with both fallback artifacts. Public JS names
// survive minification. Only the producer's internal names are withheld.
async function checkDisclosure(dir: string, builds: string[]) {
  const entry = join(dir, "secretTools.ts");
  const { secretTools } = await import(entry);
  const built = await Bun.build({ entrypoints: [entry], minify: true, target: "bun" });
  const [client] = built.outputs;
  if (!built.success || !client) throw new AggregateError(built.logs, "No service client.");
  const js = await client.text();
  assert(js.includes("halfLater") && js.includes(secretTools.symbol), "Missing JS control");
  for (const hidden of ["secret_tools", "half_later", "the secret formula"])
    assert(!js.includes(hidden), "Client reveals producer detail " + hidden);
  await together(builds.map(requireWithheld));
}

async function requireWithheld(file: string) {
  const shipped = Buffer.from(await Bun.file(file).arrayBuffer());
  assert(shipped.includes("word_tools"), file + " names no module, so this check sees nothing.");
  for (const withheld of ["secret_tools", "secretTools", "half_later", "halfLater"])
    assert(!shipped.includes(withheld), file + " reveals the withheld name " + withheld);
}

// It normally takes a second. Killing it here names it, long before the whole check counts as frozen.
async function requireEnd(command: string[]) {
  const client = Bun.spawn(command, {
    // Without it the client gets the PATH this check started with.
    env: process.env,
    stdout: "ignore",
    stderr: "pipe",
    timeout: 60_000,
  });
  const said = await new Response(client.stderr).text();
  const code = await client.exited;
  if (code)
    throw new Error(`${command.join(" ")} ended with ${client.signalCode ?? code}.\n${said}`);
}

const [mode] = process.argv.slice(2);
if (process.argv.length > 3 || (mode !== undefined && mode !== "oldest"))
  throw new Error("Use bun run check:installed [oldest].");

// Keep the importer outside this package's self-reference and path aliases.
// A hard kill skips finally. Identify the owner so abandoned installs can be
// distinguished from concurrent checks between reads.
const dir = await mkdtemp(join(tmpdir(), `native-boundary-install-${process.pid}-`));
try {
  const service = join(dir, "service." + suffix);
  const serviceAddon = join(dir, "service.node");
  const withheldClient = join(dir, "withheld-client.mts");
  const serviceExact = join(dir, "service-exact." + suffix);
  const serviceWasm = join(dir, "service.wasm");
  const serviceWasi = join(dir, "service-wasi.wasm");
  const serviceClient = join(dir, "service-client.mts");
  const spentClient = join(dir, "spent-client.mts");
  const permissions = join(dir, "worker-permission.mts");
  const idleClient = join(dir, "idle-client.mts");
  const shapes = join(dir, "shapes." + suffix);
  const shapesOnce = ["worker", "later"].map((use) => join(dir, `shapes-${use}.${suffix}`));
  const cClient = join(dir, "c-client.mts");
  // A Deno worker reads what it imports. The library itself stays unreadable, as many programs run.
  const scriptsOnly = ["c-client.mts", "deepest.mts", "until.mts", "node_modules"]
    .map((entry) => join(dir, entry))
    .join(",");
  const compilerClient = join(dir, "c-compiler-client.mts");
  const firstUse = join(dir, "first-use-client.mts");
  const wasmClient = join(dir, "wasm-client.mts");
  const workerClient = join(dir, "worker-client.mts");
  const bloodClient = join(dir, "blood-client.mts");
  const installed = join(dir, "node_modules", name);
  const archive = join(dir, name + "-" + version + ".tgz");
  // A cross build names its own linker, and the C fixtures need the same one.
  const cc = (process.env.CARGO_BUILD_TARGET && process.env.CC) || "cc";
  const blood = buildBlood(dir);
  await together([
    blood,
    $`bun run pack:local ${dir}`.quiet(),
    mkdir(installed, { recursive: true }),
    copyFile("scripts/service-client.mts", serviceClient),
    copyFile("scripts/worker-permission.mts", permissions),
    copyFile("scripts/idle-client.mts", idleClient),
    copyFile("scripts/bridge-shapes-client.mts", join(dir, "bridge-shapes-client.mts")),
    copyFile("scripts/bridge-shapes-kept.mts", join(dir, "bridge-shapes-kept.mts")),
    copyFile("scripts/other-json-client.mts", join(dir, "other-json-client.mts")),
    copyFile("scripts/until.mts", join(dir, "until.mts")),
    copyFile("scripts/deepest.mts", join(dir, "deepest.mts")),
    copyFile("scripts/spent-client.mts", spentClient),
    copyFile("scripts/every-value.mts", join(dir, "every-value.mts")),
    copyFile("scripts/every-ending.mts", join(dir, "every-ending.mts")),
    copyFile("scripts/every-choice.mts", join(dir, "every-choice.mts")),
    copyFile("scripts/withheld-client.mts", withheldClient),
    copyFile("scripts/c-client.mts", cClient),
    copyFile("scripts/c-compiler-client.mts", compilerClient),
    copyFile("scripts/first-use-client.mts", firstUse),
    copyFile("scripts/wasm-client.mts", wasmClient),
    copyFile("scripts/worker-client.mts", workerClient),
    copyFile("scripts/blood-client.mts", bloodClient),
    copyFile("scripts/blood-module-client.mts", join(dir, "blood-module-client.mts")),
    copyFile("scripts/browser-client.mts", join(dir, "browser-client.mts")),
    $`${cc} -shared -fPIC -O1 -Wall -Werror scripts/shapes.c -o ${shapes}`.then(() =>
      Promise.all(shapesOnce.map((copy) => copyFile(shapes, copy))),
    ),
    // Each host runs the service client with both Wasm targets below.
    // One Cargo call at a time, or each waits for the other's build lock.
    (async () => {
      const cargo = ["--locked", "-p", "native-boundary"];
      cargo.push("--features", "calls,chrono-impl,serde-json-impl");
      await $`cd rust && cargo test ${cargo} --example service`.quiet().env({
        ...process.env,
        TS_RS_EXPORT_DIR: dir,
        TS_RS_IMPORT_EXTENSION: "js",
      });
      const build = (file: string, ...options: string[]) =>
        buildExample("service", file, [...cargo, ...options]);
      await build(service);
      await copyFile(service, serviceAddon);
      // Another crate in the same build can turn these on, and then serde_json carries every number
      // and every object another way.
      const exact = "serde_json/arbitrary_precision,serde_json/preserve_order";
      await build(serviceExact, "--features", exact);
      await build(serviceWasm, "--target", "wasm32-unknown-unknown");
      await build(serviceWasi, "--target", "wasm32-wasip1");
      await checkDisclosure(dir, [service, serviceWasm, serviceWasi]);
    })(),
    Bun.write(
      join(dir, "package.json"),
      JSON.stringify({ type: "module", dependencies: { [name]: version } }),
    ),
  ]);
  await $`tar -xzf ${archive} -C ${installed} --strip-components 1`;
  const { library: bloodLibrary, module: bloodModule } = await blood;
  const { bloodTable } = await import(join(installed, "dist/blood.js"));
  await Bun.write(join(dir, "crashTable.ts"), await bloodTable(bloodLibrary, "crash_signatures"));
  const builds = [service, serviceWasm, serviceAddon];
  const restricted = `--permission --allow-fs-read=${dir} --allow-fs-write=${dir}`.split(" ");
  const hardened = `Object.freeze(Object.prototype); await import("./service-client.mts");`;
  const isolated = ["--no-prompt", "--cached-only", "--node-modules-dir=manual"];
  // Another identifier in the signature makes a copy new to the system, however often this runs.
  async function unused(host: string) {
    const files = ["control", "opened", "withdrawn"].map((use) =>
      join(dir, `${host}-${use}.${suffix}`),
    );
    for (const file of files) {
      await copyFile(shapes, file);
      if (process.platform === "darwin") await $`codesign -f -s - -i ${file} ${file}`.quiet();
    }
    return files;
  }
  const bunWithCompiler = mode ? await useOldestHosts(dir) : "bun";
  // These need FFI or the permission model of a newer Node.js, or are no host of ours.
  const current = () => [
    $`node --no-addons ${withheldClient} Node-API ${builds}`,
    $`node --no-experimental-ffi ${withheldClient} FFI ${builds}`,
    $`node ${restricted} --allow-ffi --allow-worker ${withheldClient} Node-API ${builds}`,
    $`node ${restricted} --allow-addons --allow-worker ${withheldClient} FFI ${builds}`,
    // This service listens on a worker, so no worker means no native route.
    $`node ${restricted} --allow-addons --allow-ffi ${withheldClient} FFI,Node-API ${builds}`,
    $`tsc --ignoreConfig --strict --declaration --emitDeclarationOnly --target es2022 --module nodenext --lib es2023 --types node --typeRoots node_modules/@types --allowImportingTsExtensions ${serviceClient} ${cClient} ${bloodClient} ${permissions} ${workerClient} ${withheldClient}`,
    $`node --permission --allow-fs-read=${dir} --allow-ffi --allow-addons ${permissions} ${service} ${serviceAddon} ${shapes}`,
    $`node --permission --allow-fs-read=${dir} --allow-ffi --allow-worker --allow-addons ${permissions} ${service} ${serviceAddon} ${shapes}`,
    $`tsc --ignoreConfig --strict --noEmit --target es2022 --module nodenext --lib es2023,dom,dom.iterable --types node --typeRoots node_modules/@types --allowImportingTsExtensions ${join(dir, "browser-client.mts")} ${wasmClient}`,
    $`node ${workerClient} FFI ${service}`,
    // Node prints each promise it could not track without stack.
    $`node ${spentClient} FFI ${service}`.quiet(),
    $`node ${cClient} ${shapes} ${shapesOnce}`,
    unused("node").then((files) => $`node ${firstUse} ${files}`),
    $`node ${bloodClient} ${bloodLibrary} ${shapes} ${bloodModule}`,
    checkServerless(dir, installed, serviceWasi, bloodModule),
    requireEnd(["node", idleClient, service]),
    requireEnd(["node", ...restricted, "--allow-ffi", "--allow-worker", idleClient, service]),
  ];
  const everywhere = () => [
    // Each launch forbids or lacks the routes it names.
    $`bun --no-addons ${withheldClient} Node-API ${builds}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read ${withheldClient} FFI ${service} ${serviceWasm}`,
    $`bun ${wasmClient}`,
    $`node --expose-gc ${wasmClient}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual ${wasmClient}`,
    $`bun ${workerClient} FFI ${service}`,
    $`bun ${workerClient} Node-API ${serviceAddon}`,
    $`node ${workerClient} Node-API ${serviceAddon}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-ffi --allow-read ${workerClient} FFI ${service}`,
    $`deno run ${isolated} --allow-read --allow-ffi ${workerClient} Node-API ${serviceAddon}`,
    $`bun ${spentClient} FFI ${service}`,
    $`bun ${spentClient} Node-API ${serviceAddon}`,
    $`node ${spentClient} Node-API ${serviceAddon}`.quiet(),
    $`deno run ${isolated} --allow-read --allow-ffi ${spentClient} FFI ${service}`,
    $`bun ${spentClient} Wasm ${serviceWasm}`,
    $`node ${spentClient} Wasm ${serviceWasm}`.quiet(),
    $`deno run ${isolated} --allow-read ${spentClient} Wasm ${serviceWasm}`,
    $`${bunWithCompiler} ${cClient} ${shapes} ${shapesOnce}`,
    // Only there does the first compilation wait for another program.
    ...(process.platform === "darwin"
      ? [$`${bunWithCompiler} ${compilerClient} ${shapes} ${dir}`]
      : []),
    unused("bun").then((files) => $`bun ${firstUse} ${files}`),
    unused("deno").then(
      (files) => $`deno run ${isolated} --allow-ffi --allow-read ${firstUse} ${files}`,
    ),
    // C needs a pointer to call JavaScript, which Deno grants only for every library.
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-ffi --allow-read=${scriptsOnly} ${cClient} ${shapes} ${shapesOnce}`,
    // Printed, because it names what a machine could not run.
    $`bun ${bloodClient} ${bloodLibrary} ${shapes} ${bloodModule}`
      .text()
      .then((said) => said && console.log(said)),
    // It reads the crash message through a pointer, which Deno grants only for every library.
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-ffi --allow-read ${bloodClient} ${bloodLibrary} ${shapes} ${bloodModule}`,
    requireEnd(["bun", idleClient, service]),
    requireEnd(["deno", "run", ...isolated, `--allow-ffi=${service}`, idleClient, service]),
    $`bun ${serviceClient} ${service} ${serviceWasm} ${serviceAddon}`,
    // An application may freeze what every object inherits. Bun loads its events only before that.
    $`cd ${dir} && bun -e ${`await import("node:events"); ${hardened}`} ${serviceClient} ${serviceExact} ${serviceWasi} ${serviceAddon}`,
    $`node ${serviceClient} ${service} ${serviceWasm} ${serviceAddon}`,
    // Records must arrive where making code from text is forbidden.
    // Eval workers inherit the launcher's input mode. Keep the restricted client in ESM.
    $`cd ${dir} && node --disallow-code-generation-from-strings --input-type=module -e ${hardened} ${serviceClient} ${service} ${serviceWasi} ${serviceAddon}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read=${serviceWasm} --allow-ffi=${service} ${serviceClient} ${service} ${serviceWasm}`,
    // The choice law installs a broken addon beside this disposable library.
    $`deno run ${isolated} --allow-read --allow-ffi --allow-write=${dir} ${serviceClient} ${service} ${serviceWasi} ${serviceAddon}`,
  ];
  const clients = together(mode ? everywhere() : [...current(), ...everywhere()]);
  await withoutSurvivors(dir, clients);
} finally {
  await rm(dir, { recursive: true, force: true });
}
