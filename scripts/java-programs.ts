import { $ } from "bun";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";

// JNA is optional for callers, so nothing installs it for them. Only the checks need it.
const JNA = "5.19.1";
const JNA_FILES = {
  "jna-5.19.1.jar": "4fb141dd8ef6b0585ffceea4bc49602fbc6312fa977e2c488794ea3e6aafecae",
  "jna-5.19.1.aar": "b57125cb7d16253f0d65a80f7d3a4c3664effa711b8bdbb7f87fb572ce1624ed",
};
const FEATURES = "java,chrono-impl,serde-json-impl";

export type Java = { version: number; home: string };

/** Every Java on this machine, one of each version, oldest first. */
export async function javas() {
  const folder = join(homedir(), ".sdkman/candidates/java");
  const homes = existsSync(folder) ? (await readdir(folder)).map((name) => join(folder, name)) : [];
  if (process.env.JAVA_HOME) homes.push(process.env.JAVA_HOME);
  const found = new Map<number, string>();
  for (const home of homes) {
    const release = Bun.file(join(home, "release"));
    if (!(await release.exists())) continue;
    const version = Number(/JAVA_VERSION="(?:1\.)?(\d+)/.exec(await release.text())?.[1]);
    if (version) found.set(version, home);
  }
  const all = [...found].map(([version, home]): Java => ({ version, home }));
  all.sort((a, b) => a.version - b.version);
  // The two sides of java.lang.foreign.
  const [oldest, newest] = [all[0], all.at(-1)];
  if (!oldest || !newest || oldest.version >= 22 || newest.version < 22)
    throw new Error("Install a Java below 22 and one from 22 on, for example with SDKMAN.");
  return { all, oldest, newest };
}

const environment = () => {
  // These would change every compiler and program without a word.
  const { JDK_JAVA_OPTIONS: _, JAVA_TOOL_OPTIONS: __, ...rest } = process.env;
  return rest;
};

export const run = (java: Java, tool: string, ...options: (string | string[])[]) =>
  $`${join(java.home, "bin", tool)} ${options.flat()}`.env(environment()).quiet();

const files = (folder: string, extension: string) =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(extension))
    .map((name) => join(folder, name));

/** Fetched once until the machine restarts, and only the exact file. */
export async function jna(kind: "jar" | "aar") {
  const name = `jna-${JNA}.${kind}` as keyof typeof JNA_FILES;
  const file = join(tmpdir(), "native-boundary-jna", name);
  const hash = async () =>
    new Bun.CryptoHasher("sha256").update(await Bun.file(file).bytes()).digest("hex");
  if (!existsSync(file) || (await hash()) !== JNA_FILES[name]) {
    const url = `https://repo1.maven.org/maven2/net/java/dev/jna/jna/${JNA}/${name}`;
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, answer);
    if ((await hash()) !== JNA_FILES[name]) throw new Error(`${name} is not the file we know.`);
  }
  return file;
}

/** What comes with the Kotlin compiler. */
export async function kotlin() {
  const compiler = Bun.which("kotlinc");
  if (!compiler) throw new Error("Install kotlinc, for example with SDKMAN.");
  const libraries = join(dirname(dirname(await $`realpath ${compiler}`.text())), "lib");
  const [standard, coroutines, annotations] = [
    "kotlin-stdlib",
    "kotlinx-coroutines-core-jvm",
    "annotations-13.0",
  ].map((name) => join(libraries, name + ".jar")) as [string, string, string];
  return { compiler, standard, coroutines, annotations };
}

const kotlinc = async (options: string[]) => {
  const { compiler } = await kotlin();
  await $`${compiler} -Werror -jvm-target 1.8 ${options}`.env(environment()).quiet();
};

