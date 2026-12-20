import { $ } from "bun";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import manifest from "../package.json";

// One build preserves shared module identity. Emit private declarations away
// from dist. Strict outside clients verify that the public types stand alone.
const entries = Object.keys(manifest.exports).map((key) => "src/" + key.slice(2) + ".ts");
await rm("dist", { recursive: true, force: true });
const types = await mkdtemp(join(tmpdir(), "native-boundary-types-"));
try {
  const js = Bun.build({
    entrypoints: entries,
    target: "node",
    splitting: true,
    outdir: "dist",
    packages: "external",
  });
  const declarations = $`tsc -p tsconfig.build.json --outDir ${types}`.nothrow();
  const [built, emitted] = await Promise.all([js, declarations]);
  if (!built.success) throw new AggregateError(built.logs, "Binding build failed.");
  if (emitted.exitCode) throw new Error("Cannot publish incomplete declarations.");
  await Promise.all(
    Object.values(manifest.exports).map(({ types: file }) =>
      copyFile(join(types, file.slice("./dist/".length)), file),
    ),
  );
} finally {
  await rm(types, { recursive: true, force: true });
}
