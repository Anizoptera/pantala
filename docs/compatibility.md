# What is covered

The [HLD](../HLD.md) asks for a full replacement of `ts-rs`, calls in both directions through FFI and WebAssembly, and an experimental Blood path. This page says what that means case by case, where this library deliberately differs, and which check shows it.

## Rust to TypeScript

Compare the trait, configuration, derive attributes, `*-impl` features and exports with [`ts-rs` at `f4b8636`](https://github.com/Aleph-Alpha/ts-rs/tree/f4b8636). See the [intentional differences](typescript.md#move-from-ts-rs) and the [original comparison](measurements.md#against-the-originals). [check-exports](../scripts/check-exports.ts) compiles this workspace's outputs. A change to this workspace's tests can pass that check while diverging from the upstream corpus.

Two things go further:

- **Direction.** Rust often reads less strictly than it writes. `Direction::IntoRust` and `Direction::FromRust` describe each side for itself. Generated services always use them.
- **Values.** `WireValues` runs the type's real `Serialize` for the list, so a hand-written one cannot disagree with it.

The derive cannot read a type of another crate, so the library states what that looks like in JSON. [sent-values](../rust/crates/sent-values/src/lib.rs) sends a real value of each and lets the TypeScript compiler compare it with the statement. Add every new one there, because a test that repeats the statement passes when the statement is wrong.

`Bound` and `OsString` have no type here. Serde writes the second differently on each platform, so name what yours is with `#[ts(as = "..")]`. Serde refuses to write a `SystemTime` before 1970, and a function that answers with one fails after it ran.

**Names.** An author picks names for Rust, and each language keeps words of its own. TypeScript refuses a type called by a keyword, so the export does too. Kotlin and Java add `_` to a class, method or argument whose name is taken, `List_` for instance, and both languages use the same class name. [`strange_names.rs`](../rust/crates/native-boundary/examples/service/strange_names.rs) holds such names, hides everything a macro could write by a short name, and does without the prelude of Rust. Add there what a new language reserves.

A derive sees the item it stands on, never a separate `impl Serialize`. Where a field names a conversion the derive cannot read, the export fails and asks for the type. A hand-written implementation of the whole type cannot be noticed at all: describe it with `#[ts(as = "..")]`.

Serde attributes always count here, whatever features another crate enables. Cargo merges features across a build, so a feature that changes a declaration's meaning would let one crate rename another's fields.

**Fractions with `serde_json/arbitrary_precision`.** If any crate in the build turns this on, serde_json refuses a fraction inside a flattened field and inside an enum that is internally tagged, untagged or has an untagged variant. Plain serde fails the same way. The call is refused before anything runs. Turn the feature off, or use an externally tagged enum.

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

What a host refuses is in [this table](foreign-libraries.md#what-each-host-can-do). The routine Linux check uses glibc. The [C client](../scripts/c-client.mts) passed on Bun in Alpine images for arm64 and x64, read 2026-12-28. A Rust function around the C call works everywhere, because the Rust compiler knows the target.

Nothing can check a C declaration against the library. For Rust use a generated service, which can.

## Host versions

The clients of the packed runtime ran on macOS arm64, read 2026-12-29. The routine checks use only the versions in [.tool-versions](../.tool-versions), so repeat this when the README is to name an older one.

| Host | Every client passes | What fails before |
|---|---|---|
| Bun | 1.4.5 and 1.5.0. 1.4.0 and 1.4.1 all but structs by value and `errno`, whose compiler loses addresses there. 1.4.2 to 1.4.4 were not run | On 1.3.0 and 1.3.14 the worker client hangs and values arrive wrong |
| Deno | 2.6.10, 2.7.14, 2.8.3 and 2.9.9 | On 2.5.0 and 2.6.2 the worker client hangs |
| Node.js | 26.15.1. 22.24.0 and 24.24.0 without FFI: the service client through the addon and both Wasm targets, the worker client through the addon, and the Wasm client | On 20 the Wasm client fails |

## Alpine Linux

The service, worker, idle and Wasm clients pass on Bun 1.5.0 and Node.js 26.15.1 in their Alpine images for arm64 and x64, over FFI, as an addon and as Wasm, read 2026-12-28. The x64 images ran emulated. No check repeats this. Deno publishes no build for musl.

## Windows

The C, service, worker, idle, Wasm and Blood clients pass on Windows 10 x64 with Bun 1.5.0, Node.js 26.15.1 and Deno 2.9.9, read 2026-12-30. The service ran over FFI, as an addon and with both Wasm targets. The library was a debug build made on a Mac for `x86_64-pc-windows-gnu`. An earlier one for `x86_64-pc-windows-msvc` ran only the service and worker clients. No check repeats this, so run the clients there again before a release.

The same clients pass on Windows 11 for ARM (`aarch64-pc-windows-msvc`) with the ARM builds of the same three runtimes, read 2026-12-29. A C function with `"..."` takes every float there as an integer, also one before the marker, so `cLibrary` refuses it. [Frame times on Windows](measurements.md#turns-of-about-2-ms) are above the goal while a process is cold.

For the `gnu` target napi-rs looks for a `libnode.dll` in `LIBNODE_PATH` while building. An empty one is enough, because the addon finds the functions of its host when it loads. The `msvc` target needs none. There C functions such as `snprintf` and `access` stand in libraries of their own, which [the C example](../rust/crates/native-boundary/examples/service/c_tools.rs) names.

## WebAssembly

Generated services run on Bun, Node.js, Deno, in browsers and in Cloudflare Workers from the same table. Modules written by hand go through `wasmBinding`, in both directions. The byte reader checks signatures and links imported memory against its declared limits and sharing without running startup. A compiled module exposes names and kinds, so an import or export that confuses memory and a function still leaves the next build available.

A generated service answers the system calls that the standard library of Rust makes on `wasm32-wasip1` (`wasi_snapshot_preview1`). It has a clock, random bytes, standard output and error. Every other call answers that it is unsupported, so a library that could open a file still runs. The installed check runs the whole service client with both targets on Bun, Node.js and Deno.

The [module client](../scripts/wasm-client.mts) settles signatures, shared memory, growth, traps and withdrawal on each server. The [browser client](../scripts/browser-client.mts) runs in the installed browsers and in `workerd`. A check that finds no browser prints which one it did not run.

## Blood

Experimental. The [installed check](../scripts/check-installed.ts) builds [a C fixture](../scripts/blood.c) for the [native client](../scripts/blood-client.mts) and copies a precompiled module for the [Wasm client](../scripts/blood-module-client.mts). These exercise crash records and recovery. To verify [Blood](https://github.com/anomalyco/blood) compiler compatibility, build both artifacts from the same Blood source and check its emitted header and the call after a crash.

With [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26) on macOS arm64, read 2026-12-28, the header for [crash.blood](../scripts/crash.blood) matched the client declarations, including the mutable byte pointer, `size_t` length and `uint64_t` crash index. Both the native library and the `wasm32-unknown-unknown` build passed the clients on Bun, Node and Deno with the packed runtime from `e398794`. Keep the capped Wasm fixture. An uncapped build can grow memory and hide missed reuse.

## Kotlin and Java

One Rust service answers all three languages. [check-java](../scripts/check-java.ts) and [check-android](../scripts/check-android.ts) run the same clients through every route a machine has.

| | Ran with every check passing, read 2026-12-28 and 29 |
|---|---|
| JVM on macOS arm64 | Java 8, 11, 16, 17 and 21 to 25 through JNI and JNA, `java.lang.foreign` from 22 on, JNI with `-Xcheck:jni`. Kotlin on all of these but 21 |
| JVM on Linux arm64 and x64, the second emulated | Java 17 and 25 as on macOS, and started by Rust, in [check-linux](../scripts/check-linux.ts) |
| JVM on 32-bit Linux, ARM and x86, both emulated | Java 21 and 25, Java through JNI and JNA, Kotlin through JNI. `java.lang.foreign` refuses there before it loads the library. The unit tests of the Rust crate pass too. No check repeats this |
| JVM on Alpine Linux | Java 25 on arm64 through all three routes and 17 on emulated x64 through JNI and JNA, Kotlin through JNI. No check repeats this |
| JVM on Windows 10 x64 | Java 17, 21 and 25, Java and Kotlin through JNI and JNA, `java.lang.foreign` on 25, JNI with `-Xcheck:jni`, again on 2026-12-30 for `x86_64-pc-windows-gnu`. An earlier build for `x86_64-pc-windows-msvc` passed too. No check repeats this |
| JVM on Windows 11 for ARM | Java 17, 21 and 25, Java and Kotlin through JNI and JNA, `java.lang.foreign` on 25, JNI with `-Xcheck:jni`. No check repeats this |
| Android emulators, arm64 | Versions 6, 7, 11, 12, 16 and 17, and 17 with memory pages of 16 KB. Java through JNI and JNA, Kotlin through JNI. Each as compiled and shrunk with R8 |
| Android emulators, x86-64 and 32-bit x86 | Versions 6 and 15 on x86-64 and 6 on 32-bit. Java through JNI and JNA, Kotlin through JNI. Each as compiled and shrunk with R8 |
| Android 11 on 32-bit ARM, translated by an x86 emulator | Java through JNI and JNA, Kotlin through JNI, inside an installed app. No check repeats this |
| Android 17 phone, arm64 | Java through JNI and JNA, Kotlin through JNI, as compiled and shrunk |
| GraalVM 25 on macOS arm64 | Java through JNI, JNA and `java.lang.foreign` on its JVM. Java through JNI and `java.lang.foreign` in a native image, where JNA refuses. Kotlin did not run in an image. No check repeats this |
| Java inside a Rust program | Java 11, 16, 17 and 21 to 25 on macOS arm64, and 17, 21 and 25 on Windows 10 x64 and Windows 11 for ARM |

Not run: Android on a 32-bit ARM processor itself, and virtual threads on Android 17, whose own class fails when started this way. The archive is compiled for Java 8.

Outside Gradle projects took it from [`pack:java`](../scripts/pack-java.ts) with one line each: Java and Kotlin on the JVM ran the clients, and an Android app built its release with R8, read 2026-12-28. Kotlin with the name meant for Java does not compile, because the coroutines are missing.

**Changing how Java passes an address or a length? Run `check:android` on a 32-bit x86 emulator too.** An address sent as a `long` shifts every later argument there, and every 64-bit run passes. A Mac with Apple silicon cannot start one, but its containers run Java for `linux/386` and `linux/arm/v7`.

**A thread of Rust that ends the program on Windows.** Windows stops all other threads first, and Java then never answers the last one when it signs off. The program stood still in 5 of 120 runs on Java 17 and 21, and in none of 120 since [the runtime](../rust/crates/native-boundary/src/calls/java.rs) stays silent there, read 2026-12-29. [The example](../rust/crates/native-boundary/examples/java_program.rs) repeats it. Bun, Node.js and Deno left the middle of busy calls 720 times without standing still, read 2026-12-30.

**A fault of Java on Windows.** Java 22 to 27 can crash there after C called back through `java.lang.foreign` ([JDK-8394484](https://bugs.openjdk.org/browse/JDK-8394484), fixed in Java 28). [Rust makes room on the stack first](../rust/crates/native-boundary/src/calls/stack.rs), so services are safe: none of 84 runs on Java 22, 25 and 27 crashed, and 24 of 30 did without it, read 2026-12-28. Your own C functions bound with it need the same.

These are refused, or arrive in another form:

- A lone 64-bit integer above 2^53, and a `u64` from 2^63 on outside `BigInt`. A lone `f32` that is not finite.
- A tuple of more than four values is a `List`.
- A record with more fields than a constructor of the JVM can take is refused by the export. A class has room for 254 values in Java and 245 in Kotlin, and a 64-bit number, an `f64` or a `u32` takes two. `kotlinc` accepts more and the app then fails when it first uses the class. Move some fields into a record of their own.
- A type described with `#[ts(type = "..")]` in words other than TypeScript's basic ones is an `Object` that holds JSON.
- `Result<(), E>` is `Outcome<Void, E>`.

## Other bridges

A reference shows what callers need. It never makes its interface a requirement. Each row is a place where a value or a job looks different here, with the reason. Changing a row? Open the passage that shows it for each project you name: a search hit proves only that the word occurs.

- **Run here.** The examples in [`bridge_shapes.rs`](../rust/crates/native-boundary/examples/service/bridge_shapes.rs) are ported from napi-rs `04bac5f9`, wasm-bindgen `8b1d0ff`, UniFFI `3c41e07` and Neon `bb9d461`, and [their client](../scripts/bridge-shapes-client.mts) runs them on every host.
- **Compared row by row.** What a project offers was checked for every row against passages of its manual or source, as of 2026-12-27 ([napi-rs site](https://github.com/napi-rs/website/tree/de755f6b), [Koffi](https://koffi.dev), [Specta](https://github.com/specta-rs/specta/tree/ae17d0a1), [ffi-rs](https://github.com/zhangyuang/node-ffi-rs/tree/d93e1748)). Changes after those revisions, with the faults they fixed, were compared up to napi-rs `b4da01e7`, UniFFI `78f61051` and Specta `5b1db35d`, so start the next comparison there. None of those faults applied here.
- **Compared by their manuals.** Read 2026-12-30 were the manuals of BoltFFI `d678cc05`, gobley `8f9108f6`, uniffi-bindgen-java `67a8931b` and Interoptopus `62e3685f`, the guides of flutter_rust_bridge `3c016be6`, and the README of jni-rs `f396f5a9`. The faults that the six projects list as fixed, in their changelogs or in the release notes of BoltFFI up to 0.33.2, were compared too. One applied here: [ending a program on Windows](#windows). Of these six only the code that a row links was opened. Speed is compared [with BoltFFI](measurements.md#java-against-boltffi) alone.
- **Compared by the pages about what callers can say.** Read 2026-12-30: the READMEs of deno_bindgen `b8e80c6b`, robusta `fc5007c5` and wit-bindgen `3aa4696d`, the book of Duchess `25f58c1a`, the chapters on declarations and types of cxx `b3a602f4`, swift-bridge `050cdb9e` and safer_ffi `a8490fe7`, of PyO3 `244f8d0a` those on functions, classes, errors, threads and `async`, and of Crubit `f6a1fbf4` its lists of features and limits with callbacks and traits. Not read were their code, their changelogs and the pages on building.
- **Read of UniFFI.** Its manual, its macros, the runtime in `uniffi_core`, both Kotlin generators, the main templates for Swift, Python and Ruby, the description in `uniffi_meta/` that every generator receives, the attributes an author can write and the APIs that `bindgen-tests/`, `examples/` and `fixtures/` export were read. Those APIs show the odd cases, so start there when UniFFI moves. The code of the other generators, the parsers and the build tools was not read.

| They offer | Here | Why | Run |
|---|---|---|---|
| Returned streams and async iterators (napi-rs) | `calls::Stream` polls on demand and can batch ready items | JS drains the batch before requesting another. A producer on its own thread needs a bounded channel. It then stops with its reader, and closing the service ends it. | `allFibonacci`, `make_numbers` |
| A stream that rejects (napi-rs) | `failingChunks` yields an `Err` item after the preceding bytes | An error item does not reject the iterator or force the source to stop. Consumers must handle the item. | `failingChunks` |
| A generator steered by `next(value)` (napi-rs) | An object with a method | A method alone does not supply the iterator protocol. A caller that wants it wraps the object in a generator whose `finally` closes it. | `Fibonacci.next`, `steer` |
| A function JavaScript passes once and Rust calls for years (napi-rs, Neon) | An object with that function, which [Rust keeps](javascript.md#let-rust-keep-your-object). For events that end with a call, an `async fn` that awaits the function, or a `Stream` | A bare function has no name for Rust to ask and no place for its error type. The kept object leaves the process free to end, while a pending call keeps it running. | `tune`, `watch`, `allFibonacci` |
| A `ReadableStream` as an argument (napi-rs) | Rust asks a callback for one chunk at a time | The source makes a chunk only when Rust wants it, and an abort ends a stalled read. The caller cancels its own source. | `takeBytes` |
| `BigInt` for 64-bit integers (wasm-bindgen; napi-rs for `u64`, where `i64` is a number; Koffi only when a number is too small) | `calls::BigInt<u64>` at any depth, also for 128 bits. A plain `u64` is a number up to 2^53, or an error that names `BigInt` | Most integers are counts, and a `bigint` cannot be mixed with a number in arithmetic. | `sameId`, `pay`, `addExactly` |
| A `Buffer` or a `file:` URL as a path ([napi-rs](https://github.com/napi-rs/napi-rs/pull/3761)) | Text for a `PathBuf`. `calls::Bytes` for a path that is not UTF-8 | One declared type per argument. TypeScript refuses the other two. Without it a `Buffer` is refused before Rust runs, but a URL prints itself and Rust gets a path that starts with `file://`: pass `fileURLToPath(url)`. | `joinPath` |
| `Set` (napi-rs, UniFFI) | What serde writes: a list. A `Set` as an argument is refused | One owner decides the shape. | `sameSet`, `sameMap` |
| `Date` (napi-rs, UniFFI, Neon), or `Duration` and `UUID` of Java ([BoltFFI](https://github.com/boltffi/boltffi/blob/d678cc05/docs/src/content/docs/types.mdx)) | Text with every digit and the time zone | A `Date` keeps neither nanoseconds nor the zone. | `later` |
| A tagged enum around a tuple or a list (napi-rs, UniFFI) | Name its content with `serde(tag, content)` | Serde has no place for it otherwise. | `samePlaces` |
| The pixels of an Android `Bitmap`, changed in place | A JNI function of your own in the same crate | Android unlocks them only for a JNI environment and the object itself. A service would get a copy. | nothing to run |
| Functions in a record, or a function as the answer (napi-rs) | An argument of its own, or an object with a method | Its lifetime is visible in the signature. | `catch`, `Fibonacci.next` |
| Objects that `using` closes (napi-rs) | Every object, borrow and service | One prototype carries `Symbol.dispose`, so an object costs no more. A stream ends with its `for await`. | `hatch` |
| State of one JavaScript thread (Neon, napi-rs) | An object the caller holds | A thread that ends drops its objects. A Rust static belongs to the process. | [worker client](../scripts/worker-client.mts) |
| `Display`, `Debug`, `Eq`, `Hash` and `Ord` as methods (UniFFI) | A method that the author writes | Exporting a trait would add names nobody asked for. | `name`, `sameBird` |
| Rust memory lent to JavaScript without a copy (napi-rs, Neon) | A copy that the caller owns | A lent buffer stays alive until a collection nobody can time, and Rust must not touch it meanwhile. | `scale` |
| The same JavaScript object for the same Rust object (napi-rs) | A new handle per answer. Compare in Rust | Closing one handle cannot break another. | `nationalBird`, `sameBird` |
| An error class of the exporter (UniFFI), or a built-in one such as `TypeError` (napi-rs, Neon) | `{ ok: false, error }` with fields, a cause or an object | A discriminant represents a domain failure. Thrown transport errors and class identity are separate. | `refuse`, `hatchNamed` |
| A failing callback as an error value (UniFFI) | The same in a trait, whose methods can return an error type of their own. For a `Callback` Rust observes failure, and the caller of the enclosing function gets the original thrown value | A kept object can be asked while no call runs, so there may be nobody to throw at. | `rename`, `catch` |
| A `Copy` object taken by value ([napi-rs](https://github.com/napi-rs/napi-rs/pull/3755)) | Take `&T` and copy it in Rust. A plain record crosses by value anyway | Every object is shared and none is ever lent as `&mut`, so passing one twice in a call is safe. | `sameBird` |
| Constructors, getters and setters (napi-rs, wasm-bindgen) | A `pub fn` that returns the object, and methods | One way to make an object, which can also fail or wait. | `hatchNamed`, `hatchLater` |
| Several objects in one answer, or in one argument (UniFFI) | `calls::Held` at any depth | Check release of each handle after partial delivery and reuse of its siblings. | `buildAviary`, `visit` |
| One JavaScript object that implements a Rust trait, which Rust may keep (UniFFI, wasm-bindgen, Diplomat) | `implemented_by_caller`, taken as `Arc<dyn Trait>` or `Box<dyn Trait>`. Each method returns a `Result`, also where UniFFI allows none and panics instead | Rust drops it and tells the caller. Two objects that hold each other stay until somebody closes one, in UniFFI too. | `openLibrary`, `tune` |
| A trait that Rust implements too, passed back as the same type (UniFFI) | The caller gets such an object as a `pub struct` around it. A trait object is never an answer, and one of the caller cannot return to it | One type per side says who owns the object. | nothing to run |
| A type of the caller in place of the text that crosses, such as `java.net.URL` ([UniFFI](https://github.com/mozilla/uniffi-rs/blob/4f37ee64/docs/manual/src/types/custom_types.md)) | The caller converts. Rust converts with serde, and [names what crosses](#rust-to-typescript) | The conversion would be code in a settings file that no compiler reads before it is generated. | nothing to run |
| Methods on a record or an enum (UniFFI, [BoltFFI](https://github.com/boltffi/boltffi/blob/d678cc05/docs/src/content/docs/records.mdx)) | A function that takes the value | JavaScript gets a plain value. Methods would need a class around it, which JSON, a spread and `structuredClone` lose. | `sameOccasion` |
| Another name for a function or method (`js_name` of napi-rs, `name` of UniFFI, `rename` of Diplomat) | The Rust name in the case of the language. Types take `#[ts(rename = "..")]` | The module is written for its callers, so it can use the name they should see. Two names for one function would have to be learned and searched for twice. | `strangeNames` |
| Default values of arguments (UniFFI, [BoltFFI](https://github.com/boltffi/boltffi/blob/d678cc05/docs/src/content/docs/functions.mdx), [flutter_rust_bridge](https://github.com/fzyzcjy/flutter_rust_bridge/blob/3c016be6/website/docs/guides/functions/default-params.md)) | `Option`, or `serde(default)` on a field of a record | The generated argument is then optional, and Rust holds the default once. | `OddNames`, `lineCount` |
| Any function of the page or of Node from Rust (wasm-bindgen, Neon) | The generated callback interface exposes functions the caller passes | This restricts that interface. Native code still has process access. | No general host access test |
| Waiting for a promise inside an ordinary Wasm function (wasm-bindgen, experimental) | `request(..).await` in an `async fn` | Safari and Node 24 still lack the engine feature by default. | `introduceLater` |
| Writing into a buffer of the caller (napi-rs, wasm-bindgen, Koffi, and [UniFFI](https://github.com/mozilla/uniffi-rs/blob/4f37ee64/docs/manual/src/types/bytes.md) for a direct `ByteBuffer`) | A new array per answer. [C libraries](foreign-libraries.md#call-a-c-library) can write in place | Rust would hold memory that JavaScript can detach or another Java thread can change, which UniFFI leaves to the caller. A view is measured when it is passed, so resizable, shared and Wasm memory work. A buffer that was transferred away is refused, never read as empty. | `smallNumbers`, [`fill`](../scripts/c-client.mts) |
| A loader that picks the file for the platform (napi-rs), a Gradle plugin that builds Rust and puts the files into archives ([gobley](https://github.com/gobley/gobley/blob/8f9108f6/docs/docs/docs/2-gradle-plugins/1-cargo-plugin.md)), files unpacked from a JAR and debug symbols beside them ([BoltFFI](https://github.com/boltffi/boltffi/blob/d678cc05/docs/src/content/docs/packaging.mdx)) | The caller names the file, [one per platform](javascript.md#ship-several-builds) | The names and places of the files belong to the package that ships them, and so do building and publishing. | nothing to run |
| Constants ([BoltFFI](https://github.com/boltffi/boltffi/blob/d678cc05/docs/src/content/docs/constants.mdx), [flutter_rust_bridge](https://github.com/fzyzcjy/flutter_rust_bridge/blob/3c016be6/website/docs/guides/functions/constants.md)) | A `pub fn` that returns the value | The value then comes from the library that runs, never from generated code beside it. | nothing to run |
| Streams that drop items when the reader is slow ([BoltFFI](https://github.com/boltffi/boltffi/blob/d678cc05/docs/src/content/docs/streaming.mdx)) | The source waits for the reader | Rust says what may be lost, by feeding a `Stream` from a channel that drops. | nothing to run |
| Calling a Java class that exists already ([Duchess](https://github.com/duchess-rs/duchess/blob/25f58c1a/book/src/java_package.md), [robusta](https://github.com/giovanniberti/robusta/blob/fc5007c5/README.md)) | [`java::class`](kotlin-and-java.md#use-java-classes-from-rust) | Duchess can write the declarations from the class files, which needs a JDK for every build. Here you write what you use, and the class of the machine that runs is checked whole before the first call. | [`java_program.rs`](../rust/crates/native-boundary/examples/java_program.rs), `greetLater` |
| A native method of your own Java class, written in Rust ([Duchess](https://github.com/duchess-rs/duchess/blob/25f58c1a/book/src/java_function.md), [robusta](https://github.com/giovanniberti/robusta/blob/fc5007c5/README.md)) | The generated class, which your class calls | Rust decides the signature, so nobody has to keep two in step. | `check:java` |
| Any object of the host in Rust, to look into or only to give back ([PyO3](https://github.com/PyO3/pyo3/blob/244f8d0a/guide/src/types.md), wasm-bindgen, napi-rs) | [An object with declared methods](javascript.md#let-rust-keep-your-object). For one that only passes through, a number that the caller keeps in a `Map` | A service then says in its types all that it asks of the caller, and runs on every host. | `openLibrary` |
| A class of the caller that extends one of Rust, or the reverse ([PyO3](https://github.com/PyO3/pyo3/blob/244f8d0a/guide/src/class.md#inheritance)) | A class of the caller with the Rust object in a field. Rust calls back through `implemented_by_caller` | Rust has no inheritance, and an overridden method would not be seen by the Rust code that calls it. | nothing to run |
| Any number of arguments, or arguments by name ([PyO3](https://github.com/PyO3/pyo3/blob/244f8d0a/guide/src/function/signature.md)) | A `Vec`, or a record | Every host can say both, and a record names its fields. | `samePlaces` |
| A long call that Ctrl-C can stop ([PyO3](https://github.com/PyO3/pyo3/blob/244f8d0a/guide/src/python-from-rust/calling-existing-code.md)) | An `async fn`, or a call [in a worker](javascript.md#keep-the-event-loop-free) | The host stays free to hear the signal. An abort then drops the future in Rust. | nothing to run |
| An object with type parameters, one class per filling ([swift-bridge](https://github.com/chinedufn/swift-bridge/blob/050cdb9e/book/src/bridge-module/generics/README.md)) | A `pub struct` around each filling. A generic record works as it is | The author picks the name that callers see. | `AroundCorner` |
| Classes, templates and exceptions of C++ ([cxx](https://github.com/dtolnay/cxx/blob/b3a602f4/book/src/extern-c%2B%2B.md), [Crubit](https://github.com/google/crubit/blob/f6a1fbf4/docs/overview/status.md)) | C++ behind `extern "C"` functions, or a Rust service that calls it through cxx | The names and layouts of C++ belong to one compiler. No host can call them, so some C or Rust stands between anyway. | nothing to run |
| A C header for Rust functions ([safer_ffi](https://github.com/getditto/safer_ffi/blob/a8490fe7/guide/src/ffi-export/_.md)) | Not offered. `cLibrary` calls such a library | The [HLD](../HLD.md) names no caller written in C. | nothing to run |
| A contract written before the code, in a language of its own ([wit-bindgen](https://github.com/bytecodealliance/wit-bindgen/blob/3aa4696d/README.md)) | The Rust signatures are the contract | Two texts could disagree, and a fingerprint already refuses a library that does not match its client. | `check:installed` |
| Objects for one thread, without a check for `Send` and `Sync` ([BoltFFI](https://github.com/boltffi/boltffi/blob/d678cc05/docs/src/content/docs/classes.mdx)) | Refused by the compiler. Put the state in a `Mutex` | Any thread of Java may call, and the wrong one would corrupt memory without an error. | nothing to run |
| `@Nullable` on Java types ([uniffi-bindgen-java](https://github.com/IronCoreLabs/uniffi-bindgen-java/blob/67a8931b/README.md#nullness-annotations)), `@Serializable` on Kotlin classes ([gobley](https://github.com/gobley/gobley/blob/8f9108f6/docs/docs/docs/3-bindgen.md)) | The comment says "Can be null." Kotlin gets classes of its own, with `?` in the type | Both need a library that every caller would have to add. | nothing to run |
| Kotlin on iOS and other targets without a JVM ([gobley](https://github.com/gobley/gobley/blob/8f9108f6/docs/docs/docs/0-overview.md)) | Not offered | The [HLD](../HLD.md) names the JVM and Android. | nothing to run |
| Reading a whole crate of somebody else ([flutter_rust_bridge](https://github.com/fzyzcjy/flutter_rust_bridge/blob/3c016be6/website/docs/guides/third-party/overview.md)) | A module that calls the crate, with types of its own | A change in that crate then stops at the compiler and never reaches callers unseen. | nothing to run |
| Code of the author added to generated classes ([flutter_rust_bridge](https://github.com/fzyzcjy/flutter_rust_bridge/blob/3c016be6/website/docs/guides/misc-features/dart-code.md)) | A file beside the generated one that imports it | A compiler reads that file as it is written. | nothing to run |
| Log lines of Rust in the logger of the app ([flutter_rust_bridge](https://github.com/fzyzcjy/flutter_rust_bridge/blob/3c016be6/website/docs/guides/how-to/logging.md)) | A `Stream` of lines, or an object of the caller that Rust keeps | The library would have to pick a logger for both sides. | nothing to run |
| Two libraries linked into one file ([flutter_rust_bridge](https://github.com/fzyzcjy/flutter_rust_bridge/blob/3c016be6/website/docs/guides/miscellaneous/native-symbol-prefix.md)) | Works, also when both have a module of the same name with the same functions | The name of the package is part of the fingerprint. Without it the linker keeps one of two equal symbols in silence. | `cargo test` |
| A library in another language that Rust loads ([Interoptopus](https://github.com/ralfbiedert/interoptopus/blob/62e3685f/website/content/constructs/reverse-interop.md)) | [`Machine`](kotlin-and-java.md#start-java-from-rust) for Java. Any other passes in functions or an object | Nothing generates Rust from another language. | `check:java` |
| Any class, field or method of Java from Rust ([jni-rs](https://github.com/jni-rs/jni-rs/tree/f396f5a9)) | [`java::class`](kotlin-and-java.md#use-java-classes-from-rust) for constructors, methods and reading fields | `jni-rs` finds a member by a name in text at each call, so a wrong one shows there. To set a field or change an array in place use it beside a service in the same library. | `greetLater` |
| A callback object with its own address and release (Koffi, `JSCallback` of Bun) | `cCallback`. An argument that names its callback needs none | Only C knows when it stops using the address, so the caller has to close it. | [`listen`](../scripts/c-client.mts) |
| Text, arrays of text and buffers inside a struct (Koffi, node-ffi-rs, [bun-ffi-structs](https://github.com/anomalyco/bun-ffi-structs)) | `cstring`, `["cstring", n]` and `bytes` fields | The struct keeps what it points to alive. | [`Entry`](../scripts/c-client.mts) |
| Defaults, enums and computed lengths in a struct (bun-ffi-structs) | Plain JavaScript before `write` | `{ ...defaults, ...options }` says it already, and types check it. | nothing to run |
| Unions and arrays behind a struct (Koffi) | One `struct` per member over the same bytes. The array is the rest of the buffer | The caller already knows which member holds. By value a union needs a Rust function. | [`halve`, `append`](../scripts/c-client.mts) |
| Text the caller frees (Koffi disposable types) | Declare the result as `pointer`, read it with `copyMemory`, then call its `free` | Only the library knows which function frees it. A returned `cstring` is never freed. | [`strdup`](../scripts/c-client.mts) |
| Prototype text, load flags and x86 calling conventions (Koffi) | Typed declarations. The runtime opens the library its own way | TypeScript derives each method from the declaration. The conventions differ only on 32-bit x86, which none of the three hosts offers. | nothing to run |
| UTF-16 text (Koffi `str16`) | For a little-endian terminated input use `bytes` with `Buffer.from(text + "\0", "utf16le")` | Counts are in units. C stops at the first zero. `copyMemory` reads returned text and its owner frees it. `GetModuleFileNameW`, `GetCommandLineW` and `SetEnvironmentVariableW` kept accents on Windows. | nothing to run |
| Variadic C functions (Koffi) | One declaration per list of extra arguments, `"..."` before them. For floats export a Rust function around the call | On x64 C wants the number of floats in a register, and on Windows for ARM it wants floats as integers. No runtime promises either. The Rust compiler does both. | [`gather`](../scripts/c-client.mts), `printNumbers` |
| `errno` beside the answer (node-ffi-rs) or from a second call (Koffi) | `errno: true` on Bun. Elsewhere a Rust function around the call that returns both | A second call read a wrong one 6 times in 400,000 on Bun 1.5.0, and never on Node 26.15.1 or Deno 2.9.9 (macOS arm64). `GetLastError` was wrong 2 times in 200,000 on Bun, once on Node and never on Deno (Windows x64). Only capture on the calling thread before intervening work preserves the pair. | `accessError`, [`closeFile`](../scripts/c-client.mts) |
| An object that borrows from another ([Diplomat](https://github.com/rust-diplomat/diplomat/blob/17161af9/book/src/lifetimes.md)) | The child owns a `Held` of its parent | JavaScript has no lifetimes. The parent lives as long as the child, whichever is closed first. | `openRemote` |
| Events that Rust sends to every listener (Tauri Specta) | A `Stream` per listener, fed from a channel | Each reader has its own pace and ends on its own. | `make_numbers` |
| WASI files and threads (napi-rs through [emnapi](https://github.com/toyobayashi/emnapi)) | Refused inside the module, call by call | A browser has no files, and threads need shared memory, which a page only gets with special headers. Open one instance per worker, or use the native build. | `machine` |
| Components for `wasm32-wasip2` ([jco](https://github.com/bytecodealliance/jco)) | Build the same crate for `wasm32-wasip1` | No JavaScript engine runs a component by itself. It has to be translated first. | nothing to run |
| Bindings for other languages (Diplomat, UniFFI) | [Kotlin and Java](#kotlin-and-java) | [What a pair must cover](other-languages.md) is listed job by job. Other languages have no generator. | `check:java`, `check:android` |
| Schema formats (Specta) | TypeScript only | Outside the [HLD](../HLD.md). | nothing to run |
| Symbols, `this`, property descriptors, evaluating code (napi-rs, Neon) | Refused | They name things of one JavaScript engine. A value crosses, never the engine. | nothing to run |

## Memory and threads

A freed pointer or a race can still give the right answer, so tests alone do not show one.

- `bun run check:memory` runs the Rust unit tests in Miri with four orders of threads. One test is left out: it reads every damaged request, takes minutes there, and its module has no `unsafe`.
- Miri has no Bun, Node.js or Java. For those, build the example with nightly, `-Zbuild-std` and `-Zsanitizer=address` or `-Zsanitizer=thread`, add `-Cllvm-args=-asan-globals=0` for the first or the addon does not link on a Mac, and start the host with that toolchain's runtime from `lib/rustlib/<target>/lib` in `DYLD_INSERT_LIBRARIES`. The hosts use some signals themselves, so set `handle_segv=0:handle_sigbus=0` in `ASAN_OPTIONS` and `TSAN_OPTIONS`, with `detect_leaks=0:use_sigaltstack=0:detect_container_overflow=0` for the first and `report_thread_leaks=0` for the second, which otherwise stops at an idle thread of Tokio in the example. First plant a freed pointer and an unlocked counter and see both reported. Read the output, because Bun ends with 0 after a report of `tsan`.

Neither tool reported a fault of the library in these runs of the service, worker and Java clients:

| System | `address` | `thread` |
| --- | --- | --- |
| macOS, ARM | Bun, Node.js, Deno, Java 17 JNI, 21 JNA and 25 `java.lang.foreign`, Rust starting Java 25 | Bun, Node.js, Deno |
| Linux, ARM | Bun, Node.js, Deno, Java 25 by all three routes | Node.js, Deno, and Bun as below |
| Windows, x64 | Bun, Node.js, Deno, Java 21 JNI and JNA | No such tool |
| Android 11 | JNI and JNA | Rust has none for it |

What stops a run there without a fault of the library:

- **Linux** preloads `libasan.so.8` or `libtsan.so.2` of GCC. The second needs `setarch -R` and `ignore_noninstrumented_modules=1`, or it reports the locks of the hosts as races.
- **Bun on Linux.** `tsan` often stops it while it ends any worker, also without this library, so repeat the worker client. `asan` rejects its signal stack at the first panic, also from five lines of C. Preload an empty `__asan_handle_no_return` and set `verify_asan_link_order=0`.
- **Windows** needs the MSVC target, the runtime from the ASAN part of Visual Studio, `-Zexternal-clangrt` and that runtime beside the library. Frames grow, so Deno needs a larger stack than its 4 MB.
- **Android.** Java itself dies under `asan` on Android 12 and 17. Rust brings its own unwinder there and clears frames `asan` still marks, so add `-Cllvm-args=-asan-stack=0`. That leaves the heap checks.
- **Java 17 on macOS** cannot start inside a program built with `asan`, which takes the addresses it wants.

## Before you call something covered

For readiness start with each [HLD](../HLD.md) capability and search every consumer again for what it binds: `bun:ffi`, `node:ffi`, `Deno.dlopen`, `napi`, `wasm-bindgen`. NEVER start from a kept list or from this page, because both name only the callers somebody already met. For the same reason search for bridges that [the comparison](#other-bridges) does not name, and read the faults that each named one fixed: one such list showed a program that never ended. Run the older host versions that callers still have, too. Pair each promised operation with its failure path, actual dispatch and final release. A package pass cannot stand in for a consumer, or a generated service for a foreign call.

Record the consumer revision, library revision, packed artifact identity, host, operation, selected route and observed result together. Reproduce the failure when an operation is withheld. A previous comparison survives as evidence for those inputs alone.

Use the [consumer trials](measurements.md#consumer-trials) to choose the comparison that could disprove a substitution.

Check which code the caller actually loads before substituting the archive.

- Service imports a vendored binding and pins Rust separately. Verify both and regenerate the joined tables.
- The UUID bridge uses an older binding with local FFI and addon adapters. Its Wasm worker uses wasm-bindgen for the clock and random numbers, which a generated service has on `wasm32-wasip1`. Exercise that path separately.
- The terminal lab uses generated Bun symbols directly. The recovering parser has its own FFI adapter and cancellation handles. A comparison in an isolated copy proves neither switched.
- The Inspector and number codec use Bun FFI directly. Their workspace generates contracts with ts-rs. System calls uses a process-wide callback pair and releases each source on its cancellation receipt.

| Caller | What a passing package check can miss |
|---|---|
| Service | A binary built before the runtime is refused. Rebuild it with the crate of the same revision and regenerate the joined tables, or the trial shows only the refusal. |
| UUID bridge | Compare ID progression after a lost batch reply. A matching next value on the happy path says nothing about replay. Test its separate Wasm path independently. |
| Terminal patch | Regenerate the driver and run both lab runtimes. Equal-length edits can change content without moving the cursor. |
| Recovering parser | Compare bytes after an interrupted parse and the next parse. Only the application knows which pure operations can be repeated. |
| Inspector and number codec | Count frees on failed decode and check the permission to repeat after a size reply. Compile the generated contracts against the reader. |
| System calls | Keep callback registrations alive until native cancellation is acknowledged. Closing a JS subscription alone cannot prove that native delivery ended. |

- **Start from the caller, not from our tests.** List what its ordinary entry point needs, including generators that read the declarations. A case nobody wrote down stays invisible behind passing checks.
- **Compare with its own binding.** Run the same real inputs through both and count the comparisons. A harness that skipped every row has also passed.
- **Support, use and removal are three claims.** The library can do it. The caller's ordinary command goes through it, which shows when you take the operation away and the command fails. The old crate is gone from the resolved build and test dependencies.
- **Change a shared type once** and check both directions: the type checker must reject the old client, and a stale library must be refused while opening.
- **A refusal proves a limit,** never that the job is done.
- **Test the promise at the point of loss.** A timer gap measures host availability. Thread CPU measures work charged to the thread. Neither proves which operation blocked it. Keep the original workload when testing a different delivery strategy.
