import { $ } from "bun";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildLibrary,
  buildPrograms,
  buildRuntime,
  javas,
  jna,
  kotlin,
  run,
} from "./java-programs";
import { together, withoutSurvivors } from "./together";

// Calls one generated service from Java and Kotlin on Android, once as compiled and once shrunk
// the way a released app is. It uses the running emulators. A phone belongs to somebody, so it is
// used only when its serial number is given: bun run check:android <serial> …
const OLDEST = 23;
const RUST = {
  "arm64-v8a": ["aarch64-linux-android", "aarch64-linux-android"],
  x86_64: ["x86_64-linux-android", "x86_64-linux-android"],
  "armeabi-v7a": ["armv7-linux-androideabi", "armv7a-linux-androideabi"],
  x86: ["i686-linux-android", "i686-linux-android"],
} as const;
type Abi = keyof typeof RUST;

const sdk =
  process.env.ANDROID_HOME ??
  join(homedir(), process.platform === "darwin" ? "Library/Android/sdk" : "Android/Sdk");
const newest = async (folder: string, stable = /^[\d.]+$/) => {
  const names = (await readdir(join(sdk, folder)))
    .filter((name) => stable.test(name.replace(/^android-/, "")))
    .toSorted(new Intl.Collator("en", { numeric: true }).compare);
  const last = names.at(-1);
  if (!last) throw new Error(`Install ${folder} with the Android SDK manager.`);
  return join(sdk, folder, last);
};
const adb = join(sdk, "platform-tools/adb");
const shell = async (device: string, command: string) =>
  (await $`${adb} -s ${device} shell ${command}`.quiet().nothrow().text()).replaceAll("\r", "");

const dir = await mkdtemp(join(tmpdir(), `native-boundary-android-${process.pid}-`));
try {
  await withoutSurvivors(dir, check());
} finally {
  await rm(dir, { recursive: true, force: true });
}

async function devices() {
  const running = (await $`${adb} devices`.quiet().text()).matchAll(/^(\S+)\tdevice$/gm);
  const asked = process.argv.slice(2);
  const names = [...running]
    .map(([, name]) => name as string)
    .filter((name) => (asked.length ? asked.includes(name) : name.startsWith("emulator-")));
  const missing = asked.filter((name) => !names.includes(name));
  if (missing.length || !names.length)
    throw new Error(`No running device ${missing.join(", ") || "found. Start an emulator"}.`);
  return Promise.all(
    names.map(async (name) => {
      const said = await shell(name, "getprop ro.build.version.sdk; getprop ro.product.cpu.abi");
      const [version, abi] = said.trim().split("\n") as [string, Abi];
      if (!(abi in RUST)) throw new Error(`${name} has the unknown processor ${abi}.`);
      return { name, version: Number(version), abi };
    }),
  );
}

