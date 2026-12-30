import { $ } from "bun";
import { copyFile, mkdir } from "node:fs/promises";
import { suffix } from "bun:ffi";
import { join } from "node:path";

// The first three pages belong to the stack and the data. What the client lends without getting it
// back then runs into this limit, while a module without one would grow and hide the loss.
const pages = 48;

/**
 * Build blood-crash.blood with the pinned Blood compiler, as a native library and as a module.
 * `BLOOD_BUILDS` names a folder that already holds both, for a machine that cannot run the compiler.
 */
export async function buildBlood(dir: string) {
  const given = process.env.BLOOD_BUILDS;
  const from = given ?? join(dir, "blood");
  if (!given) {
    await requireCompiler();
    await mkdir(from);
    await copyFile("scripts/blood-crash.blood", join(from, "crash.blood"));
    await Bun.write(
      join(from, "package.blood"),
      `Package { name: "crash", ffi: Ffi { symbols: ["crash_*", "@indirect"] } }`,
    );
    // Rust brings the linker that the module needs. Blood refuses a cache inside its package.
    const rust = await $`rustc --print sysroot --print host-tuple`.cwd("rust").text();
    const [sysroot, host] = rust.trim().split("\n");
    const env = {
      ...process.env,
      XDG_CACHE_HOME: join(dir, "blood-cache"),
      BLOOD_WASM_LD: `${sysroot}/lib/rustlib/${host}/bin/gcc-ld/wasm-ld`,
    };
    const build = (...options: string[]) =>
      $`blood build crash --emit cdylib ${options}`.cwd(from).env(env).quiet();
    await build("-o", "crash." + suffix);
    await build("--target", "wasm32-unknown-unknown", "-o", "crash.wasm");
  }
  const module = join(dir, "blood.wasm");
  await Bun.write(module, limited(await Bun.file(join(from, "crash.wasm")).bytes()));
  return { library: join(from, "crash." + suffix), module };
}

async function requireCompiler() {
  const pinned = /^blood (.+)$/m.exec(await Bun.file(".tool-versions").text())?.[1];
  const found = await $`blood --version`.quiet().nothrow();
  const version = found.stdout.toString().split(" ")[1];
  if (version !== pinned)
    throw new Error(
      `Put blood ${pinned} on PATH, found ${version ?? "none"}. https://github.com/anomalyco/blood/releases/tag/v${pinned}`,
    );
}

/** Give the module's memory an upper limit. Blood has no option for it. */
function limited(module: Uint8Array) {
  let at = 8;
  while (at < module.length) {
    const id = module[at];
    const [size, body] = number(module, at + 1);
    if (id === 5) {
      // One memory without a limit, then its smallest size.
      if (module[body] !== 1 || module[body + 1] !== 0)
        throw new Error("Blood changed how it declares the memory of a module.");
      const least = module.subarray(body + 2, body + size);
      const memory = [5, least.length + 3, 1, 1, ...least, pages];
      return Buffer.concat([
        module.subarray(0, at),
        Uint8Array.from(memory),
        module.subarray(body + size),
      ]);
    }
    at = body + size;
  }
  throw new Error("The Blood module has no memory of its own.");
}

/** WebAssembly writes a number seven bits at a time, the lowest first. */
function number(bytes: Uint8Array, at: number): [value: number, next: number] {
  let value = 0;
  for (let shift = 0; ; shift += 7) {
    const byte = bytes[at++]!;
    value |= (byte & 127) << shift;
    if (byte < 128) return [value, at];
  }
}
