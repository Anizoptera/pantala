import { $ } from "bun";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import manifest from "../package.json";

// Bun resolves devDependencies for unpacked file: dependencies. Leave the
// compiler, install hooks and repository tooling out of consumer checkouts.
const { name, version, license, type, sideEffects, exports: entries } = manifest;
const directory = await mkdtemp(join(tmpdir(), "native-boundary-pack-"));
try {
  const output = process.argv[2] ?? process.cwd();
  await mkdir(join(directory, "dist"));
  // The export map is sufficient only while each entry is self-contained.
  // It omits private modules imported by the JS or its declarations.
  const files = ["LICENSE", ...Object.values(entries).flatMap((entry) => Object.values(entry))];
  await Promise.all([
    Bun.write(
      join(directory, "package.json"),
      JSON.stringify(
        { name, version, private: true, license, type, sideEffects, exports: entries },
        null,
        2,
      ) + "\n",
    ),
    ...files.map((file) => copyFile(file, join(directory, file))),
  ]);
  await $`bun pm pack --destination ${output}`.cwd(directory);
} finally {
  await rm(directory, { recursive: true, force: true });
}
