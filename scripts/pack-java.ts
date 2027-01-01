import { $ } from "bun";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { version } from "../package.json";
import { buildRuntime, kotlin } from "./java-programs";

// Writes a Maven repository with the archive that a Java, Kotlin or Android project adds beside its
// generated classes. One archive serves all of them. Coroutines would bring Kotlin into every Java
// program, so they come with a second name, which has no code of its own: two archives with classes
// in one package cannot both be Java modules.
const GROUP = "anizoptera";
const ARTIFACT = "pantala";

const [folder] = process.argv.slice(2);
if (!folder) throw new Error("Pass the folder of the Maven repository to write.");

async function describe(artifact: string, packaging: string, needs: [string, string, string][]) {
  const place = resolve(folder!, GROUP, artifact, version);
  await mkdir(place, { recursive: true });
  const file = join(place, `${artifact}-${version}`);
  const dependencies = needs.map(
    ([group, id, wanted]) => `
    <dependency>
      <groupId>${group}</groupId>
      <artifactId>${id}</artifactId>
      <version>${wanted}</version>
      <scope>compile</scope>
    </dependency>`,
  );
  await Bun.write(
    file + ".pom",
    `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>${GROUP}</groupId>
  <artifactId>${artifact}</artifactId>
  <version>${version}</version>
  <packaging>${packaging}</packaging>
  <dependencies>${dependencies.join("")}
  </dependencies>
</project>
`,
  );
  return file;
}

const dir = await mkdtemp(join(tmpdir(), "pantala-pack-java-"));
try {
  const { coroutines } = await kotlin();
  // What the archive is compiled against. An older one could lack something it calls.
  const compiled = await $`unzip -p ${coroutines} META-INF/kotlinx_coroutines_core.version`.text();
  const jar = await buildRuntime(dir);
  const archive = await describe(ARTIFACT, "jar", []);
  await Bun.write(archive + ".jar", Bun.file(jar));
  await describe(ARTIFACT + "-kotlin", "pom", [
    [GROUP, ARTIFACT, version],
    ["org.jetbrains.kotlinx", "kotlinx-coroutines-core", compiled.trim()],
  ]);
  console.log(`Java:   implementation("${GROUP}:${ARTIFACT}:${version}")`);
  console.log(`Kotlin: implementation("${GROUP}:${ARTIFACT}-kotlin:${version}")`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
