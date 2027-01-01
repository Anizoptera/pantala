import { $ } from "bun";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkAlpine } from "./check-alpine";

// Registers, the C library and the loader differ from macOS, and a wrong register gives a wrong value
// without an error. This runs the installed clients, those of Java and Kotlin, and the Rust tests of the last commit on Linux.
const emulated = process.arch === "arm64" ? "amd64" : "arm64";
const platforms = ["arm64", "amd64"];
const [only] = process.argv.slice(2);
if (process.argv.length > 3 || (only !== undefined && !platforms.includes(only)))
  throw new Error("Use bun run check:linux [arm64|amd64]. Omit the architecture to run both.");
// Otherwise a pass reads as one for the files on disk.
const uncommitted = (await $`git status --porcelain --untracked-files=no`.text()).trim();
if (uncommitted)
  console.warn(`Only Alpine sees this in this run, because it is not committed:\n${uncommitted}`);
// A local pin edit must never change which runtimes verify the archived commit.
await using scratch = await mkdtempDisposable(join(tmpdir(), "pantala-linux-"));
const dir = scratch.path;
await $`git archive --mtime=2000-01-01T00:00:00Z HEAD -o ${join(dir, "src.tar")}`;
await $`tar xf src.tar .tool-versions rust-toolchain.toml package.json bun.lock scripts/blood-crash`.cwd(
  dir,
);
const [tools, toolchain] = await Promise.all([
  Bun.file(join(dir, ".tool-versions")).text(),
  Bun.file(join(dir, "rust-toolchain.toml")).text(),
]);
const versions = Object.fromEntries(
  tools
    .trim()
    .split("\n")
    .map((line) => line.split(" ")),
);
const rust = (Bun.TOML.parse(toolchain) as { toolchain: { channel: string } }).toolchain.channel;
// Kotlin has no image of its own. This is the file its release page names.
const kotlin = {
  url: "https://github.com/JetBrains/kotlin/releases/download/v2.3.21/kotlin-compiler-2.3.21.zip",
  sha256: "a8cfc1d62cd4d0de4d04f42575e40135bd620588c17d568a20eb9c7c259af14f",
};
// From SHA256SUMS.txt of the pinned release. A new pin needs the new sums.
const blood = {
  url: `https://github.com/anomalyco/blood/releases/download/v${versions["blood"]}/blood-${versions["blood"]}-linux`,
  arm64: "657610f36a2c0b04148a651f2f1308f58ef304e11f2991a4b7e0ad2207db1bce",
  amd64: "6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b",
};
const dockerfile = `
FROM node:${versions["nodejs"]}-bookworm-slim AS node
FROM denoland/deno:bin-${versions["deno"]} AS deno
FROM oven/bun:${versions["bun"]}-slim AS bun
FROM eclipse-temurin:17-jdk AS java17
FROM eclipse-temurin:25-jdk AS java25
FROM --platform=$BUILDPLATFORM debian:bookworm-slim AS kotlin
RUN apt-get update && apt-get install -y --no-install-recommends unzip
ADD --checksum=sha256:${kotlin.sha256} ${kotlin.url} /kotlin.zip
RUN unzip -q /kotlin.zip -d /
# Blood starts Clang to link, so it runs whole on the target's processor. An emulator lacks some
# instructions of the newest ones.
FROM debian:bookworm-slim AS blood-tools
RUN apt-get update && apt-get install -y --no-install-recommends clang-16 lld-16 libc6-dev git ca-certificates && \\
    ln -s clang-16 /usr/bin/clang && ln -s wasm-ld-16 /usr/bin/wasm-ld
FROM blood-tools AS blood-arm64
ADD --checksum=sha256:${blood.arm64} ${blood.url}-arm64.tar.gz /blood.tar.gz
FROM blood-tools AS blood-amd64
ADD --checksum=sha256:${blood.amd64} ${blood.url}-x86_64.tar.gz /blood.tar.gz
FROM blood-$TARGETARCH AS blood
RUN mkdir /compiler && tar -xzf /blood.tar.gz -C /compiler && rm /blood.tar.gz
WORKDIR /built
COPY scripts/blood-crash .
# The x64 compiler once stopped for good under emulation, all of its threads waiting for each other,
# and 30 more builds did not repeat it. One takes 16 s, so the limit only names a freeze.
RUN export BLOOD_CPU=generic BLOOD_WASM_LD=/usr/bin/wasm-ld && \\
    timeout -v 300 /compiler/blood build crash --emit cdylib -o crash.so && \\
    timeout -v 300 /compiler/blood build crash --emit cdylib --target wasm32-unknown-unknown -o crash.wasm

FROM rust:${rust}-slim-bookworm AS target
# Rust and Blood in one program, so this stage has both and runs on the target too. Not under emulation,
# where the compiler can stop for good: GitHub runs this check on a real x64 processor.
FROM target AS blood-rust
ARG TARGETARCH
ARG BUILDARCH
RUN apt-get update && apt-get install -y --no-install-recommends clang-16 && ln -s clang-16 /usr/bin/clang
COPY --from=bun /usr/local/bin/bun /usr/local/bin/
COPY --from=blood /compiler /compiler
RUN --mount=type=bind,target=/in --mount=type=tmpfs,target=/work,size=8g \\
    if [ "$BUILDARCH" != "$TARGETARCH" ]; then touch /passed; exit; fi; \\
    mkdir /work/src /work/tmp && cd /work/src && tar xf /in/src.tar && \\
    RUSTUP_TOOLCHAIN=${rust} BLOOD_CPU=generic TMPDIR=/work/tmp CARGO_HOME=/work/cargo \\
    CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=0 CARGO_TARGET_DIR=/work/target \\
    PATH=/compiler:$PATH timeout -v 900 bun run check:blood && touch /passed

FROM bun AS dependencies
WORKDIR /deps
COPY package.json bun.lock ./
RUN --mount=type=tmpfs,target=/cache BUN_INSTALL_CACHE_DIR=/cache bun install --frozen-lockfile --ignore-scripts && \\
    cd node_modules/pnpm && bun install.js

FROM --platform=$BUILDPLATFORM rust:${rust}-slim-bookworm AS compiler
RUN rustup target add wasm32-unknown-unknown wasm32-wasip1
# together.ts names and ends hanging clients with pgrep and pkill.
RUN apt-get update && apt-get install -y --no-install-recommends procps && rm -rf /var/lib/apt/lists/*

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
COPY --from=java17 opt/java/openjdk /root/.sdkman/candidates/java/17
COPY --from=java25 opt/java/openjdk /root/.sdkman/candidates/java/25
COPY --from=kotlin /kotlinc /kotlinc
RUN ln -s /kotlinc/bin/kotlinc /usr/local/bin/

FROM tools AS verify
COPY --from=blood-rust /passed /
ARG TARGETARCH
ARG BUILDARCH
# Apple's translator for x64 once stopped a test program for good while its threads started children, and 60
# more runs did not repeat it. The whole check took 13 minutes on a busy machine, so the limit only names a freeze.
RUN --mount=type=bind,target=/in \
    --mount=from=target,target=/target \
    --mount=from=blood,source=/built,target=/blood \
    --mount=type=tmpfs,target=/work,size=8g \
    --mount=from=dependencies,source=/deps/node_modules,target=/work/src/node_modules,rw \
    --mount=type=cache,id=pantala-$TARGETARCH,target=/build,sharing=locked \
    timeout -v 7200 bash /in/run.sh
`;
// The pinned toolchain is in the image. Without this, rustup would add its other parts mid-run.
const run = `
set -eo pipefail
export RUSTUP_TOOLCHAIN=${rust} TMPDIR=/work/tmp BLOOD_BUILDS=/blood
export CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=line-tables-only
export PATH=/work/src/node_modules/.bin:$PATH
mkdir -p /work/src /work/tmp && cd /work/src && tar xf /in/src.tar
# Run rustc and build scripts natively. Keep the target image's loader,
# libc and GCC together: without -B, GCC can pick the build CPU's assembler.
if [ "$BUILDARCH" != "$TARGETARCH" ]; then
  echo "Not run: check:blood, whose compiler can stop for good under emulation. GitHub runs it on x64." >&2
  ln -s "/target/usr/lib/$CPU-linux-gnu" /usr/lib/
  # The headers stay out of reach. Bun compiles C call adapters at runtime, and a server has none.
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
  (cd rust && cargo clean --locked --workspace --target wasm32-unknown-unknown --target wasm32-wasip1 \${CARGO_BUILD_TARGET:+--target $CARGO_BUILD_TARGET})
  echo "$sources" > "$CARGO_HOME/sources"
fi
bun run check:installed
JAVA_HOME=/root/.sdkman/candidates/java/25 bun run check:java
cd rust && cargo test --locked -p pantala --features calls
`;
await Promise.all([
  Bun.write(join(dir, "Dockerfile"), dockerfile),
  Bun.write(join(dir, "run.sh"), run),
  // Change the bound input every run. --no-cache-filter also clears the Cargo mount.
  Bun.write(join(dir, "run-id"), crypto.randomUUID()),
]);
await Promise.all(
  (only ? [only] : platforms).map(async (arch) => {
    const start = performance.now();
    // It builds on this machine from the files on disk.
    const alpine = checkAlpine(arch).catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
    const result =
      await $`docker build --output type=cacheonly --progress plain --platform linux/${arch} ${dir}`
        .quiet()
        .nothrow();
    await alpine;
    if (result.exitCode) {
      console.error(arch + " failed.\n" + result.stdout + result.stderr);
      process.exitCode = 1;
      return;
    }
    const seconds = ((performance.now() - start) / 1000).toFixed(1);
    console.log(arch + (arch === emulated ? " (emulated)" : "") + ": passed in " + seconds + "s");
    // A pass must not hide what that machine could not run.
    for (const [line] of result.stderr.toString().matchAll(/Not run: .*/g))
      console.log("  " + line);
  }),
);
