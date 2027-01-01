# Pantala

One typed boundary between Rust and JavaScript, Kotlin or Java:

- [Call Rust functions](#call-rust-from-javascript) from Bun, Node.js and Deno with one attribute, and from [browsers and Cloudflare Workers](docs/javascript.md#in-a-browser-or-a-cloudflare-worker) through WebAssembly.
- [Call the same functions from Kotlin and Java](#call-rust-from-kotlin-or-java), on the JVM and on Android. Rust can also [use Java classes](docs/kotlin-and-java.md#use-java-classes-from-rust) and [start Java](docs/kotlin-and-java.md#start-java-from-rust).
- [Generate TypeScript from Rust types](#generate-typescript-from-rust), in place of `ts-rs`.
- [Call the same functions from Blood](docs/blood.md), as an experiment.
- [Call any C library](#call-a-c-library), a [Blood library](docs/foreign-libraries.md#call-a-blood-library-experimental) or a [WebAssembly module](docs/foreign-libraries.md#bind-a-wasm-module) by declaring what it exports.

It needs Rust 1.88, and Bun 1.4.0, Node.js 22.3.0 or Deno 2.6.10, or newer ones. Node.js has FFI from 26 on. Every version can load the same file as an addon. C structs by value and `errno` need Bun 1.4.5. Kotlin and Java need Java 8 or Android 6, and Kotlin 2.0.

[How it works](docs/boundary.md), [what is covered](docs/compatibility.md), [how it differs from other bridges](docs/other-bridges.md) and [the figures behind it](docs/measurements.md) are separate.

## Call Rust from JavaScript

```sh
cargo add pantala --features calls
cargo add serde --features derive
bun add @anizoptera/pantala
```

Put the functions in a module. Every `pub fn` becomes a TypeScript method.

```rust
use pantala::{calls, types::TS};

#[derive(serde::Deserialize, TS)]
pub struct Query { text: String, limit: Option<u32> }

#[derive(serde::Serialize, TS)]
pub enum SearchError { EmptyQuery }

#[calls::export]
pub mod text_search {
    use super::*;

    pub fn find_lines(query: Query, document: &str) -> Result<Vec<String>, SearchError> { .. }
    pub fn mask(key: u8, bytes: &[u8]) -> Vec<u8> { .. }
}
```

Set `crate-type = ["cdylib"]` under `[lib]` in `Cargo.toml`. Then write the TypeScript and build the library:

```sh
TS_RS_EXPORT_DIR="$PWD/generated" cargo test
cargo build --release
```

One file, `<crate>-library.ts`, holds the whole library, so a new module needs no line of yours. Say where the built file lies and call the functions:

```ts
import { connect } from "./generated/textlib-library"; // with `.ts` at the end on Node.js and Deno

const { textSearch } = connect({ native: new URL("./libtextlib.dylib", import.meta.url) });

const found = textSearch.findLines({ text: "a" }, "ab\ncd");
// { ok: true, value: string[] } | { ok: false, error: SearchError }
```

The first call opens the library, and every later one goes straight to Rust. One file serves Bun, Deno and Node.js, also a Node.js without FFI. Ship several and name them all. The library takes the right one for the system, and WebAssembly where no other runs:

```ts
const { textSearch } = connect({
  native: { "darwin-arm64": macFile, "linux-x64-gnu": linuxFile, "linux-x64-musl": alpineFile },
  wasm: () => readFileSync(wasmFile), // runs only when it is needed
});
```

**Read `effect` when a call throws.** `"none"` means the function never ran, so you may call again. `"uncertain"` means it may have run, so never repeat it blindly.

| You want to | Read |
|---|---|
| Know where the generated files go, or type-check them on Node.js and Deno | [Generated files](docs/javascript.md#generated-files) |
| Open a library without blocking, close it, or order the builds yourself | [Open a service](docs/javascript.md#open-a-service), [ship several builds](docs/javascript.md#ship-several-builds) |
| Know what a type becomes, or send bytes, large integers and long lists | [What crosses](docs/javascript.md#what-crosses) |
| Return objects, promises and streams, take callbacks, or cancel | [Objects, promises and callbacks](docs/javascript.md#objects-promises-and-callbacks) |
| Let Rust call your network or storage code at any time | [Let Rust keep your object](docs/javascript.md#let-rust-keep-your-object) |
| Decide whether a failed call may be repeated | [Errors, panics and traps](docs/javascript.md#errors-panics-and-traps) |
| Keep frames short, or bound memory and concurrency | [Keep the event loop free](docs/javascript.md#keep-the-event-loop-free), [limit what runs at once](docs/javascript.md#limit-what-runs-at-once) |
| Use workers, Node.js permissions or `deno --allow-ffi` | [Hosts, workers and permissions](docs/javascript.md#hosts-workers-and-permissions) |
| Skip opening for functions that share no state | [Choose the route for each call](docs/javascript.md#choose-the-route-for-each-call) |

## Call Rust from Kotlin or Java

The same module serves Java 8 and newer and Android 6 and newer. Enable the `java` feature and name a folder for each language you want. Without the feature a named folder fails the test. `cargo test` then writes the classes beside the TypeScript:

```sh
PANTALA_KOTLIN=app/generated PANTALA_PACKAGE=text cargo test   # or PANTALA_JAVA
```

Build the crate as a `cdylib` and add one line. The archive is not published yet, so [`pack:java`](#local-use) writes a Maven repository to name in your build:

```kotlin
implementation("anizoptera:pantala-kotlin:0.1.0")  // Kotlin, brings the coroutines
implementation("anizoptera:pantala:0.1.0")         // Java, brings nothing else
```

```kotlin
Library.named("textlib").use { library ->                  // or Library.at("/abs/libtextlib.so")
  val search = TextSearch(library)
  val found = search.findLines(Query("needle", limit = 10), document)
  if (found.ok) found.value else found.error               // a Rust Result
  search.count(document)                                   // an async fn is a suspend fun
  search.open(document).use { it.lines().flow().collect(::println) }
}
```

```java
try (Library library = Library.named("textlib")) {
  TextSearch search = new TextSearch(library);
  Outcome<List<String>, SearchError> found = search.findLines(new Query("needle", 10L), document);
  Later<Long> size = search.count(document); // join(), whenDone(..), cancel(true) or a CompletableFuture
}
```

[Kotlin and Java](docs/kotlin-and-java.md) says how threads, failures, objects and coroutines behave, which of the three ways into the library runs, and how a Rust program starts Java.

## Call Rust from Blood (experimental)

Enable the `blood` feature, name a folder in `PANTALA_BLOOD`, and `cargo test` writes the types and functions of your services in [Blood](https://github.com/anomalyco/blood). [The guide](docs/blood.md) shows how to link and call them.

## Call a C library

For your own Rust code use a [service](#call-rust-from-javascript). It cannot misread memory. For any other library with a C interface, declare what it exports:

```ts
import { openService } from "@anizoptera/pantala/binding";
import { cLibrary, struct } from "@anizoptera/pantala/c";

const Point = struct({ x: "f64", y: "i32" });
const shapes = cLibrary("/abs/libshapes.dylib", {
  checksum: { args: ["bytes+usize"], returns: "u64" },
  area: { args: ["pointer", "u32"], returns: "f64" },
  walk: { args: [{ callback: ["i32"], returns: "i32", failure: -1 }], returns: "i32" },
  render: { args: ["bytes+usize"], returns: "i32", later: true },
  version: { data: "i32" },
});

const opened = await openService(shapes);
if (!opened.ok) throw opened.error;
opened.value.checksum(new Uint8Array([1, 2])); // bigint
opened.value.version(); // reads the variable now
await opened.value.render(pixels); // runs on another thread
```

**The declarations must match the library.** Nothing can check them, and a wrong one can corrupt memory. Only a Blood library [can write its own](docs/foreign-libraries.md#call-a-blood-library-experimental). [Libraries you did not write](docs/foreign-libraries.md) covers structs, callbacks, `errno`, variadic functions, permissions, [Blood](docs/foreign-libraries.md#call-a-blood-library-experimental) and [WebAssembly modules](docs/foreign-libraries.md#bind-a-wasm-module).

## Generate TypeScript from Rust

Enable the `types` feature and derive `TS`. A `#[ts(export)]` type and everything it needs are written to `TS_RS_EXPORT_DIR` when `cargo test` runs.

```rust
use pantala::types::{Config, TS, WireValues};

#[derive(Clone, Copy, serde::Serialize, TS, WireValues)]
#[serde(rename_all = "kebab-case")]
enum Carrier { PlanMd, TodoJson }

Carrier::export_all(&Config::from_env())?;    // Carrier.ts: "plan-md" | "todo-json"
Carrier::export_values(&Config::from_env())?; // CarrierValues.ts: CarrierValues and isCarrier()
Carrier::ALL;                                 // [Carrier::PlanMd, Carrier::TodoJson]
```

[TypeScript from Rust](docs/typescript.md) lists what differs from `ts-rs` and gives each direction its own type.

## Local use

To try a change before its release, run `bun run pack:local` with an absolute output directory. It makes the archive that a release publishes. Install the archive or unpack it unchanged as a file dependency. This keeps build tools and Git hooks out of the consumer. Rebuild any bundle that embeds the loader. Updating the dependency leaves the old code in that bundle. For Kotlin and Java, `bun run pack:java <folder>` writes a Maven repository: `maven { url = uri("<folder>") }` in Gradle. It needs a Java below 22, one from 22 on, and `kotlinc`.

`bun run check` covers the source and the Rust tests, and compiles the crate for Windows, Linux and Android without running it there. `bun run check:installed` compiles and runs outside clients against the packed archive on Bun, Node.js, Deno, the installed browsers and `workerd`. It needs the pinned toolchains, [Blood](https://github.com/anomalyco/blood/releases) among them, and a C compiler, and prints what it could not run. `bun run check:linux` does the same on Linux for ARM and x64, Alpine included, and needs Docker and Zig. `bun run check:java` runs Java and Kotlin clients on every Java it finds, and `bun run check:android` runs them on every running emulator, also shrunk with R8. `bun run check:blood` lets Rust and Blood call each other and needs only Blood and Rust.

## License

Open source under [MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.

The type generation is ported from [ts-rs](https://github.com/Aleph-Alpha/ts-rs) under the [MIT license](rust/crates/pantala/LICENSE-MIT).
