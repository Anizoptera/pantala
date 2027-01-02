# What is covered

The [HLD](../HLD.md) asks for a full replacement of `ts-rs`, calls in both directions through FFI and WebAssembly, and an experimental Blood path. This page says what that means case by case, where this library deliberately differs, and which check shows it.

## Rust to TypeScript

Compare the trait, configuration, derive attributes, `*-impl` features and exports with [`ts-rs` at `f4b8636`](https://github.com/Aleph-Alpha/ts-rs/tree/f4b8636). See the [intentional differences](typescript.md#move-from-ts-rs). [check-exports](../scripts/check-exports.ts) compiles this workspace's outputs. A change to this workspace's tests can pass that check while diverging from the upstream corpus. [Its integration suite at `f4b8636`](https://github.com/Aleph-Alpha/ts-rs/tree/f4b8636/ts-rs/tests/integration) ran on this crate under its name. All 539 tests passed once the import of an unused `jiff` type and the expected banner were adapted. All 381 files had the same paths and differed only in their first line.

A large program that nobody here wrote moved over too: [Codex at `44a0abc`](https://github.com/openai/codex/tree/44a0abce8a/codex-rs), which uses `ts-rs` 11 and keeps its generated files beside the Rust. Following [the guide](typescript.md#move-from-ts-rs) alone, with the old form of maps, all 852 files came out. 33 of them differ below the first line, each by the one change to structs without fields, read 2026-12-31.

Two things go further:

- **Direction.** Rust often reads less strictly than it writes. `Direction::IntoRust` and `Direction::FromRust` describe each side for itself. Generated services always use them.
- **Values.** `WireValues` runs the type's real `Serialize` for the list, so a hand-written one cannot disagree with it.

The derive cannot read a type of another crate, so the library states what that looks like in JSON. [sent-values](../rust/crates/sent-values/src/lib.rs) sends a real value of each and lets the TypeScript compiler compare it with the statement. Add every new one there, because a test that repeats the statement passes when the statement is wrong.

`Bound` and `OsString` have no type here. Serde writes the second differently on each platform, so name what yours is with `#[ts(as = "..")]`. Serde refuses to write a `SystemTime` before 1970, and a function that answers with one fails after it ran.

**Names.** An author picks names for Rust, and each language keeps words of its own. So does our own generated code. Write whatever fits: a name that is taken gets a `_` in that language alone, `List_` in Kotlin and Java for instance, and both use the same class name. [`every-name.ts`](../scripts/every-name.ts) proves it. It reads every word out of the generators, runtimes and languages, makes each one a type, field, variant, argument, method, lent function, module and object, and compiles that in TypeScript, Kotlin, Java and Blood. What stays refused, each with a message: a type called by a keyword of TypeScript, and a function called `close`, `then` or `to_json`, which JavaScript would misread. [`strange_names.rs`](../rust/crates/pantala/examples/service/strange_names.rs) runs some of them and hides what a macro could write by a short name.

A derive sees the item it stands on, never a separate `impl Serialize`. Where a field names a conversion the derive cannot read, the export fails and asks for the type. A hand-written implementation of the whole type cannot be noticed at all: describe it with `#[ts(as = "..")]`.

Serde attributes always count here, whatever features another crate enables. Cargo merges features across a build, so a feature that changes a declaration's meaning would let one crate rename another's fields.

**Fractions with `serde_json/arbitrary_precision`.** If any crate in the build turns this on, serde_json refuses a fraction inside a flattened field and inside an enum that is internally tagged, untagged or has an untagged variant. Plain serde fails the same way. The call is refused before anything runs. Turn the feature off, use an externally tagged enum, or read the JSON with [another library](javascript.md#what-crosses).

## Foreign calls

Compare `cLibrary` with [Bun](https://bun.com/docs/runtime/ffi), [Node.js](https://nodejs.org/api/ffi.html), [Deno](https://docs.deno.com/runtime/fundamentals/ffi/), [ffi-rs](https://github.com/zhangyuang/node-ffi-rs/tree/d93e174/tests) and [Koffi](https://koffi.dev/load). The [C client](../scripts/c-client.mts) checks the jobs below with host-specific exceptions. Count direct calls, compiler wrappers and refusals separately. A wrapper requires the caller to ship another binary.

| Job | Covered |
|---|---|
| Open | A file, a system library by name, several names for one symbol, a function pointer |
| Values | Every scalar width, exact 64-bit integers, text, buffers, structs with nested structs and inline arrays, by pointer and by value |
| Memory | Variables, copies, live views, addresses, text the caller frees |
| Calls | On this thread or another one, with extra arguments after `...` |
| Callbacks | During the call, kept until close or until the caller gives one up, or from any thread. `null` for none |
| Errors | `errno`, or `GetLastError` on Windows, with the answer of the same call, on Bun |

What a host refuses is in [this table](foreign-libraries.md#what-each-host-can-do). `bun run check:linux` runs the [C client](../scripts/c-client.mts) with glibc on every host and with musl on Bun and Node.js. A Rust function around the C call works everywhere, because the Rust compiler knows the target.

Nothing can check a C declaration against the library. For Rust use a generated service, which can.

## Host versions

The Rust side needs the `rust-version` in [Cargo.toml](../rust/Cargo.toml), and `check:installed oldest` compiles `types`, `calls`, `java`, `blood` and the examples with it. An `*-impl` feature needs what its crate needs, and Cargo picks a version of that crate that fits your Rust.

The routine checks use only the versions in [.tool-versions](../.tool-versions). `bun run check:installed oldest` fetches the oldest ones that `engines` in [package.json](../package.json) promises and runs the installed clients on them: on Node.js those that need no FFI, and the C client on Bun 1.4.5. Change `engines`, the README and this table together, and run it. The other versions here ran by hand on macOS arm64, read 2026-12-29.

| Host | Every client passes | What fails before |
|---|---|---|
| Bun | 1.4.5 and 1.5.0. 1.4.0 and 1.4.1 all but structs by value and `errno`, whose compiler loses addresses there. 1.4.2 to 1.4.4 were not run | On 1.3.0 and 1.3.14 the worker client hangs and values arrive wrong |
| Deno | 2.6.10, 2.7.14, 2.8.3 and 2.9.9 | On 2.5.0 and 2.6.2 the worker client hangs |
| Node.js | 26.15.1. 22.3.0, 22.24.0 and 24.24.0 without FFI: the service client through the addon and both Wasm targets, the worker client through the addon, and the Wasm client | 22.0 to 22.2 have no `process.getBuiltinModule`, so no native build loads. On 20 the Wasm client fails too |

## Alpine Linux

`bun run check:linux` runs [these clients](../scripts/check-alpine.ts) in the Alpine images of Bun and Node.js for arm64 and x64, one of them emulated. Its C library, musl, tells a program less about its own stack and is told apart from glibc by `/proc/self/maps`. Deno publishes no build for musl.

## Windows

[Every client](../scripts/installed-clients.ts) of the installed check passes on Windows 11 for ARM with Bun 1.5.0, Node.js 26.15.1 and Deno 2.9.9, read 2026-12-31: with the ARM builds of the runtimes and a library for `aarch64-pc-windows-msvc`, and with their x64 builds and one for `x86_64-pc-windows-gnu` through the translator of Windows. Both libraries were debug builds made on a Mac. Blood was built by its own compiler for both. On an x64 processor itself, with Windows 10, the same x64 builds of Bun and Node.js, Deno 2.9.10 and an optimised library for `x86_64-pc-windows-gnu` pass too, with a Blood library of its own compiler, read 2027-01-01 at version 0.1.0. That includes the library as its own Node-API addon on Bun, Deno and Node.js. [GitHub](../.github/workflows/check.yml) runs them on every push on Windows Server 2025 with an x64 processor, without browsers. No check runs on ARM, so run the clients there again before a release.

On ARM a C function with `"..."` takes every float as an integer, also one before the marker, so `cLibrary` refuses it. [Frame times on Windows](measurements.md#turns-of-about-2-ms) are above the goal while a process is cold.

For the `gnu` target napi-rs looks for a `libnode.dll` in `LIBNODE_PATH` while building. An empty one is enough, because the addon finds the functions of its host when it loads. The `msvc` target needs none. There C functions such as `snprintf` and `access` stand in libraries of their own, which [the C example](../rust/crates/pantala/examples/service/c_tools.rs) names.

## WebAssembly

Generated services run on Bun, Node.js, Deno, in browsers and in Cloudflare Workers from the same table. Modules written by hand go through `wasmBinding`, in both directions. The byte reader checks signatures and links imported memory against its declared limits and sharing without running startup. A compiled module exposes names and kinds, so an import or export that confuses memory and a function still leaves the next build available.

A generated service answers the system calls that the standard library of Rust makes on `wasm32-wasip1` (`wasi_snapshot_preview1`). It has a clock, random bytes, standard output and error. Every other call answers that it is unsupported, so a library that could open a file still runs. The installed check runs the whole service client with both targets on Bun, Node.js and Deno.

The [module client](../scripts/wasm-client.mts) settles signatures, shared memory, growth, traps and withdrawal on each server. The [browser client](../scripts/browser-client.mts) runs in the installed browsers and in `workerd`. On macOS arm64 it passed in WebKit, Chrome 159 and Firefox 162, read 2026-12-31. A check that finds no browser prints which one it did not run.

## Blood

[Blood calls Rust](blood.md) through generated types. [`check:blood`](../scripts/check-blood.ts) runs [a client](../scripts/blood-client) with the values, objects, streams, functions and failures that the Java client uses on the same library, and `check:linux` repeats it. Eight tasks call at once there, each through a library of its own. On Windows 10 with an x64 processor the same programs passed in both directions, built on a Mac with every test of the client as a job of one program, read 2026-12-31. Not run: Windows for ARM, and the compiler of Blood on Windows itself.

Experimental. The [installed check](../scripts/check-installed.ts) builds [a small library](../scripts/blood-crash/crash.blood) with the Blood release that [.tool-versions](../.tool-versions) pins, for native code and for Wasm. The [native client](../scripts/blood-client.mts) and the [Wasm client](../scripts/blood-module-client.mts) then call both on Bun, Node.js and Deno, and the Wasm one in browsers and `workerd` too. The clients take their declarations from the library, and one with a changed parameter must not open. The language changes often, so another release can behave differently.

The check gives the module [a limit of memory](../scripts/blood-build.ts) that Blood does not set itself. Without one, bytes that are never given back only make it grow, and the check stays green.

## Kotlin and Java

One Rust service answers all three languages. [check-java](../scripts/check-java.ts) and [check-android](../scripts/check-android.ts) run the same clients through every route a machine has.

The archive is written for Kotlin 2.1, which a compiler from 2.0 on reads. The whole Kotlin client compiled with 2.0.21, 2.1.21, 2.2.21 and 2.3.21 on macOS arm64, read 2026-12-31. Kotlin 1.9 refuses the archive.

| | Ran with every check passing, read 2026-12-28 and 29 |
|---|---|
| JVM on macOS arm64 | Java 8, 11, 16, 17 and 21 to 25 through JNI and JNA, `java.lang.foreign` from 22 on, JNI with `-Xcheck:jni`. Kotlin on all of these but 21 |
| JVM on Linux arm64 and x64, the second emulated | Java 17 and 25 as on macOS, and started by Rust, in [check-linux](../scripts/check-linux.ts) |
| JVM on 32-bit Linux, ARM and x86, both emulated | Java 21 and 25, Java through JNI and JNA, Kotlin through JNI. `java.lang.foreign` refuses there before it loads the library. The unit tests of the Rust crate pass too. No check repeats this |
| JVM on Alpine Linux | Java 25 on arm64 through all three routes and 17 on emulated x64 through JNI and JNA, Kotlin through JNI. No check repeats this |
| JVM on Windows 10 x64 | Java 17, 21 and 25, Java and Kotlin through JNI and JNA, `java.lang.foreign` on 25, JNI with `-Xcheck:jni`, again on 2027-01-01 for `x86_64-pc-windows-gnu` at version 0.1.0. An earlier build for `x86_64-pc-windows-msvc` passed too. No check repeats this |
| JVM on Windows 11 for ARM | Java 17, 21 and 25, Java and Kotlin through JNI and JNA, `java.lang.foreign` on 25, JNI with `-Xcheck:jni`, again on 2026-12-31. No check repeats this |
| Android emulators, arm64 | Versions 6, 7, 11, 12, 16 and 17, and 17 with memory pages of 16 KB. Java through JNI and JNA, Kotlin through JNI. Each as compiled and shrunk with R8 |
| Android emulators, x86-64 and 32-bit x86 | Versions 6 and 15 on x86-64 and 6 on 32-bit. Java through JNI and JNA, Kotlin through JNI. Each as compiled and shrunk with R8 |
| Android 11 on 32-bit ARM, translated by an x86 emulator | Java through JNI and JNA, Kotlin through JNI, inside an installed app. No check repeats this |
| Android 17 phone, arm64 | Java through JNI and JNA, Kotlin through JNI, as compiled and shrunk |
| GraalVM 25 on macOS arm64 | Java through JNI, JNA and `java.lang.foreign` on its JVM. Java through JNI and `java.lang.foreign` in a native image, where JNA refuses. Kotlin did not run in an image. No check repeats this |
| Java inside a Rust program | Java 11, 16, 17 and 21 to 25 on macOS arm64, and 17, 21 and 25 on Windows 10 x64 and Windows 11 for ARM |

Not run: Android on a 32-bit ARM processor itself, and virtual threads on Android 17, whose own class fails when started this way. The archive is compiled for Java 8.

Outside Gradle projects took it from [`pack:java`](../scripts/pack-java.ts) with one line each: Java and Kotlin on the JVM ran the clients, and an Android app built its release with R8, read 2026-12-28. Kotlin with the name meant for Java does not compile, because the coroutines are missing.

**Changing how Java passes an address or a length? Run `check:android` on a 32-bit x86 emulator too.** An address sent as a `long` shifts every later argument there, and every 64-bit run passes. A Mac with Apple silicon cannot start one, but its containers run Java for `linux/386` and `linux/arm/v7`.

**A thread of Rust that ends the program on Windows.** Windows stops all other threads first, and Java then never answers the last one when it signs off. The program stood still in 5 of 120 runs on Java 17 and 21, and in none of 120 since [the runtime](../rust/crates/pantala/src/calls/java.rs) stays silent there, read 2026-12-29. [The example](../rust/crates/pantala/examples/java_program.rs) repeats it. Bun, Node.js and Deno left the middle of busy calls 720 times without standing still, read 2026-12-30.

**A fault of Java on Windows.** Java 22 to 27 can crash there after C called back through `java.lang.foreign` ([JDK-8394484](https://bugs.openjdk.org/browse/JDK-8394484), fixed in Java 28). [Rust makes room on the stack first](../rust/crates/pantala/src/calls/stack.rs), so services are safe: none of 84 runs on Java 22, 25 and 27 crashed, and 24 of 30 did without it, read 2026-12-28. Your own C functions bound with it need the same.

These are refused, or arrive in another form:

- A lone 64-bit integer above 2^53, and a `u64` from 2^63 on outside `BigInt`. A lone `f32` that is not finite.
- An answer that [goes too deep](javascript.md#what-crosses) for the stack of the thread that writes it.
- A tuple of more than four values is a `List`.
- A record with more fields than a constructor of the JVM can take is refused by the export. A class has room for 254 values in Java and 245 in Kotlin, and a 64-bit number, an `f64` or a `u32` takes two. `kotlinc` accepts more and the app then fails when it first uses the class. Move some fields into a record of their own.
- A type described with `#[ts(type = "..")]` in words other than TypeScript's basic ones is an `Object` that holds JSON.
- `Result<(), E>` is `Outcome<Void, E>`.
