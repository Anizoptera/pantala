import { $ } from "bun";

// Clippy sees only the code of the system it compiles for, and only of the features that are on. A
// name that exists with `java` alone, used on Windows by every service, breaks nobody on a Mac with
// all features. A crate with those features also has a WebAssembly build. Nothing is linked, so no tools of those systems are needed.
const systems = [
  "x86_64-pc-windows-msvc",
  "aarch64-unknown-linux-musl",
  "aarch64-linux-android",
  "wasm32-wasip1",
];
const targets = systems.flatMap((system) => ["--target", system]);
const clippy = (...options: string[]) =>
  $`cargo clippy --locked -p native-boundary ${options} -- -D warnings`.cwd("rust");
// Most who replace `ts-rs` enable nothing else.
await clippy("--features", "types");
await clippy("--all-features", ...targets);
const host = (await $`rustc --print host-tuple`.cwd("rust").text()).trim();
await clippy("--features", "calls", ...targets, "--target", host);