/** The archive a program adds. It runs on every Java from 8 and on Android from 6. */
export async function buildRuntime(dir: string) {
  const { oldest, newest } = await javas();
  const classes = join(dir, "runtime");
  const newer = join(classes, "META-INF/versions/22");
  await mkdir(newer, { recursive: true });
  const old = ["-Xlint:all,-options", "-Werror", "-encoding", "UTF-8", "--release", "8"];
  await run(oldest, "javac", old, "-d", classes, files("java/src", ".java"));
  const [{ coroutines }, jnaJar] = await Promise.all([kotlin(), jna("jar")]);
  await Promise.all([
    run(
      oldest,
      "javac",
      old,
      "-cp",
      `${classes}:${jnaJar}`,
      "-d",
      classes,
      files("java/srcjna", ".java"),
    ),
    run(
      newest,
      "javac",
      [
        "-Xlint:all,-restricted",
        "-Werror",
        "-encoding",
        "UTF-8",
        "--release",
        "22",
        "-cp",
        classes,
        "-d",
        newer,
      ],
      files("java/src22", ".java"),
    ),
    kotlinc([
      "-Xexplicit-api=strict",
      "-cp",
      `${classes}:${coroutines}`,
      "-d",
      join(dir, "kotlin-runtime"),
      ...files("java/kotlin", ".kt"),
    ]),
  ]);
  const jar = join(dir, "native-boundary.jar");
  const manifest = join(dir, "manifest");
  await Bun.write(manifest, "Multi-Release: true\nAutomatic-Module-Name: nativeboundary\n");
  await run(
    newest,
    "jar",
    "--create",
    "--file",
    jar,
    "--manifest",
    manifest,
    "-C",
    classes,
    ".",
    "-C",
    join(dir, "kotlin-runtime"),
    ".",
    "-C",
    "java",
    "META-INF",
  );
  return jar;
}

/** The example service as a native library, for this machine or an Android device. */
export async function buildLibrary(
  file: string,
  target: string[] = [],
  env: Record<string, string> = {},
) {
  const options = ["--locked", "-p", "native-boundary", "--features", FEATURES, ...target];
  await buildExample("service", file, options, env);
}

async function buildExample(
  name: string,
  file: string,
  options: string[],
  env: Record<string, string> = {},
) {
  const lines =
    await $`cargo rustc ${options} --example ${name} --message-format=json -- -C strip=symbols`
      .cwd("rust")
      .env({ ...process.env, ...env })
      .quiet()
      .text();
  const built = lines
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { target?: { name: string }; filenames?: string[] })
    .findLast((message) => message.target?.name === name)?.filenames?.[0];
  if (!built) throw new Error(`Cargo built no ${name}.`);
  await Bun.write(file, Bun.file(built));
}

/** The Rust program that starts Java, and the classes it runs. */
export async function buildStarter(dir: string, jar: string) {
  const [generated, classes] = [join(dir, "hosted"), join(dir, "hosted-program")];
  const cargo = ["--locked", "-p", "native-boundary", "--features", "java"];
  await $`cargo test ${cargo} --example java_program`
    .cwd("rust")
    .env({
      ...process.env,
      TS_RS_EXPORT_DIR: join(dir, "ts-hosted"),
      NATIVE_BOUNDARY_JAVA: generated,
      NATIVE_BOUNDARY_PACKAGE: "hosted",
    })
    .quiet();
  const { oldest } = await javas();
  const program = join(dir, "java_program");
  await Promise.all([
    run(
      oldest,
      "javac",
      [
        "-Xlint:all,-options",
        "-Werror",
        "-encoding",
        "UTF-8",
        "--release",
        "8",
        "-cp",
        jar,
        "-d",
        classes,
      ],
      [...files(generated, ".java"), ...files("java/check-program", ".java")],
    ),
    buildExample("java_program", program, cargo),
  ]);
  await $`chmod +x ${program}`;
  return { program, classes };
}

/** Generate both languages from the example service and compile a program against each. */
export async function buildPrograms(dir: string, jar: string) {
  const [java, kt] = [join(dir, "java"), join(dir, "kt")];
  await $`cargo test --locked -p native-boundary --features ${FEATURES} --example service`
    .cwd("rust")
    .env({
      ...process.env,
      TS_RS_EXPORT_DIR: join(dir, "ts"),
      NATIVE_BOUNDARY_JAVA: java,
      NATIVE_BOUNDARY_KOTLIN: kt,
      NATIVE_BOUNDARY_PACKAGE: "demo",
    })
    .quiet();
  const { oldest } = await javas();
  const { coroutines } = await kotlin();
  const [forJava, forKotlin] = [join(dir, "java-program"), join(dir, "kotlin-program")];
  await Promise.all([
    run(
      oldest,
      "javac",
      [
        "-Xlint:all,-options",
        "-Werror",
        "-encoding",
        "UTF-8",
        "--release",
        "8",
        "-cp",
        jar,
        "-d",
        forJava,
      ],
      [...files(java, ".java"), ...files("java/check", ".java")],
    ),
    kotlinc([
      "-cp",
      `${jar}:${coroutines}`,
      "-d",
      forKotlin,
      ...files(kt, ".kt"),
      ...files("java/check-kotlin", ".kt"),
    ]),
  ]);
  return { java: forJava, kotlin: forKotlin };
}
