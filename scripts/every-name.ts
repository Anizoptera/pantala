import { $ } from "bun";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { requireCompiler } from "./blood-build";
import { buildRuntime, compileJava, compileKotlin } from "./java-programs";
import { together } from "./together";

// An author picks names for Rust and must never learn what a generator or another language uses. So
// every word of our generators, of our runtimes and of the languages becomes a name of the author's:
// a type, a field, a variant, an argument, a function, a method and a function that Rust asks for.
// Nobody adds a word here when a generator starts to use one, because the words come from its source.
const SOURCES = [
  "rust/crates/pantala/src/types/{classes,service}.rs",
  "rust/crates/pantala/src/types/classes/*.rs",
  "rust/crates/pantala/src/types/export/names.rs",
  "rust/crates/pantala/blood/**/*.blood",
  "java/src/**/*.java",
  "java/kotlin/**/*.kt",
];
/** What the languages give every value or keep for one place, which no source of ours has to mention. */
const LANGUAGES = `constructor prototype then toJSON valueOf hasOwnProperty __proto__ arguments eval name length
  caller apply bind call undefined NaN Infinity async await of get set type declare module namespace require is
  any unknown never object number string boolean symbol bigint using record permits sealed var yield value field
  it by dynamic file init param property receiver setparam where actual abstract annotation companion data expect
  external final infix inline inner internal lateinit open operator out override reified suspend tailrec vararg
  component1 copy clone equals hashCode getClass notify wait finalize values entries ordinal compareTo drop to_owned
  assert fail try scope spawn provide needs fails handle linear shareable layer service extern URL _2fa`;

/** Rust has its own opinion about these, and no raw spelling for the first ones. */
const NEVER = new Set(["self", "super", "crate", "_"]);
const RAW = new Set(
  `abstract as async await become box break const continue do dyn else enum extern false final fn for gen if impl
  in let loop macro match mod move mut override priv pub ref return static struct trait true try type typeof unsafe
  unsized use virtual where while yield`.split(/\s+/),
);
/** Calls on the service or an object that JavaScript would misread. The compiler refuses them by name. */
const REFUSED = new Set(["close", "then", "to_json"]);
/** In a signature the macro takes these for Rust's and ours, so an own type of that name comes in under another one. */
const READ = "String Vec Option Result Box Arc Rc Callback Stream Cancellation".split(" ");
/** An object is declared in the module itself, where no other name can stand in for it. */
const NO_OBJECT = new Set(["Self", ...READ]);

const chunk = <T>(all: T[], size: number) =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, at) =>
    all.slice(at * size, at * size + size),
  );
const lower = (word: string) => word.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
const upper = (word: string) =>
  word.replace(/(^|_)+([a-z0-9])/gi, (_all, _gap, letter: string) => letter.toUpperCase());
const rust = (word: string) => (RAW.has(word) ? "r#" + word : word);
/**
 * One of each that differ in nothing but case and `_`, because two of those are one name elsewhere.
 * The shortest stays: an author writes the plain word, and our escaped form of it would hide that one.
 */
const distinct = (all: Iterable<string>) => [
  ...new Map(
    [...all]
      .toSorted((a, b) => b.length - a.length)
      .map((word) => [word.replaceAll("_", "").toLowerCase(), word]),
  ).values(),
];

async function words() {
  const found = new Set(LANGUAGES.split(/\s+/));
  for (const pattern of SOURCES) {
    const files = [...new Bun.Glob(pattern).scanSync()];
    if (files.length === 0) throw new Error(`${pattern} names no file.`);
    for (const file of files) {
      let code = (await Bun.file(file).text()).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, " ");
      // Of a generator only the text it writes. What Rust calls the pieces reaches no other language.
      if (file.endsWith(".rs"))
        code = [...code.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
          .map(([, text]) => text!.replace(/\\./g, " "))
          .join(" ");
      // Of a runtime what others can see. Its locals were compiled long before the author came.
      else
        code =
          code.match(/^.*\b(public|protected|pub|class|interface|fun)\b.*$/gm)?.join(" ") ?? "";
      for (const [word] of code.matchAll(/[A-Za-z_]\w*/g)) found.add(word);
    }
  }
  const names = [...found].map(lower).filter((word) => !NEVER.has(word) && !/^_+$/.test(word));
  // Constants keep their capitals: `URL` is a class and `url` a function beside it.
  const types = [...found].filter((word) => /^[A-Z][A-Za-z0-9]*$/.test(word));
  return {
    names: distinct(names).toSorted(),
    types: distinct([...types, ...names.map(upper)].filter((word) => /^[A-Z]/.test(word)))
      .filter((word) => word !== "Self")
      .toSorted(),
  };
}

