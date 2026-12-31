import { $ } from "bun";
import { chmod, mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fillClientFolder } from "./client-folder";
import { together } from "./together";

/**
 * Alpine has another C library, musl, which answers some questions about a program in its own way. It
 * once named the part of the stack in use as the whole one, and every answer with a list was refused
 * there while all other checks passed. Deno publishes no build for it, and Blood builds nothing for it.
 */
export async function checkAlpine(arch: string) {
  // The two hosts load what this machine builds for them.
  await using scratch = await mkdtempDisposable(join(tmpdir(), "native-boundary-alpine-"));
  const cpu = arch === "arm64" ? "aarch64" : "x86_64";
  const triple = `${cpu}-unknown-linux-musl`;
  const cc = ["zig", "cc", "-target", `${cpu}-linux-musl`];
  // Cargo takes one program as the linker, and rustc adds options that Zig spells differently or lacks.
  const linker = join(scratch.path, "cc");
  await Bun.write(
    linker,
    `#!/bin/bash
for argument; do
  shift
  case "$argument" in --target=* | *--fix-cortex-a53-843419*) ;; *) set -- "$@" "$argument" ;; esac
done
exec ${cc.join(" ")} "$@"
`,
  );
  await chmod(linker, 0o755);
  const setting = `CARGO_TARGET_${triple.toUpperCase().replaceAll("-", "_")}`;
  const dir = join(scratch.path, "clients");
  await $`mkdir ${dir}`;
  await fillClientFolder(dir, {
    ending: "so",
    cc,
    cargo: ["--target", triple],
    env: {
      [`${setting}_LINKER`]: linker,
      // A build for musl is static unless told otherwise, and then it makes no shared library.
      [`${setting}_RUSTFLAGS`]: "-Ctarget-feature=-crt-static -Clink-self-contained=no",
    },
  });
  const versions = Object.fromEntries(
    (await Bun.file(".tool-versions").text())
      .trim()
      .split("\n")
      .map((line) => line.split(" ")),
  );
  const bun = `oven/bun:${versions["bun"]}-alpine`;
  const node = `node:${versions["nodejs"]}-alpine`;
  const platform = `linux/${arch}`;
  await together([bun, node].map((image) => $`docker pull -q --platform ${platform} ${image}`));
  const [service, wasm, addon] = ["service.so", "service.wasm", "service.node"].map((name) =>
    join(dir, name),
  );
  const shapes = ["shapes", "shapes-worker", "shapes-later"].map((name) => join(dir, name + ".so"));
  const own = "own addon";
  const clients: [string, string[]][] = [
    [bun, ["bun", "connect-client.mts", service!, wasm!, "musl"]],
    [bun, ["bun", "--no-addons", "connect-client.mts", service!, wasm!, "musl"]],
    [bun, ["bun", "service-client.mts", service!, wasm!, addon!]],
    [bun, ["bun", "worker-client.mts", "FFI", service!]],
    [bun, ["bun", "spent-client.mts", "FFI", service!]],
    [bun, ["bun", "idle-client.mts", service!]],
    [bun, ["bun", "worker-client.mts", own, service!]],
    [bun, ["bun", "c-client.mts", ...shapes]],
    [node, ["node", "connect-client.mts", service!, wasm!, "musl"]],
    [node, ["node", "--no-addons", "connect-client.mts", service!, wasm!, "musl"]],
    [node, ["node", "--no-experimental-ffi", "connect-client.mts", service!, wasm!, "musl"]],
    [node, ["node", "service-client.mts", service!, wasm!, addon!]],
    [node, ["node", "worker-client.mts", "FFI", service!]],
    [node, ["node", "worker-client.mts", own, service!]],
    [node, ["node", "spent-client.mts", own, service!]],
    [node, ["node", "idle-client.mts", service!]],
    [node, ["node", "c-client.mts", ...shapes]],
  ];
  // The limit only names a freeze. Emulated, the slowest takes well under a tenth of it.
  const run = (image: string, command: string[]) =>
    $`docker run --rm --init --platform ${platform} --tmpfs /tmp -v ${dir}:${dir} -w ${dir} ${image} timeout -s KILL 900 ${command}`
      .quiet()
      .nothrow()
      .then(({ exitCode, stderr }) => {
        if (exitCode)
          throw new Error(
            `Alpine ${arch}: ${command.join(" ")} ended with ${exitCode}.\n${stderr}`,
          );
      });
  await together(clients.map(([image, command]) => run(image, command)));
}

if (import.meta.main) {
  const [arch, ...more] = process.argv.slice(2);
  if ((arch !== "arm64" && arch !== "amd64") || more.length)
    throw new Error("Use bun scripts/check-alpine.ts arm64|amd64.");
  await checkAlpine(arch);
  console.log(`Alpine ${arch}: passed`);
}
