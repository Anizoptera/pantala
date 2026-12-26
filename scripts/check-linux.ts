import { $ } from "bun";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Registers, the C library and the loader differ from macOS, and a wrong register gives a wrong value
// without an error. This runs the installed clients and the Rust tests of the last commit on Linux.
const emulated = process.arch === "arm64" ? "amd64" : "arm64";
const platforms = process.argv[2] ? [process.argv[2]] : ["arm64", "amd64"];
const versions = Object.fromEntries(
  (await Bun.file(".tool-versions").text())
    .trim()
    .split("\n")
    .map((line) => line.split(" ")),
);
const rust = /channel = "(.+)"/.exec(await Bun.file("rust-toolchain.toml").text())?.[1];
const dockerfile = `
FROM node:${versions["nodejs"]}-bookworm-slim AS node
FROM denoland/deno:bin-${versions["deno"]} AS deno
FROM oven/bun:${versions["bun"]}-slim AS bun
FROM rust:${rust}-slim-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=deno /deno /usr/local/bin/
COPY --from=bun /usr/local/bin/bun /usr/local/bin/
RUN ln -s bun /usr/local/bin/bunx && rustup target add wasm32-unknown-unknown
`;
// The pinned toolchain is in the image. Without this, rustup would add its other parts mid-run.
const run = `
set -e
export RUSTUP_TOOLCHAIN=${rust} CARGO_HOME=/work/cargo CARGO_TARGET_DIR=/work/target TMPDIR=/work/tmp
# No build survives the container. Keep source locations for failures without
# emitting incremental caches or full debugger information under emulation.
export CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=line-tables-only
export BUN_INSTALL_CACHE_DIR=/work/bun PATH=/work/src/node_modules/.bin:$PATH
mkdir -p /work/src /work/tmp && cd /work/src && tar xf /in/src.tar
bun install --frozen-lockfile --ignore-scripts
bun run check:installed
cd rust && cargo test --locked -p native-boundary --features calls
`;
const dir = await mkdtemp(join(tmpdir(), "native-boundary-linux-"));
try {
  await $`git archive HEAD -o ${join(dir, "src.tar")}`;
  await Bun.write(join(dir, "Dockerfile"), dockerfile);
  await Bun.write(join(dir, "run.sh"), run);
  const failed: string[] = [];
  await Promise.all(
    platforms.map(async (arch) => {
      const [platform, image] = ["linux/" + arch, "native-boundary-check-" + arch];
      try {
        await $`docker build --quiet --platform ${platform} -t ${image} ${dir}`.quiet();
        // Everything it writes stays in memory and goes with the container.
        const said =
          await $`docker run --rm --platform ${platform} -v ${dir}:/in:ro --tmpfs /work:exec,size=8g ${image} bash /in/run.sh`.quiet();
        console.log(arch + (arch === emulated ? " (emulated)" : "") + ": passed");
        // A pass must not hide what that machine could not run.
        for (const [line] of said.stdout.toString().matchAll(/^Not run: .*/gm))
          console.log("  " + line);
      } catch (error) {
        const { stdout, stderr } = error as { stdout?: Buffer; stderr?: Buffer };
        console.error(arch + " failed.\n" + stdout + stderr);
        failed.push(arch);
      } finally {
        await $`docker image rm ${image}`.quiet().nothrow();
      }
    }),
  );
  if (failed.length) process.exitCode = 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}