/**
 * Each word names a module, with an object in it that is called the same, as in `mod reader` with its
 * `Reader`. It is a crate of its own, because in one package no two classes can have one name.
 */
async function modules() {
  const { names } = await words();
  // Their object would be called like something the macro reads as Rust's.
  const free = names.filter(
    (name) => /^[A-Z]\w*$/.test(upper(name)) && !NO_OBJECT.has(upper(name)),
  );
  return [
    "#![allow(warnings)]",
    ...names.map((name) => {
      const object = free.includes(name)
        ? `pub struct ${upper(name)}; impl ${upper(name)} { pub fn size(&self) -> u8 { 1 } } pub fn open() -> ${upper(name)} { ${upper(name)} }`
        : "pub fn open() -> u8 { 1 }";
      return `#[::pantala::calls::export] pub mod ${rust(name)} { ${object} }`;
    }),
  ].join("\n");
}

async function values() {
  const { names, types } = await words();
  const derived = "#[derive(::serde::Serialize, ::serde::Deserialize, ::pantala::types::TS)]";
  const out = ["#![allow(warnings)]", "use pantala::calls;", "pub mod given {"];
  out.push(...types.map((name) => `${derived} pub struct ${name} { pub inside: u8 }`), "}");

  chunk(names, 40).forEach((group, at) => {
    const fields = group.map((name) => `pub ${rust(name)}: u8`);
    const cases = group.map((name, i) => `Case${i} { ${rust(name)}: String }`);
    out.push(
      `${derived} pub struct Fields${at} { ${fields.join(", ")} }`,
      `${derived} #[serde(tag = "kind__")] pub enum Cases${at} { ${cases.join(", ")} }`,
    );
  });
  chunk(names, 60).forEach((group, at) => {
    const free = group.filter((name) => !REFUSED.has(name));
    const asked = free.map(
      (name) => `fn ${rust(name)}(&self, ${rust(name)}: u8) -> Result<u8, calls::CallbackFailed>;`,
    );
    out.push(
      `#[calls::implemented_by_caller] pub trait Asked${at}: Send + Sync { ${asked.join(" ")} }`,
      `#[calls::export] pub mod words${at} { use super::*;`,
      `pub struct Holder${at}(u8);`,
      `pub fn x_holder(asked: std::sync::Arc<dyn Asked${at}>) -> Holder${at} { Holder${at}(1) }`,
      ...free.map((name) => `pub fn ${rust(name)}() -> u8 { 1 }`),
      `impl Holder${at} {`,
      ...free.map((name) => `pub fn ${rust(name)}(&self) -> u8 { 1 }`),
      "}",
    );
    chunk(group, 12).forEach((some, i) => {
      const given = some.map((name) => `${rust(name)}: String`).join(", ");
      const lent = some.map((name) => `${rust(name)}: calls::Callback<(u8,), u8>`).join(", ");
      out.push(
        `pub fn x_given${i}(${given}) -> u8 { 1 }`,
        `pub async fn x_later${i}(${given}) -> u8 { 1 }`,
        `pub fn x_lent${i}(${lent}) -> u8 { 1 }`,
      );
    });
    if (at === 0)
      for (let of = 0; of * 40 < names.length; of++)
        out.push(
          `pub fn x_fields${of}(it: Fields${of}) -> Fields${of} { it }`,
          `pub fn x_cases${of}(it: Vec<Cases${of}>) -> Vec<Cases${of}> { it }`,
        );
    out.push("}");
  });

  chunk(types, 30).forEach((group, at) => {
    const capitals = group.filter((name) => name === name.toUpperCase());
    // A variant without content whose constant is the class that another variant holds.
    const beside = capitals.map(
      (name) => `${upper(name.toLowerCase())}, Of${name}(given::${name})`,
    );
    const inside = group.map((name) => `${name}(given::${name})`);
    out.push(
      `${derived} pub enum Plain${at} { ${group.join(", ")} }`,
      `${derived} pub enum Inside${at} { ${inside.join(", ")} }`,
      `${derived} pub enum Beside${at} { None__, ${beside.join(", ")} }`,
      `#[calls::export] pub mod types${at} { use super::*;`,
    );
    for (const name of ["Plain", "Inside", "Beside"])
      out.push(`pub fn x_${name.toLowerCase()}(it: ${name}${at}) -> ${name}${at} { it }`);
    // Each type beside a function of its own name.
    for (const name of group.filter((one) => READ.includes(one)))
      out.push(`use given::${name} as Own${name};`);
    const functions = group.map(lower).filter((own) => !NEVER.has(own) && !REFUSED.has(own));
    out.push(...functions.map((own) => `pub fn ${rust(own)}() -> u8 { 1 }`));
    chunk(group, 8).forEach((some, i) => {
      const them = some.map((name) => (READ.includes(name) ? `Own${name}` : `given::${name}`));
      out.push(
        `pub fn x_types${i}(${them.map((name, of) => `it${of}: ${name}`).join(", ")}) {}`,
        `pub fn x_lent${i}(it: calls::Callback<(${them.join(", ")},), ${them[0]}>) {}`,
      );
    });
    out.push("}");
  });
  console.log(`${names.length} names and ${types.length} types`);
  return out.join("\n");
}