async function check() {
  const found = await devices();
  const [
    { newest: java },
    jnaArchive,
    { standard, coroutines, annotations },
    tools,
    platform,
    ndk,
  ] = await Promise.all([
    javas(),
    jna("aar"),
    kotlin(),
    newest("build-tools"),
    newest("platforms"),
    newest("ndk"),
  ]);
  const jnaFiles = join(dir, "jna");
  await $`unzip -q ${jnaArchive} -d ${jnaFiles}`;
  const jnaJar = join(jnaFiles, "classes.jar");

  const compilers = (await readdir(join(ndk, "toolchains/llvm/prebuilt")))[0] as string;
  const library = (abi: Abi) => join(dir, `libservice-${abi}.so`);
  async function libraries() {
    // One after another: Cargo lets only one build into its folder at a time.
    for (const abi of new Set(found.map((device) => device.abi))) {
      const [target, clang] = RUST[abi];
      const linker = join(ndk, "toolchains/llvm/prebuilt", compilers, "bin", clang + OLDEST);
      // oxlint-disable-next-line no-await-in-loop
      await buildLibrary(library(abi), ["--target", target], {
        [`CARGO_TARGET_${target.toUpperCase().replaceAll("-", "_")}_LINKER`]: linker + "-clang",
      });
    }
  }
  const [jar] = await Promise.all([buildRuntime(dir), libraries()]);
  const programs = await buildPrograms(dir, jar);

  // The compiler of Android, and the one that also removes and renames.
  const d8 = join(tools, "lib/d8.jar");
  const convert = async (name: string, classes: string, jars: string[], shrunk: boolean) => {
    const own = join(dir, `${name}.jar`);
    if (!shrunk) await run(java, "jar", "--create", "--file", own, "-C", classes, ".");
    const file = join(dir, `${name}${shrunk ? "-shrunk" : ""}-dex.jar`);
    const rules = join(dir, `${name}.pro`);
    // Rust finds the second by its name, which no compiler of Java can see.
    const main =
      `-keep class check.Client* { public static void main(java.lang.String[]); }\n` +
      `-keep class check.OnlyForRust { *; }\n`;
    // Every archive brings the rules it needs. The build of an app collects them the same way.
    const brought = await Promise.all(
      jars.map((one) => $`unzip -p ${one} ${"META-INF/proguard/*"}`.quiet().nothrow().text()),
    );
    if (shrunk) await Bun.write(rules, main + brought.join("\n"));
    const which = shrunk ? "com.android.tools.r8.R8" : "com.android.tools.r8.D8";
    const options = ["--release", "--min-api", `${OLDEST}`, "--lib", join(platform, "android.jar")];
    if (shrunk) options.push("--pg-conf", rules);
    await run(java, "java", "-cp", d8, which, options, "--output", file, own, jars);
    return file;
  };
  const shapes = async (name: string, classes: string, jars: string[]) => {
    const plain = await convert(name, classes, jars, false);
    return [plain, await convert(name, classes, jars, true)] as const;
  };
  const [forJava, forKotlin] = await Promise.all([
    shapes("client", programs.java, [jar, jnaJar]),
    shapes("client-kotlin", programs.kotlin, [jar, standard, coroutines, annotations]),
  ]);

  await together(
    found.map(async ({ name, version, abi }) => {
      const home = "/data/local/tmp/native-boundary-check";
      const push = [...forJava, ...forKotlin, join(jnaFiles, "jni", abi, "libjnidispatch.so")];
      await shell(name, `rm -rf ${home}; mkdir -p ${home}`);
      try {
        await $`${adb} -s ${name} push ${push} ${home}/`.quiet();
        await $`${adb} -s ${name} push ${library(abi)} ${home}/libservice.so`.quiet();
        const jnaOptions = `-Djna.nosys=true -Djna.boot.library.path=${home} -Djna.tmpdir=${home}`;
        for (const [at, kind] of ["", " shrunk"].entries())
          for (const [file, main, route] of [
            [forJava[at], "check.Client", "JNI"],
            [forJava[at], "check.Client", "JNA"],
            [forKotlin[at], "check.ClientKt", "JNI"],
          ] as const) {
            const path = `${home}/${file?.split("/").at(-1)}`;
            const start = `CLASSPATH=${path} app_process -Xcheck:jni ${jnaOptions} ${home} ${main}`;
            // One program at a time, because they measure how threads get along.
            // oxlint-disable-next-line no-await-in-loop
            const said = await shell(
              name,
              `cd ${home}; ${start} ${home}/libservice.so ${route} 2>&1; echo "ended with $?"`,
            );
            if (!said.includes("PASSED") || !said.trimEnd().endsWith("ended with 0"))
              throw new Error(
                `Android ${version} ${main} ${route}${kind}:\n${said}` +
                  // The system ends a program that threw, and only its log says what was thrown.
                  (await shell(name, "logcat -d -t 60 AndroidRuntime:E *:S")),
              );
            const last = said.split("\n").findLast((line) => line.includes("PASSED"));
            console.log(`Android ${version} ${abi}${kind}: ${last}`);
          }
      } finally {
        await shell(name, `rm -rf ${home}`);
      }
    }),
  );
}
