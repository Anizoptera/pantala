import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildRuntime } from "./java-programs";

// Writes the archive that a Java, Kotlin or Android project adds beside its generated classes.
const [folder] = process.argv.slice(2);
if (!folder) throw new Error("Pass the folder to write native-boundary.jar to.");
const dir = await mkdtemp(join(tmpdir(), "native-boundary-pack-java-"));
try {
  const file = resolve(folder, "native-boundary.jar");
  const jar = await buildRuntime(dir);
  await mkdir(folder, { recursive: true });
  await Bun.write(file, Bun.file(jar));
  console.log(file);
} finally {
  await rm(dir, { recursive: true, force: true });
}