/** Every language compiles crates whose author used up all the names. */
export async function everyName(languages: "java" | "blood") {
  await together([compiled(languages, values), compiled(languages, modules)]);
}

async function compiled(languages: "java" | "blood", crate: () => Promise<string>) {
  const dir = await mkdtemp(join(tmpdir(), `pantala-names-${process.pid}-`));
  const at = (name: string) => join(dir, name);
  const repository = process.cwd();
  try {
    const features = languages === "java" ? '["java"]' : '["blood"]';
    const library = join(repository, "rust/crates/pantala");
    await mkdir(at("src"));
    await Bun.write(at("src/lib.rs"), await crate());
    await Bun.write(
      at("Cargo.toml"),
      `[package]\nname = "every_name_of_${crate.name}"\nversion = "0.0.0"\nedition = "2024"\n[dependencies]\nserde = { version = "1", features = ["derive"] }\npantala = { path = "${library}", features = ${features} }\n[profile.dev]\ndebug = false\n[workspace]\n`,
    );
    await Promise.all(
      ["rust/Cargo.lock", "rust-toolchain.toml"].map((name) =>
        Bun.write(at(basename(name)), Bun.file(name)),
      ),
    );
    const { target_directory } = await $`cargo metadata --no-deps --format-version 1`
      .cwd("rust")
      .json();
    await $`cargo test --quiet --lib`
      .cwd(dir)
      .quiet()
      .env({
        ...process.env,
        CARGO_TARGET_DIR: target_directory,
        TS_RS_EXPORT_DIR: at("ts"),
        ...(languages === "java"
          ? { PANTALA_JAVA: at("java"), PANTALA_KOTLIN: at("kt") }
          : { PANTALA_BLOOD: at("blood") }),
      });
    if (languages === "java") {
      const jar = await buildRuntime(dir);
      await together([
        typescript(dir),
        compileJava([at("java")], jar, at("java-classes")),
        compileKotlin([at("kt")], jar, at("kotlin-classes")),
      ]);
    } else {
      await requireCompiler();
      const members = `Workspace { members: ["bindings", "pantala"] }\n`;
      await Bun.write(at("blood/workspace.blood"), members);
      const env = { ...process.env, XDG_CACHE_HOME: at("cache") };
      await $`blood check`.cwd(at("blood")).env(env).quiet();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function typescript(dir: string) {
  await Bun.write(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        module: "preserve",
        noEmit: true,
        strict: true,
        target: "esnext",
        lib: ["esnext"],
        types: ["bun"],
        typeRoots: [join(process.cwd(), "node_modules/@types")],
        paths: { "@anizoptera/pantala/*": [join(process.cwd(), "src/*.ts")] },
      },
      include: ["ts/**/*.ts"],
    }),
  );
  await $`bun node_modules/typescript/bin/tsc -p ${dir}`.quiet();
}

if (import.meta.main) {
  const failed: unknown[] = [];
  for (const languages of ["blood", "java"] as const)
    await everyName(languages).catch((error) =>
      failed.push(...(error instanceof AggregateError ? error.errors : [error])),
    );
  for (const error of failed)
    console.error(error instanceof $.ShellError ? `${error.stdout}${error.stderr}` : error);
  process.exit(failed.length ? 1 : 0);
}
