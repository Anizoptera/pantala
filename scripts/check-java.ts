import { $ } from "bun";
import { suffix } from "bun:ffi";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildLibrary,
  buildPrograms,
  buildRuntime,
  buildStarter,
  javas,
  jna,
  kotlin,
  run,
} from "./java-programs";
import { everyName } from "./every-name";
import { together, withoutSurvivors } from "./together";

// Calls one generated service from Java and Kotlin, through every way into it, on every Java this
// machine has. The archive is the one a program would add.
const AT_ONCE = 3;

const dir = await mkdtemp(join(tmpdir(), `native-boundary-java-${process.pid}-`));
try {
  await withoutSurvivors(dir, together([check(), everyName("java")]));
} finally {
  await rm(dir, { recursive: true, force: true });
}

async function check() {
  const library = join(dir, "libservice." + suffix);
  const [{ all, oldest, newest }, jnaJar, { standard, coroutines }] = await Promise.all([
    javas(),
    jna("jar"),
    kotlin(),
  ]);
  const [jar] = await Promise.all([buildRuntime(dir), buildLibrary(library)]);
  const programs = await buildPrograms(dir, jar);
  const starter = await buildStarter(dir, jar);

  type Program = { java: (typeof all)[number]; route: string; kotlin?: boolean };
  const waiting: Program[] = all.flatMap((java) =>
    ["JNI", "JNA", ...(java.version >= 22 ? ["FOREIGN"] : [])].map((route) => ({ java, route })),
  );
  waiting.push(
    { java: oldest, route: "JNI", kotlin: true },
    { java: oldest, route: "JNA", kotlin: true },
    { java: newest, route: "FOREIGN", kotlin: true },
  );
  async function runNext(): Promise<void> {
    const next = waiting.shift();
    if (!next) return;
    const { java, route } = next;
    const path = next.kotlin
      ? [jar, programs.kotlin, jnaJar, standard, coroutines]
      : [jar, programs.java, jnaJar];
    const options = route === "JNI" ? ["-Xcheck:jni"] : [];
    if (java.version >= 22) options.push("--enable-native-access=ALL-UNNAMED");
    const main = next.kotlin ? "check.ClientKt" : "check.Client";
    const result = await run(
      java,
      "java",
      options,
      "-cp",
      path.join(":"),
      main,
      library,
      route,
    ).nothrow();
    const said = result.stdout.toString();
    // The program ends on its own. Java reports a wrong use of JNI without stopping.
    if (result.exitCode || !said.includes("PASSED") || /^(WARNING|FATAL)/m.test(said))
      throw new Error(
        `Java ${java.version} ${route} ended with ${result.exitCode}.\n${said}${result.stderr}`,
      );
    console.log(`Java ${java.version}: ${said.trim().split("\n").at(-1)}`);
    await runNext();
  }
  await together(Array.from({ length: AT_ONCE }, runNext));
  // Compiled code hides most places where a stack can end.
  const path = [jar, programs.java, jnaJar].join(":");
  const allowed = ["--enable-native-access=ALL-UNNAMED"];
  await together([
    ...all.map(async (java) => {
      const said = await run(java, "java", ["-Xint"], "-cp", path, "nativeboundary.Spent").text();
      console.log(`Java ${java.version}: ${said.trim()}`);
    }),
    ...(
      [
        [oldest, "JNI", ["-Xint"]],
        [oldest, "JNA", ["-Xint"]],
        // Compiled frames are so small that the end also falls into the clean-up of a call.
        [oldest, "JNI", []],
        [newest, "FOREIGN", ["-Xint", ...allowed]],
      ] as const
    ).map(async ([java, route, options]) => {
      const ran = await run(
        java,
        "java",
        [...options],
        "-cp",
        path,
        "check.Spent",
        library,
        route,
      ).nothrow();
      if (ran.exitCode) throw new Error(`${route}: ${ran.stdout}${ran.stderr}`);
      console.log(`Java ${java.version} ${route}: ${ran.stdout.toString().trim()}`);
    }),
    // Rust asks for some stack before it calls Java there. A small one must still do.
    run(
      newest,
      "java",
      ["-Xss256k", ...allowed],
      "-cp",
      path,
      "check.Client",
      library,
      "FOREIGN",
      "functions",
    ),
  ]);
  await together(
    all.map(async ({ version, home }) => {
      const classes = [starter.classes, jar].join(":");
      const result = await $`${starter.program} ${home} ${classes}`.quiet().nothrow();
      const said = result.stdout.toString();
      if (result.exitCode || !said.includes("PASSED") || /^(WARNING|FATAL)/m.test(said))
        throw new Error(
          `Rust with Java ${version} ended with ${result.exitCode}.\n${said}${result.stderr}`,
        );
      console.log(`Java ${version}: ${said.trim().split("\n").at(-1)}`);
    }),
  );
}
