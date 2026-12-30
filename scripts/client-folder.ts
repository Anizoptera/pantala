import { $ } from "bun";
import assert from "node:assert/strict";
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { name, version } from "../package.json";
import { buildBlood } from "./blood-build";
import { buildExample } from "./cargo-example";
import { clientFiles } from "./installed-clients";
import { together } from "./together";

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

/** How to build for a system other than this one. */
export interface OtherSystem {
  /** How the names of its libraries end. */
  ending: string;
  cc: string[];
  cargo: string[];
  env: Record<string, string>;
}

/**
 * Fill `dir` with the packed library, the clients and everything they load, for installed-clients.ts.
 * The Blood library is always one of this machine, because its function table is read by loading it.
 */
export async function fillClientFolder(dir: string, other?: OtherSystem) {
  const files = clientFiles(dir, other?.ending);
  const { service, shapes, serviceWasm, serviceWasi } = files;
  const installed = join(dir, "node_modules", name);
  const archive = join(dir, name + "-" + version + ".tgz");
  // A cross build names its own linker, and the C fixtures need the same one.
  const cc = other?.cc ?? [(process.env.CARGO_BUILD_TARGET && process.env.CC) || "cc"];
  const blood = buildBlood(dir);
  await together([
    blood,
    $`bun run pack:local ${dir}`.quiet(),
    mkdir(installed, { recursive: true }),
    $`cp ${[...new Bun.Glob("scripts/*.mts").scanSync()]} ${dir}/`,
    $`${cc} -shared -fPIC -O1 -Wall -Werror scripts/shapes.c -o ${shapes}`.then(() =>
      Promise.all(files.shapesOnce.map((copy) => copyFile(shapes, copy))),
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
      const native = (file: string, ...options: string[]) =>
        buildExample("service", file, [...cargo, ...options, ...(other?.cargo ?? [])], other?.env);
      await native(service);
      await copyFile(service, files.serviceAddon);
      // Another crate in the same build can turn these on, and then serde_json carries every number
      // and every object another way.
      const exact = "serde_json/arbitrary_precision,serde_json/preserve_order";
      await native(files.serviceExact, "--features", exact);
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
  const { bloodTable } = await import(join(installed, "dist/blood.js"));
  await Bun.write(join(dir, "crashTable.ts"), await bloodTable(await blood, "crash_signatures"));
}
