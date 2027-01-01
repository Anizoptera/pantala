import { $ } from "bun";
import { copyFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { suffix } from "bun:ffi";
import { together } from "./together";

/** What the clients load, by the names that client-folder.ts gives it for a system with `ending`. */
export function clientFiles(dir: string, ending: string = suffix) {
  const at = (name: string) => join(dir, name);
  return {
    service: at("service." + ending),
    serviceAddon: at("service.node"),
    serviceExact: at("service-exact." + ending),
    serviceWasm: at("service.wasm"),
    serviceWasi: at("service-wasi.wasm"),
    shapes: at("shapes." + ending),
    shapesOnce: ["worker", "later"].map((use) => at(`shapes-${use}.${ending}`)),
    bloodLibrary: at("blood." + ending),
    bloodModule: at("blood.wasm"),
  };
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

/**
 * The first use of a library on every host, before anything else runs and one after the other. It
 * judges how long the caller stands still, and many clients at once stop it too.
 */
export async function firstUses(dir: string, oldest: boolean) {
  const client = join(dir, "first-use-client.mts");
  const { shapes } = clientFiles(dir);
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
  const deno =
    "deno run --no-prompt --cached-only --node-modules-dir=manual --allow-ffi --allow-read";
  const runs: PromiseLike<unknown>[] = [];
  // The oldest Node.js has no FFI.
  for (const host of oldest ? ["bun", deno] : ["bun", deno, "node"]) {
    const run = $`${host.split(" ")} ${client} ${await unused(host.slice(0, 4))}`;
    runs.push(run);
    await run.catch(() => {});
  }
  await together(runs);
}

/**
 * Every other client on every host, in a folder that client-folder.ts filled. One list for every system: a
 * second one for Windows once missed new clients and nobody saw it. So this file needs nothing of the
 * repository and is copied to machines that have only the hosts. `oldest` names a Bun with a working
 * C compiler and leaves out what the oldest hosts lack.
 */
export function installedClients(dir: string, oldest?: string) {
  const loaded = clientFiles(dir);
  const { service, serviceAddon, serviceExact, serviceWasm, serviceWasi } = loaded;
  const { shapes, shapesOnce, bloodLibrary, bloodModule } = loaded;
  const bunWithCompiler = oldest ?? "bun";
  const connectClient = join(dir, "connect-client.mts");
  const withheldClient = join(dir, "withheld-client.mts");
  const serviceClient = join(dir, "service-client.mts");
  const spentClient = join(dir, "spent-client.mts");
  const permissions = join(dir, "worker-permission.mts");
  const idleClient = join(dir, "idle-client.mts");
  const cClient = join(dir, "c-client.mts");
  const compilerClient = join(dir, "c-compiler-client.mts");
  const wasmClient = join(dir, "wasm-client.mts");
  const workerClient = join(dir, "worker-client.mts");
  const bloodClient = join(dir, "blood-client.mts");
  // A Deno worker reads what it imports. The library itself stays unreadable, as many programs run.
  const scriptsOnly = ["c-client.mts", "deepest.mts", "until.mts", "node_modules"]
    .map((entry) => join(dir, entry))
    .join(",");
  const builds = [service, serviceWasm, serviceAddon];
  const restricted = `--permission --allow-fs-read=${dir} --allow-fs-write=${dir}`.split(" ");
  const hardened = `Object.freeze(Object.prototype); await import("./service-client.mts");`;
  const isolated = ["--no-prompt", "--cached-only", "--node-modules-dir=manual"];
  // The library lies inside the program, where no other program could open it.
  async function singleFile() {
    const program = join(dir, "single" + (process.platform === "win32" ? ".exe" : ""));
    const inside = process.platform === "win32" ? "B:/~BUN/root/" : "/$bunfs/root/";
    await $`bun build --compile --asset-naming ${"[name].[ext]"} ${connectClient} ${service} --outfile ${program}`.quiet();
    // Bun 1.4.0 leaves a broken signature on every program, and macOS then ends it at the start.
    if (process.platform === "darwin") await $`codesign -f -s - ${program}`.quiet();
    await requireEnd([program, inside + basename(service), serviceWasi]);
  }
  // These need FFI or the permission model of a newer Node.js.
  const current = () => [
    $`node --no-addons ${withheldClient} Node-API ${builds}`,
    $`node --no-experimental-ffi ${withheldClient} FFI ${builds}`,
    $`node ${restricted} --allow-ffi --allow-worker ${withheldClient} Node-API ${builds}`,
    $`node ${restricted} --allow-addons --allow-worker ${withheldClient} FFI ${builds}`,
    // Only the library as its own addon hears from Rust without a worker.
    $`node ${restricted} --allow-addons --allow-ffi ${withheldClient} worker ${builds}`,
    $`node ${restricted} --allow-addons --allow-ffi ${withheldClient} worker ${service} ${serviceWasm}`,
    $`node --permission --allow-fs-read=${dir} --allow-ffi --allow-addons ${permissions} ${service} ${serviceAddon} ${shapes}`,
    $`node --permission --allow-fs-read=${dir} --allow-ffi --allow-worker --allow-addons ${permissions} ${service} ${serviceAddon} ${shapes}`,
    // The same laws without FFI, as on the Node.js versions that have none.
    $`node --no-experimental-ffi ${serviceClient} ${service} ${serviceWasi} ${serviceAddon}`,
    requireEnd(["node", "--no-experimental-ffi", connectClient, service, serviceWasi]),
    requireEnd(["node", "--no-addons", connectClient, service, serviceWasi]),
    $`node ${workerClient} FFI ${service}`,
    // Node prints each promise it could not track without stack.
    $`node ${spentClient} FFI ${service}`.quiet(),
    $`node ${cClient} ${shapes} ${shapesOnce}`,
    $`node ${bloodClient} ${bloodLibrary} ${shapes} ${bloodModule}`,
    requireEnd(["node", idleClient, service]),
    requireEnd(["node", ...restricted, "--allow-ffi", "--allow-worker", idleClient, service]),
  ];
  const everywhere = () => [
    $`bun ${connectClient} ${service} ${serviceWasi}`,
    singleFile(),
    requireEnd(["node", connectClient, service, serviceWasi]),
    $`deno run ${isolated} --allow-read --allow-ffi ${connectClient} ${service} ${serviceWasi}`,
    $`deno run ${isolated} --allow-read --allow-ffi=${service} ${connectClient} ${service} ${serviceWasi}`,
    // Each launch forbids or lacks the routes it names.
    $`bun --no-addons ${withheldClient} Node-API ${builds}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read ${withheldClient} FFI,Node-API ${service} ${serviceWasm}`,
    $`bun ${wasmClient}`,
    $`node --expose-gc ${wasmClient}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual ${wasmClient}`,
    $`bun ${workerClient} FFI ${service}`,
    $`bun ${workerClient} Node-API ${serviceAddon}`,
    $`node ${workerClient} Node-API ${serviceAddon}`,
    $`node ${workerClient} ${"own addon"} ${service}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-ffi --allow-read ${workerClient} FFI ${service}`,
    $`deno run ${isolated} --allow-read --allow-ffi ${workerClient} Node-API ${serviceAddon}`,
    $`bun ${spentClient} FFI ${service}`,
    $`bun ${spentClient} Node-API ${serviceAddon}`,
    $`node ${spentClient} Node-API ${serviceAddon}`.quiet(),
    $`node ${spentClient} ${"own addon"} ${service}`.quiet(),
    $`bun ${workerClient} ${"own addon"} ${service}`,
    $`deno run ${isolated} --allow-read --allow-ffi ${workerClient} ${"own addon"} ${service}`,
    $`deno run ${isolated} --allow-read --allow-ffi ${spentClient} FFI ${service}`,
    $`bun ${spentClient} Wasm ${serviceWasm}`,
    $`node ${spentClient} Wasm ${serviceWasm}`.quiet(),
    $`deno run ${isolated} --allow-read ${spentClient} Wasm ${serviceWasm}`,
    $`${bunWithCompiler} ${cClient} ${shapes} ${shapesOnce}`,
    // Only there does the first compilation wait for another program.
    ...(process.platform === "darwin"
      ? [$`${bunWithCompiler} ${compilerClient} ${shapes} ${dir}`]
      : []),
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
  return oldest ? everywhere() : [...current(), ...everywhere()];
}
