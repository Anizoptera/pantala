import { $ } from "bun";
import { mkdir, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { engines } from "../package.json";
import crates from "../rust/Cargo.toml";

const { platform, arch } = process;
const cpu = arch === "arm64" ? "aarch64" : "x86_64";
const archives = {
  bun: (version: string) =>
    `https://github.com/oven-sh/bun/releases/download/bun-v${version}/bun-${platform}-${arch === "arm64" ? "aarch64" : "x64"}.zip`,
  deno: (version: string) =>
    `https://github.com/denoland/deno/releases/download/v${version}/deno-${cpu}-${platform === "darwin" ? "apple-darwin" : "unknown-linux-gnu"}.zip`,
  node: (version: string) =>
    `https://nodejs.org/dist/v${version}/node-v${version}-${platform}-${arch}.tar.gz`,
};

async function fetchHost(dir: string, host: keyof typeof archives, version: string) {
  const to = join(dir, "hosts", host + "-" + version);
  await mkdir(to, { recursive: true });
  const url = archives[host](version);
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}.`);
  const file = join(to, "archive");
  await Bun.write(file, answer);
  await (url.endsWith(".zip")
    ? $`unzip -qj ${file} -d ${to}`
    : $`tar -xzf ${file} -C ${to} --strip-components 2 node-v${version}-${platform}-${arch}/bin/node`);
  const said = await $`${join(to, host)} --version`.text();
  if (!said.includes(version)) throw new Error(`${url} brought ${said}`);
  return to;
}

const oldest = (host: keyof typeof engines) => engines[host].replace(">=", "");

/**
 * Put the oldest versions that package.json promises before the current ones on `PATH`, for every
 * program started from here on. Gives the oldest Bun that has a working C compiler.
 */
export async function useOldestHosts(dir: string) {
  const [bun, node, deno, compiler] = await Promise.all([
    fetchHost(dir, "bun", oldest("bun")),
    fetchHost(dir, "node", oldest("node")),
    fetchHost(dir, "deno", oldest("deno")),
    fetchHost(dir, "bun", "1.4.5"),
  ]);
  // The oldest Node.js runs neither TypeScript nor `using`. All three get the same JavaScript, under
  // the names the files import.
  const sources = (await readdir(dir)).filter((name) => /\.m?ts$/.test(name));
  await $`tsc --ignoreConfig --noCheck --target es2022 --module nodenext --rootDir . --outDir js ${sources}`.cwd(
    dir,
  );
  await Promise.all(
    sources.map((name) => rename(join(dir, "js", name.replace(/ts$/, "js")), join(dir, name))),
  );
  const hooks = `export const load = async (url, context, next) => next(url, /\\.m?ts$/.test(url) ? { ...context, format: "module" } : context);`;
  const register = `import { register } from "node:module"; register(${JSON.stringify("data:text/javascript," + encodeURIComponent(hooks))});`;
  process.env.NODE_OPTIONS = "--import=data:text/javascript," + encodeURIComponent(register);
  process.env.PATH = [bun, node, deno, process.env.PATH].join(":");
  return join(compiler, "bun");
}

/**
 * Compile with the oldest Rust that Cargo.toml promises, which knows no newer syntax. The examples hold
 * what the macros write into the crate of a consumer.
 */
export async function checkOldestRust(dir: string) {
  const rust: string = crates.workspace.package["rust-version"];
  const env = { ...process.env, RUSTUP_HOME: join(dir, "hosts", "rust"), RUSTUP_TOOLCHAIN: rust };
  await $`rustup toolchain install ${rust} --profile minimal --no-self-update`.env(env).quiet();
  const check = (features: string, ...what: string[]) =>
    $`cargo check --locked -p native-boundary --features ${features} ${what}`.cwd("rust").env(env);
  await check("types");
  await check("java,blood,chrono-impl,serde-json-impl", "--examples");
}
