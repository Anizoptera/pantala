import { $ } from "bun";
import { copyFile, cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import manifest from "../package.json";

// Bun resolves devDependencies for unpacked file: dependencies. Leave the
// compiler, install hooks and repository tooling out of consumer checkouts.
const { name, version, license, type, sideEffects, engines, exports: entries } = manifest;
const directory = await mkdtemp(join(tmpdir(), "native-boundary-pack-"));
try {
  const output = process.argv[2] ?? process.cwd();
  await Promise.all([
    Bun.write(
      join(directory, "package.json"),
      JSON.stringify(
        { name, version, private: true, license, type, sideEffects, engines, exports: entries },
        null,
        2,
      ) + "\n",
    ),
    copyFile("LICENSE", join(directory, "LICENSE")),
    // Shared JS chunks need not be public entries.
    cp("dist", join(directory, "dist"), { recursive: true }),
  ]);
  await $`bun pm pack --destination ${output}`.cwd(directory);
} finally {
  await rm(directory, { recursive: true, force: true });
}
