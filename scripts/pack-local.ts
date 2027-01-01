import { $ } from "bun";
import { copyFile, cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import manifest from "../package.json";

// This archive is the npm package. Bun resolves devDependencies for unpacked file: dependencies. Leave
// the compiler, install hooks and repository tooling out of consumer checkouts. The manifest here stays
// private, so nobody publishes those by running `publish` in the repository.
const {
  private: _,
  files: _files,
  scripts: _scripts,
  devDependencies: _tools,
  ...shipped
} = manifest;
const directory = await mkdtemp(join(tmpdir(), "pantala-pack-"));
try {
  const output = process.argv[2] ?? process.cwd();
  await Promise.all([
    Bun.write(join(directory, "package.json"), JSON.stringify(shipped, null, 2) + "\n"),
    ...["LICENSE", "README.md"].map((file) => copyFile(file, join(directory, file))),
    // Shared JS chunks need not be public entries.
    cp("dist", join(directory, "dist"), { recursive: true }),
  ]);
  await $`bun pm pack --destination ${output}`.cwd(directory);
} finally {
  await rm(directory, { recursive: true, force: true });
}
