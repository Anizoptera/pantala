import { $ } from "bun";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Registers, the C library and the loader differ from macOS, and a wrong register gives a wrong value
// without an error. This runs the installed clients and the Rust tests of the last commit on Linux.
const emulated = process.arch === "arm64" ? "amd64" : "arm64";
const platforms = ["arm64", "amd64"];
const [only] = process.argv.slice(2);
if (process.argv.length > 3 || (only !== undefined && !platforms.includes(only)))
  throw new Error("Use bun run check:linux [arm64|amd64]. Omit the architecture to run both.");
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
FROM rust:${rust}-slim-bookworm AS target
FROM --platform=$BUILDPLATFORM rust:${rust}-slim-bookworm AS compiler
RUN rustup target add wasm32-unknown-unknown

FROM compiler AS compiler-amd64
ENV CPU=x86_64
FROM compiler AS compiler-arm64
ENV CPU=aarch64
FROM compiler-$TARGETARCH AS tools
RUN rustup target add "$CPU-unknown-linux-gnu"
COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=deno /deno /usr/local/bin/
COPY --from=bun /usr/local/bin/bun /usr/local/bin/
RUN ln -s bun /usr/local/bin/bunx

FROM tools AS verify
ARG TARGETARCH
ARG BUILDARCH
RUN --mount=type=bind,target=/in \
    --mount=from=target,target=/target \
    --mount=type=tmpfs,target=/work,size=8g \
    --mount=type=cache,id=native-boundary-$TARGETARCH,target=/build,sharing=locked \
    bash /in/run.sh
`;
// The pinned toolchain is in the image. Without this, rustup would add its other parts mid-run.
const run = `
set -eo pipefail
export RUSTUP_TOOLCHAIN=${rust} TMPDIR=/work/tmp
export CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=line-tables-only
export BUN_INSTALL_CACHE_DIR=/work/bun PATH=/work/src/node_modules/.bin:$PATH
mkdir -p /work/src /work/tmp && cd /work/src && tar xf /in/src.tar
# Run rustc and build scripts natively. Keep the target image's loader,
# libc and GCC together: without -B, GCC can pick the build CPU's assembler.
if [ "$BUILDARCH" != "$TARGETARCH" ]; then
  ln -s "/target/usr/lib/$CPU-linux-gnu" /usr/lib/
  # Bun compiles C call adapters at runtime outside GCC's sysroot.
  ln -s "/target/usr/include/$CPU-linux-gnu" /usr/include/
  case "$CPU" in
    x86_64) ln -s /target/usr/lib64 /lib64 ;;
    aarch64) ln -s /target/lib/ld-linux-aarch64.so.1 /lib/ ;;
  esac
  export CC=/work/target-cc CARGO_BUILD_TARGET="$CPU-unknown-linux-gnu"
  printf '%s\\n' '#!/bin/sh' 'exec /target/usr/bin/gcc -B/target/usr/bin/ --sysroot=/target "$@"' > "$CC"
  chmod +x "$CC"
  export "CARGO_TARGET_\${CPU^^}_UNKNOWN_LINUX_GNU_LINKER=$CC"
fi
# Replace the whole build only when dependencies or tools can change.
shopt -s globstar
key=$(sha256sum rust/Cargo.lock rust/**/Cargo.toml rust-toolchain.toml /in/run.sh /in/Dockerfile | sha256sum | cut -d' ' -f1)
export CARGO_HOME=/build/$BUILDARCH-$key
export CARGO_TARGET_DIR=$CARGO_HOME/target
# Archive dates cannot prove freshness across checkouts. The lock covers
# invalidation and both builds, so no reader sees a partially cleaned tree.
sources=$(tar --sort=name --mtime=@0 -cf - rust | sha256sum)
if [ ! -f "$CARGO_HOME/sources" ]; then
  rm -rf /build/*
  mkdir "$CARGO_HOME"
  echo "$sources" > "$CARGO_HOME/sources"
elif [[ "$sources" != "$(< "$CARGO_HOME/sources")" ]]; then
  (cd rust && cargo clean --locked --workspace --target wasm32-unknown-unknown \${CARGO_BUILD_TARGET:+--target $CARGO_BUILD_TARGET})
  echo "$sources" > "$CARGO_HOME/sources"
fi
bun install --frozen-lockfile --ignore-scripts
bun run check:installed
cd rust && cargo test --locked -p native-boundary --features calls
`;
const dir = await mkdtemp(join(tmpdir(), "native-boundary-linux-"));
try {
  await Promise.all([
    $`git archive --mtime=2000-01-01T00:00:00Z HEAD -o ${join(dir, "src.tar")}`,
    Bun.write(join(dir, "Dockerfile"), dockerfile),
    Bun.write(join(dir, "run.sh"), run),
    // Change the bound input every run. --no-cache-filter also clears the Cargo mount.
    Bun.write(join(dir, "run-id"), crypto.randomUUID()),
  ]);
  const failed: string[] = [];
  await Promise.all(
    (only ? [only] : platforms).map(async (arch) => {
      const start = performance.now();
      try {
        const said =
          await $`docker build --output type=cacheonly --progress plain --platform linux/${arch} ${dir}`.quiet();
        const seconds = ((performance.now() - start) / 1000).toFixed(1);
        console.log(
          arch + (arch === emulated ? " (emulated)" : "") + ": passed in " + seconds + "s",
        );
        // A pass must not hide what that machine could not run.
        for (const [line] of said.stderr.toString().matchAll(/Not run: .*/g))
          console.log("  " + line);
      } catch (error) {
        const { stdout, stderr } = error as { stdout?: Buffer; stderr?: Buffer };
        console.error(arch + " failed.\n" + stdout + stderr);
        failed.push(arch);
      }
    }),
  );
  if (failed.length) process.exitCode = 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}
