import { $ } from "bun";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Rust tests compare text. Only a TypeScript compiler can tell whether every file they export is
// valid and whether its imports resolve, so compile the whole folder beside a real client.
const dir = await mkdtemp(join(tmpdir(), "native-boundary-exports-"));
try {
  await $`cd rust && cargo test --locked --all-features`.env({
    ...process.env,
    TS_RS_EXPORT_DIR: dir,
  });
  // Without exports the compiler would check the client alone and pass.
  const written = (await readdir(dir, { recursive: true })).filter((file) => file.endsWith(".ts"));
  if (written.length === 0)
    throw Error("The Rust tests exported no TypeScript. Check TS_RS_EXPORT_DIR.");
  const client = join(dir, "client.mts");
  await copyFile("scripts/exports-client.mts", client);
  await Bun.write(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        module: "preserve",
        noEmit: true,
        strict: true,
        target: "esnext",
        // Generated services import the public types. Read them from source, which needs no build.
        paths: { "native-boundary/*": [join(process.cwd(), "src/*.ts")] },
        typeRoots: [join(process.cwd(), "node_modules/@types")],
        lib: ["esnext"],
        types: ["bun"],
      },
      include: ["**/*.ts", "client.mts"],
    }),
  );
  await Promise.all([$`bun node_modules/typescript/bin/tsc -p ${dir}`, $`bun ${client}`]);
} finally {
  await rm(dir, { recursive: true, force: true });
}
