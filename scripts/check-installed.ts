import { $ } from "bun";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suffix } from "bun:ffi";
import { name, version } from "../package.json";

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
const dir = await mkdtemp(join(tmpdir(), "native-boundary-install-"));
try {
  // rustc names intermediate objects after the output stem on both targets.
  const library = join(dir, "native-scale." + suffix);
  const wasm = join(dir, "scale.wasm");
  const client = join(dir, "client.mts");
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
    Bun.write(
      join(dir, "package.json"),
      JSON.stringify({ type: "module", dependencies: { [name]: version } }),
    ),
  ]);
  await $`tar -xzf ${archive} -C ${installed} --strip-components 1`;
  await together([
    $`tsc --ignoreConfig --strict --declaration --emitDeclarationOnly --target es2022 --module nodenext --lib es2023 --types node --typeRoots node_modules/@types ${client}`,
    $`bun ${client} ${library} ${wasm}`,
    $`node ${client} ${library} ${wasm}`,
    $`deno run --no-prompt --cached-only --node-modules-dir=manual --allow-read=${wasm} --allow-ffi=${library} ${client} ${library} ${wasm}`,
  ]);
} finally {
  await rm(dir, { recursive: true, force: true });
}
