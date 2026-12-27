# native-boundary

[Call Rust functions](#call-rust-from-javascript) from Bun, Node.js and Deno with one attribute, and from [browsers and Cloudflare Workers](#in-a-browser-or-a-cloudflare-worker) through WebAssembly. Use `native-boundary/binding` for synchronous methods on a cached host or a fresh service on Bun, Node.js or Deno. Use the Rust crate to [generate TypeScript from Rust types](#generate-typescript-from-rust) in place of `ts-rs` and to [copy a finished reply](#copy-a-reply-from-rust) into a JavaScript buffer. Both packages are private.

[Call other C libraries](#call-a-c-library) with `native-boundary/c` by declaring what they export. See the [design](docs/boundary.md) and [compatibility targets](docs/compatibility.md) for the intended scope.

## Call Rust from JavaScript

Enable the `calls` feature and put the functions in a module. Every `pub fn` becomes a TypeScript method.

```rust
use native_boundary::{calls, types::TS};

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

`cargo test` writes `textSearch.ts` to `TS_RS_EXPORT_DIR`, with the types it takes in `into/` and the ones it returns in `from/`. A type whose `#[ts(export_to = "../..")]` leaves that folder goes there too, because both directions cannot share one file. Build the crate as a `cdylib` and open it:

```ts
import { cachedBinding, nativeCalls } from "native-boundary/binding";
import { textSearch } from "./generated/textSearch";

const search = cachedBinding(nativeCalls("/abs/libsearch.dylib", textSearch));
const opened = search();
if (!opened.ok) throw opened.error;
const found = opened.value.findLines({ text: "a" }, "ab\ncd");
// { ok: true, value: string[] } | { ok: false, error: SearchError }
```

Ship more than one build, for example one for `wasm32-unknown-unknown`, and name them all. The library picks the best one for the runtime and falls back to the next:

```ts
const search = cachedBinding(
  offerBuilds(textSearch, {
    native: "/abs/libsearch.dylib",
    addon: { file: "/abs/search.node", serve: "callTextSearch" },
    wasm: () => readFileSync("/abs/search.wasm"), // runs only when it is needed
  }),
);
```

- **Order of the builds.** `offerBuilds` normally tries FFI, the addon, then WebAssembly. On Node the addon comes first when no function needs an immediate callback. The addon took less time on [small calls in the measured build](docs/benchmarks.md#one-service-over-each-route) but refuses `call(..)`. This Wasm build supports it but runs work on the thread draining the port. Choose a different order with [`prefer`](#bind-a-service) when those differences matter.
- **Bundle size.** `offerBuilds` brings the code for all three, about 3 KB compressed more than `nativeCalls` alone. If your release ships one build, use its own function there. Put the development choice inside `if (process.env.RELEASE !== "1") { .. }`: Bun removes such a block with its imports, but keeps the imports of code that follows an early `return`.
- **What crosses how.** A lone string and a returned `String` cross unencoded. Everything else is JSON, except lists of numbers.
- **Lists of numbers.** `&[f64]`, `Vec<f64>` and the lists of `f32` and of integers up to 32 bits cross as memory. JavaScript passes the matching typed array or a plain list, and gets a typed array back. `NaN`, `-0` and infinities survive. A number that does not fit, such as 1.5 for an `i32`, throws before the function runs. Bytes must be a `Uint8Array`. This holds for a whole argument or answer. A list inside a struct or an `Option` stays JSON, and so does one of 64-bit integers. For bytes at any depth use [`calls::Bytes`](#objects-promises-and-callbacks).
- **Large answers.** Rust keeps an answer that does not fit and JavaScript collects it. The function never runs twice.
- **What crosses inside JSON.** Every value arrives as itself or the call throws before the function runs. Text, finite numbers, truth values, lists, plain objects and whatever has a `toJSON` cross. A `Map`, a promise nobody awaited, an error, a nested function or any other object that JSON would print as `{}` is refused. `NaN` and infinities in an answer arrive as they are, at any depth. As an argument they need a list of numbers of their own. A missing argument or field is `None`, and `-0` becomes `0`. A fraction keeps every digit. For that the `calls` feature turns on `float_roundtrip` in `serde_json`, which holds for your whole build and makes reading long fractions a little slower.
- **Errors.** `Result` becomes `{ ok }`. A call failure with `effect: "none"` means the function never ran. With `"uncertain"` it may have run. Never replay it blindly. A damaged submission receipt can hide execution. A panic, unsafe integer or allocation failure can lose the answer after execution. For integers above 2^53 use [`calls::BigInt`](#objects-promises-and-callbacks).
- **Upgrading generated services.** Upgrade the Rust crate and JS runtime together, rebuild the library and run `cargo test` to regenerate the tables. Older tables without a `types` fingerprint cannot establish compatibility. The runtime compares signatures and nested type fingerprints before handing out a service. Loading can still run initializers. Comments do not affect the check. Handwritten `impl TS`, `Serialize` or `Deserialize` can change the wire format without changing the fingerprint.
- **After a panic.** A caught native unwind can leave the service callable. Its error can include the panic message unless the service [withholds it](#objects-promises-and-callbacks). An abort ends the process. A trapped Wasm service refuses further calls. Open a new instance.
- **Blocking.** An ordinary function runs on the calling thread. Use an `async fn` for long native work. In this Wasm build an async function still runs on the JS thread between yields. Move blocking work to a worker.

### In a browser or a Cloudflare Worker

The same generated table and the same Rust code, built for `wasm32-unknown-unknown`. Only the way to get the module differs:

```ts
import { openService, wasmCalls } from "native-boundary/binding";
import { textSearch } from "./generated/textSearch";

// Browser: compiles while it downloads.
const module = await WebAssembly.compileStreaming(fetch("/search.wasm"));
// Cloudflare Worker: import module from "./search.wasm";
const opened = await openService(wasmCalls(module, textSearch));
```

The [browser and Worker client](scripts/browser-client.mts) exercises [selected values, objects, promises, streams and callbacks](scripts/bridge-shapes-client.mts) and the experimental Blood module. Check the installed run for skipped engines. The [server client](scripts/service-client.mts) separately tests cancellation under load and recovery after a trap.

- **Large modules.** Chrome refuses to start a module above 8 MB on the main thread of a page. Open it in a `Worker`, which also keeps long calls off the page.
- **Signatures.** Browsers and Workers do not tell the signatures of a compiled module. A generated service compares its own fingerprints, so a stale build is still refused. For `wasmBinding` only names are checked then. Pass the bytes where you can.

### Choose the route for each call

When no call depends on an earlier one, promise it with `#[calls::export(stateless)]` and skip opening:

```ts
const words = statelessService(wordTools, offerBuilds(wordTools, { native: file, wasm: readModule }));
words.countWords("a b"); // 2
```

Each call takes the first build that can run it. The next one loads only when it is needed. If a permission is revoked, or a panic stopped the WebAssembly instance, the next call still gets its answer. A build that was missing is passed over while another one answers, which spares every call a look at the disk, and is looked for again before a call fails. A call that already ran is never repeated. When none is available, the call throws with the reason of every build in `errors`. Its `effect` is `"none"` unless a library failed while it loaded.

### Objects, promises and callbacks

```rust
use native_boundary::calls::{self, Callback};

#[calls::export]
pub mod files {
    use super::*;

    pub struct Reader { lines: Mutex<Lines> }

    pub fn open(path: &str) -> Result<Reader, String> { .. }

    impl Reader {
        pub async fn next(&self) -> Option<String> { .. }
        pub fn keep(&self, wanted: Callback<(String,), bool>) -> u32 { .. }
    }

    pub async fn import(paths: Vec<String>, progress: Callback<(u32,), ()>) -> Result<u32, String> {
        for (done, path) in (1..).zip(paths) {
            progress.request((done,)).await.map_err(|error| error.to_string())?;
        }
        ..
    }
}
```

```ts
const reader = files.open("/tmp/a.txt"); // { ok: true, value: Reader } | { ok: false, error: string }
if (!reader.ok) throw new Error(reader.error);
for (let line; (line = await reader.value.next()) !== null;) console.log(line);
reader.value.close();

const stop = new AbortController();
await files.import(["a", "b"], async (done) => show(done), stop.signal);
```

- **Large answers.** A list from 8 records, or 64 bare values, crosses as one column per field instead of JSON, nested records and lists included. Any other answer does so once the function's last answer was larger than 2 KB. JavaScript receives the same plain values either way. Maps, `f32`, enums with data in them and values more than 64 levels deep have no column and send the whole answer as JSON, so `Serialize` can run twice. Text kept from one record keeps the text of its whole column in memory. Where code made from text is forbidden, building the objects takes longer.
- **JSON you already have.** Return a type that wraps `Box<serde_json::value::RawValue>`. The text goes out without being parsed. Name its TypeScript type with `#[ts(as = "Settings")]` on the field.
- **Objects.** A `pub struct` in the module stays in Rust and JavaScript holds an object with its `pub` methods. Methods take `&self`, because several calls can use one object at once. Keep what changes in a `Mutex`. `close()` drops the object once running calls finish. One nobody closed is dropped after garbage collection. Rust requires `Send` and `Sync`. A type without them, such as one that holds an `Rc`, fits if you wrap it in [`send_wrapper::SendWrapper`](https://docs.rs/send_wrapper) and give the object no `async fn`: every call and the drop then stay on the thread that opened the service.
- **Objects, bytes and big integers anywhere.** `calls::Held<Reader>` is an object at any depth of an argument or an answer: `Vec<Held<Reader>>`, or a field of a struct. Make one with `Held::new(reader)`. It is a counted reference, so Rust can keep a clone. `calls::Bytes` does the same for a `Uint8Array`, for example for file paths that need not be UTF-8. `calls::BigInt<u64>` is a `bigint` in JavaScript, for integers above 2^53 such as hashes, database keys and nanoseconds. It takes any 64-bit or 128-bit integer, and an argument that does not fit is refused before the function runs. A plain `u64` stays a `number`, so an ordinary count needs no conversion. A map cannot have `BigInt` keys: use a `String`. All three also work in streams, errors and callbacks. If the answer never arrives, because the call was cancelled or failed, its objects are dropped. An empty `impl Ticket {}` in the module gives an object JavaScript can only pass back and close.
- **Several modules.** `nativeCalls(file, joinCalls({ files, search }))` opens modules of one library together, as `value.files` and `value.search`. A function takes an object of another module as `Held<Reader>`. Two modules cannot both export a class of the same name. Each keeps its own limit, and one stale module refuses the whole library. For a Node-API addon, let the forwarding function try each module and return the first answer that is not `NaN`. An object from a service opened separately is refused.
- **Promises.** An `async fn` returns a promise and takes an optional `AbortSignal` last. Native calls use Rust worker threads by default. To use a native executor such as Tokio, name its spawn function with `#[calls::export(spawn = crate::on_runtime)]`. Calls may finish out of order. When order matters, await each one or queue the work in an ordinary function.
- **Limits.** `#[calls::export(limit = 64)]` lets at most 64 async functions of each open module run at once. Without a limit, JavaScript submits immediately. Further calls wait in order with copied arguments. Calls of a module that have not ended may hold 256 MB of arguments together. The next one is then refused with `effect: "none"`, so await some and call again. Set another bound with `nativeCalls(file, { ...table, inputLimit: bytes })`. Stream reads bypass both limits. A cancelled call rejects at once but keeps its place until its work has ended, so a function that never awaits holds it to its end. A call waiting for another in the same module keeps its place, so leave enough places for those dependencies.
- **Streams.** Return `calls::Stream<T>` from `Stream::new(any_futures_stream)` or `Stream::from_iterator(iterator)`. Read it with `for await (const item of service.items())`. Native reads can batch up to 64 ready items, checking elapsed time between polls. This Wasm build and `Stream<Vec<u8>>` deliver one item at a time. Pulling limits reads from the stream, not what an independent producer buffers. Give such a producer a bounded channel: it then waits for its reader and ends once the reader leaves or the service closes, as [`make_numbers`](rust/crates/native-boundary/examples/service.rs) does. A read asked for before the service closes is still answered, and so are items that already arrived. Leaving the loop requests cancellation and closes handles in unread items. Close the handles in items you received yourself. A caught stream panic or conversion failure preserves the preceding items before the loop throws. A Wasm trap ends the instance.
- **Cancelling.** Call `controller.abort(reason)`. Dispatching an event alone does not cancel. The promise rejects at once with an `AbortError`. Its `effect` is `"none"` if the function is known never to have started and `"uncertain"` otherwise. An abort during conversion releases the reserved place without entering Rust. Rust drops a running function at its next `.await`. One that never awaits runs to its end.
- **Cleaning up first.** An `async fn` with a `calls::Cancellation` argument is told to stop and never dropped. JavaScript does not see the argument. The function awaits `cancellation.requested()`, cleans up and returns. Code that computes and cannot await looks at `is_requested()`, or at the shared `flag()` if it wants an `Arc<AtomicBool>`. The promise waits for that answer, so an object that was just opened still reaches you. If the function never started, the promise rejects as above.
- **Callbacks.** In an `async fn`, `request(..).await` runs the JavaScript function and waits for its answer or promise. That also slows Rust down to the speed of JavaScript. In an ordinary function, `call(..)` runs it at once and cannot take a promise. What it throws reaches the caller unchanged. A callback lives as long as the call that received it.
- **Events and input.** A pending call is a subscription: an `async fn` that awaits `on_event.request(..)` in a loop can use each answer, and aborting the call withdraws the function. To read a `ReadableStream` of the caller, take a `Callback<(), Option<Bytes>>` and await one chunk at a time. The source then never runs ahead of Rust. The [example](rust/crates/native-boundary/examples/service/bridge_shapes.rs) has both, as `watch` and `take_bytes`.
- **Many answers at once.** JavaScript delivers for about 2 ms, lets the host take a turn and goes on in the same order. One answer is never split, so page or stream what is large. A burst can take longer in total than in one block.
- **Closing the service.** New calls are refused at once. Accepted ones still answer. Then every object is dropped. The library itself stays loaded, because its threads outlive their work.
- **Revealing less.** JavaScript names every function, and both sides name every field that crosses. `#[calls::export(withhold)]` keeps the rest back: the C symbol no longer names the module, and JavaScript learns that a call was refused or failed, but not Rust's message. Debugging gets harder. Calls cost the same. Rust still prints a panic to stderr, and the compiler still puts source paths into the library unless your build removes them.
- **Exit.** A pending promise keeps the process running. An idle service does not.
- **Hosts without FFI.** Node 24 has none. Build the same library as a Node-API addon and let one addon function forward its four arguments to the generated `files::serve_call(&symbol, call, request, reply)`. Then name it as `addon` in [`offerBuilds`](#call-rust-from-javascript), or use `addonCalls("/abs/files.node", "callFiles", files)` alone. If your code has already loaded the addon, pass `exportsInUse: () => itsExports`, or the function last to `addonCalls`, so that it is not loaded twice. Everything works the same except `call(..)`, which is refused with `effect: "none"`.
- **Deno.** `--allow-ffi=<file>` is enough, except for `call(..)`. Deno lets native code call a function directly only with `--allow-ffi` for every file. Without it that one call fails with `effect: "none"`.
- **One package for several platforms.** Pick the file by `process.platform` and `process.arch`. Linux has two C libraries, and only `process.report.getReport().header.glibcVersionRuntime` tells them apart on Bun and Node: Alpine and other musl systems have none. Do not try both files with `prefer`. Alpine can load the glibc file, and elsewhere a musl file fails in a way that ends the search.
- **Worker startup failure.** If the default native pool cannot start any worker, each waiting call rejects with `effect: "none"`. No function ran. A later call can try again. A failed extra worker leaves the queue with the existing workers.
- **Closing.** Anything with a `close()` also works with `using`: a service, a borrow and every object. In a project whose TypeScript `lib` lacks `Symbol.dispose` only `close()` is typed.
- **Workers.** Each worker opens the library for itself. When one ends without closing, Rust drops its objects and cancels its calls as its thread leaves. Work that never awaits runs to its end without holding the worker. Node may need a quarter of a second to end it. Rust statics are shared by all threads of the process, so keep state per caller in an object.
- **Node permissions.** A generated table with `port: true` needs worker access as well as FFI or addon access, even for its synchronous methods. Without worker access the binding skips that build before loading it. A separate table with `port: false` needs no worker. Finish calls and close owned services before dropping access. After FFI revocation an idle cached service can exit, but Node can deny explicit native cleanup.
- **WebAssembly.** This build polls futures on the JS thread. A signal cannot interrupt a running poll.

## Call a C library

For your own Rust code use a [service](#call-rust-from-javascript). It cannot misread memory. For any other library with a C interface, declare what it exports:

```ts
import { openService } from "native-boundary/binding";
import { cLibrary, struct } from "native-boundary/c";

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

The methods are typed from the declarations. **The declarations must match the library.** Nothing can check them, and a wrong one can corrupt memory. A bare name such as `libc.so.6` lets the system find the file, and so does a path below `/usr/lib` or `/System` on macOS, where no file exists. Name the library that has the symbol: only Node can open the running program itself. The result is an ordinary binding, so [`prefer` and the other openers](#bind-a-service) work with it.

- **Signatures.** `cLibrary` captures the arguments, return type and callback contract at construction. Create a new binding to change them. Editing a callback later must never shorten its lifetime or change what C receives on failure.
- **Structs.** `struct` captures field order, types and inline array lengths once. Offsets in `read` and `write` are relative to the supplied view. The whole struct, including padding, must fit inside it. Supply every array element. A conversion error can leave earlier fields written, so discard that result.
- **Numbers.** 64-bit integers and `usize` arrive as `bigint`. A value that does not fit is refused before C runs.
- **Buffers.** `bytes+usize` and `bytes+u32` turn one `Uint8Array` into the address and the length. `bytes` passes only the address. C writes straight into it.
- **Text.** `cstring` adds the closing zero byte. A returned one is copied and never freed. For wide text pass its units and a closing zero as `bytes`, and read a returned `pointer` with `copyMemory`.
- **Variadic functions.** Write `"..."` where the C declaration has it, then what this call passes: `fcntl: { args: ["i32", "i32", "...", "bytes"], returns: "i32" }`. Without the marker C reads the wrong memory on Apple silicon and reports no error. After it only integers, pointers, text and buffers can follow. A float or a struct is refused.
- **Error codes.** Do not read `errno` with a second call. The runtime can change it in between: on Bun 6 of 400,000 readings were wrong.
- **What a host refuses.** Floats after `...`, `errno`, and structs by value on Node need a compiler that knows the target. Export one Rust function per C function and [call that](#call-rust-from-javascript). It works on every host, as [these three](rust/crates/native-boundary/examples/service/c_tools.rs) do.
- **Other names.** `closeFile: { symbol: "close", args: ["i32"], returns: "i32" }` calls `close` as `closeFile`. Use it for `close` and `then`, which the binding needs, and to declare one variadic function several times.
- **Structs.** `Point.write(value)` and `Point.read(bytes)` convert, with C's padding. Pass the bytes for a pointer, or name `Point` itself as the type to pass it by value.
- **Variables.** `{ data: type }` reads the value on every call. `{ data: "address" }` gives its place.
- **Callbacks.** A function works during the call. With `keep: true` it works until the library closes. If it throws, C gets `failure`, finishes, and then the call throws. With `anyThread: true` C may call it from its own threads, and it then runs later and returns nothing.
- **Later.** Leave buffers untouched until the promise settles. These calls cannot be cancelled. Deno can overlap them. Bun and Node run them one at a time on one worker per open library. If it exits before replying, the promise rejects with `effect: "uncertain"`. Check what changed before repeating the operation. The next `later` call starts a replacement worker.
- **Memory.** `copyMemory` and `viewMemory` read what an address points to, `addressOf` gives the address of a buffer and `cFunctionAt` calls a function pointer. You have to know that the memory is still valid.

| | Bun | Node.js | Deno |
|---|---|---|---|
| Struct by value | through its built-in C compiler | refused | yes |
| `cFunctionAt` | yes | yes, from a version with `DynamicLibrary.toFunction` (tested on 26.15.1) | yes |
| `anyThread` | yes | refused | yes |
| Permission | none | `--allow-ffi` under the permission model | `--allow-ffi=<file>`, or `--allow-ffi` for callbacks, variables, returned text and memory |

## Call a Blood library (experimental)

[Blood](https://github.com/anomalyco/blood) is a pre-alpha language that builds C libraries. When a Blood function crashes, it returns zero and leaves a note on its thread. Bound as an ordinary C library, that crash looks like the answer 0. `bloodLibrary` reads the note after every call and throws instead:

```ts
import { openService } from "native-boundary/binding";
import { bloodLibrary } from "native-boundary/blood";

// blood build crash --emit cdylib --emit-header crash.h -o libcrash.dylib
const opened = await openService(
  bloodLibrary("/abs/libcrash.dylib", {
    crash_divide: { args: ["i32", "i32"], returns: "i32" },
  }),
);
if (!opened.ok) throw opened.error;
opened.value.crash_divide(0, 3); // 0
opened.value.crash_divide(1, 0); // throws, effect: "uncertain", code: 2
```

Copy the declarations from the header Blood writes. They follow the same rules as [a C library](#call-a-c-library), and a slice `[u8]` is `bytes+usize`. After a crash, whatever the function already changed stays changed, and the next call works.

- **Both builds capture the declaration when you create the binding.** Create a new binding to change a signature. A later edit must never change how a checked call reads its answer.
- **No `later` and no callbacks.** The note stays on the thread that ran the call, and a nested call can erase it. For long work open the library in a `Worker`.
- **Keep the default runtime names.** A library built with `--rt-prefix` does not open.
- **Some crashes still end the process,** for example a second crash while Blood cleans up after the first.
- **Checked with Blood 0.0.23** on macOS arm64, on Bun, Node.js and Deno. Blood changes its own source before 1.0.

The WebAssembly build uses the same declarations in browsers and Cloudflare Workers. Check pointer width, writeback and crash recovery before substituting it for native code. A trapped instance cannot serve the next call.

```ts
// blood build crash --emit cdylib --target wasm32-unknown-unknown -o crash.wasm
const binding = prefer(bloodLibrary(file, declarations), bloodModule(readModule, declarations));
```

- **A crash ends that module.** The error carries the same `code`, and later calls throw with `effect: "none"` until you open it again.
- **A wrong declaration does not open** when you pass the bytes. A native library cannot tell.
- **Bytes are copied in and back,** also after a crash, so the caller sees what the function changed. `usize` and `pointer` have 32 bits there.
- **It uses SIMD.** Bun cannot compile that on an x64 processor without AVX, so the module does not open there.

## Generate TypeScript from Rust

Enable the `types` feature and derive `TS`. A `#[ts(export)]` type and everything it needs are written to `TS_RS_EXPORT_DIR` when `cargo test` runs.

```rust
use native_boundary::types::{Config, TS, WireValues};

#[derive(Clone, Copy, serde::Serialize, TS, WireValues)]
#[serde(rename_all = "kebab-case")]
enum Carrier { PlanMd, TodoJson }

Carrier::export_all(&Config::from_env())?;    // Carrier.ts: "plan-md" | "todo-json"
Carrier::export_values(&Config::from_env())?; // CarrierValues.ts: CarrierValues and isCarrier()
Carrier::ALL;                                 // [Carrier::PlanMd, Carrier::TodoJson]
```

**Moving from `ts-rs`.** Change the dependency and replace `ts_rs` with `native_boundary::types`. The derive, `#[ts(..)]` attributes, `TS_RS_*` variables and `*-impl` features keep their names. Expect these differences:

| `ts-rs` | Here |
|---|---|
| `#[ts(crate = "renamed")]` names the crate. | It names the path that holds `TS`, `renamed::types`. |
| A Cargo feature decides whether Serde attributes count, so another crate in the build can change your names. | Serde attributes always count. |
| Two imports with one name in one file: the second is lost and its field takes the wrong type. | The second gets an alias, `Status as Status2`. |
| Two types exported to one file under one name: one of them is lost. | The export fails and names both the file and the type. |
| A type that cannot be exported leaves the tree half written. | Nothing is written until the whole tree is rendered. Unchanged files are not touched. |
| A quote or backslash in a renamed variant or field prints broken TypeScript. | It is escaped. |
| One Serde attribute it does not know, such as `deserialize_with`, cancels every attribute in the same `#[serde(..)]` list. | The others still count. |
| `rename(serialize = "a", deserialize = "b")` is ignored. | The name Rust writes is used, or [either one by direction](#declare-each-direction). |

The first line of each file differs too, so update any check that looks for the old banner. Files of deleted types stay on disk until you remove them.

`WireValues` accepts enums without fields. It runs your real `Serialize`, so the list holds what Rust writes, in declaration order. It refuses two variants with one spelling and a union that disagrees with the list. A `#[serde(alias)]` is read but never written, so it is not in the list. For a field that must keep unknown strings, use the list to recognize known values and leave the rest as they are.

### Declare each direction

Rust often accepts less than it writes: it fills a missing field with a default, omits an empty one or reads another name. One type cannot describe both, so ask for the direction you need and give each its own folder.

```rust
use native_boundary::types::{Config, Direction, TS};

#[derive(serde::Serialize, serde::Deserialize, TS)]
struct Command {
    limit: Option<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    tags: Vec<String>,
}

let cfg = Config::from_env();
// What JavaScript may send: { limit?: number | null, tags?: ReadonlyArray<string> }
Command::export_all(&cfg.clone().with_out_dir("bindings/into").with_direction(Direction::IntoRust))?;
// What JavaScript receives: { limit: number | null, tags?: Array<string> }
Command::export_all(&cfg.with_out_dir("bindings/from").with_direction(Direction::FromRust))?;
```

Without a direction you get the declaration `ts-rs` prints. With one, Serde alone decides what can be missing, so `#[ts(optional)]` has no effect.

The derive cannot look inside `with`, `serialize_with`, `deserialize_with`, `into`, `from` or `try_from`. Exporting the affected direction fails and names the field until you say what crosses, for example `#[ts(type(deserialize = "string | null"))]`. The other direction still exports. A hand-written `Serialize` or `Deserialize` is invisible to the derive and gets no such error, so describe that type with `#[ts(as = "..")]`.

## Copy a reply from Rust

After a call reports the reply length, JavaScript allocates that much and calls again. Use `reply::copy_reply` for the second call. It needs no features, allocator or std.

```rust
use native_boundary::reply::{ReplyPart, copy_reply};

// SAFETY: the caller passes writable buffers of these lengths that do not overlap.
let copied = unsafe {
    copy_reply(&[
        ReplyPart { bytes: payload, destination: out, destination_length: out_length },
        ReplyPart { bytes: cursor, destination: cursor_out, destination_length: cursor_length },
    ])
};
```

Pass every output of the reply in one call. All lengths and addresses are checked before the first byte is written. A wrong one leaves every buffer unchanged and returns the part and the reason, so the same reply can be copied again. A longer buffer is refused as well as a shorter one. Check ownership and handle a discard **before** the call. Release the reply after success if your protocol says so.

## Bind a service

Give the factory an absolute filename and a trusted producer adapter. Expose only the methods the client needs. For example, a reader backed by an addon with a checked string result can use this installation.

```ts
import { cachedBinding, nativeAddon } from "native-boundary/binding";

function installReader(file: string) {
  const binding = cachedBinding(nativeAddon(file, host => {
    if (!host || typeof host !== "object" || !("read" in host)) throw Error("Missing reader");
    const read = host.read;
    if (typeof read !== "function") throw Error("Invalid reader");
    return {
      read(key: string) {
        const answer: unknown = read.call(host, key);
        if (typeof answer !== "string") throw Error("Invalid answer");
        return answer;
      },
    };
  }));
  return (key: string) => {
    const result = binding();
    if (!result.ok) throw result.error;
    return result.value.read(key);
  };
}
```

Use `nativeLibrary(file, symbols, project)` for direct FFI. Supply the actual host's declarations from the trusted producer. A wrong ABI can corrupt memory. Keep the acquired exports inside the projection. Return own synchronous methods. Reserve `close` and `then` for the boundary.

Grant access to the exact binary. When the runtime allows native loading without a separate filesystem grant, the adapter skips optional discovery. In that case even a missing file can look like failed initialization, so a thrown load error stops fallback.

For native callbacks created inside a JS environment use the producer's matched value bridge. Use `bunHostValues(file, { shim, address }, project)` with a Node-API shim whose `open` accepts the result of the named address function. Use `nodeHostValues(file, { bridge, abi, register, name }, project)` with the bridge's module ABI function, registration function and linked name. Only use these contracts with a trusted producer. They pin code in this environment once callbacks can escape. Closing a service ends its access without unloading registered code.

Use `prefer(first, second)` only for equivalent permitted offers. The first sets the interface. Each alternate must accept the entire argument tuple and deliver the promised result. Use strict TypeScript and give each operation a single signature. Wrap overloads or argument conversions in the adapter.

Missing prerequisites can skip a route. Return `incompatible` only when initialization and your compatibility check leave no effect that would make another attempt unsafe. A throw or failed rollback stops selection. Inspect `steps` for actual entries. Keep causes private. Never retry a failed or cancelled open automatically.

`cachedBinding` returns a lazy reader pinned to its installation. Reuse it for that owner's lifetime. Reentry during host registration fails only the nested request, even through a second reader. The optional recovery reporter runs after publication. Delivery never waits for the reporter. Handle reporting errors there if they matter. The binding ignores both throws and rejected promises.

For fresh ownership use `await openService(binding, signal)`. Cancellation can end the wait for file discovery or Wasm compilation. After entry, rollback must finish before the caller can know whether cleanup succeeded. Close the successful value on every exit. Close is idempotent and stops new calls immediately. Keep both errors if work and close fail. Native initialization and the methods themselves run on the calling thread. Run blocking work on a worker.

Use `const borrow = shareService(binding)` when overlapping readers must see the **same instance**. Each `await borrow(signal)` gets its own close right. Cancellation before handoff withdraws just that request. The last close releases the instance. A new group opens independently. Share only between callers with the same authority, interface and permitted alternatives.

For either call, omit the signal or pass `controller.signal` and cancel with `controller.abort(reason)`. Dispatching an event alone does not cancel. Passing the controller itself returns `failed` before discovery or reuse.

When cancellation has no effect, the first read of `result.error` captures the stack. This keeps stack formatting out of mass cancellation even after a blocked route or clean refusal. Failures and uncertain effects keep the original diagnostic context. Repeated reads return the same error. The message says why where this library knows it, such as a library built from other source. A loader’s own error can name a path, so it stays in `error.causes`.

Closing a borrower blocks its saved methods even during a permission check. A sibling can keep the instance alive. A call already inside the producer can finish.

Check `error.effect` before deciding whether to repeat an open. Startup can write memory before cancellation or permission loss prevents delivery. In that case expect `uncertain` even after successful cleanup. A `ready` step means initialization succeeded. Only an `ok` result gives you the service.

If startup or rollback fails while you withdraw, expect `failed`. If nobody accepts a ready service, the library closes it once. Each affected borrower receives the earlier route failures, the shared failure and only its own cancellation reason in `error.causes`. A cleanup error comes last. Withdrawal waits for that attempt's cleanup, never for a sibling's next route.

## Capture an existing TypeScript interface

When a trusted producer supplies more than one caller needs, generate the projection's private lookup at build time. With TypeScript 7 installed, `await emitHostCapture(tsconfig, sourceFile, exportName)` from `native-boundary/generate` returns an ES module. Import its `captureHost` into the adapter and call it on the acquired exports. Keep the compiler in the build.

Use an exported interface of named methods, constructors and static or nested factories. The generated lookup captures receivers and checks the declared roles without running constructors. It cannot certify parameter types, effects, returned instances or replies. Keep those conversions and checks in the producer adapter. Never hand a captured native object to the application.

## Bind a Wasm module

Use `wasmBinding` from the same entry point for a trusted module, passed as bytes or as a `WebAssembly.Module`. Declare only required exports and the imports the module may use.

```ts
const scalar = { parameters: ["i32"], result: "i32" } as const;
const binding = wasmBinding(bytes, { read: scalar }, {
  app: { answer: { ...scalar, failure: -1, call: (x: number) => x + 5 } },
});
const opened = await openService(binding);
if (!opened.ok) throw opened.error;
try {
  return opened.value.read(17);
} finally {
  opened.value.close();
}
```

The module must define what the callback's failure reply means. A throw, promise or invalid reply sends that value to Wasm and fails the enclosing JS call. Startup can [write memory before trapping](docs/measurements.md#wasm-ownership-and-initialization). Never replay that open.

The binding snapshots the byte span and checks signatures before startup. Of a compiled module it can check only the names. Use signed i32 numbers, signed i64 bigints, f32 or f64 numbers and single or void results. Imported memory is caller-owned. Refresh views after growth. Compilation can be shared across fresh instances. Startup and calls run synchronously, so isolate unbounded work on a worker.

For offsets or handles, pass a fourth argument to `wasmBinding`, a projection from checked exports to domain methods. Create the handle table **inside** that projection, once per instance. Give the caller opaque objects and resolve them only through that table. Retire a handle before release. A new view after growth cannot prove that the allocation is still live. Startup has already run, so projection failure stops selection.

## Use values Rust hands over directly

Rust can hand JavaScript live values, such as an object whose methods run in Rust, through a small bridge addon. On Bun, `openBunServices<Services>(file, shim, addresses)` from `native-boundary/bun` resolves the producer's address exports together and returns a typed constructor by key. Pin only borrowed results. On Node, `openLinkedValues(file, bridge)` from `native-boundary/node` uses the bridge path, ABI export, registration export and linked name. Keep the name tied to one producer. Supply trusted declarations and check the returned exports before use. For ordinary calls prefer a [generated service](#call-rust-from-javascript), which needs no bridge.

## Bind services on a process-owned host

Use `pinService(load)` from `native-boundary/open` for one lazy, synchronous acquisition per installation. Call the returned reader to borrow the original service, including its constructors and async methods. The host owns its lifetime. Use `reader.optional()` only where a clean refusal permits an independent route. Set `retry: "clean"` only when a later call can safely retry a temporary refusal. A sibling's `assertIdle` can guard startup before a dependent reader caches anything.

Use `borrowService(primary, alternate, report)` only for interchangeable, retry-safe lookups. An ordinary throw starts the alternate even if the first lookup wrote data or failed to clean up, and TypeScript cannot check native effects. If a throw can leave an effect behind, acquire inside `constructService`, which stops the search. Reporting cannot change the answer. Select the host **before** calling `constructService(create)` for a fresh owner. A throw during construction vetoes outer fallback because native code may already have published the owner. Never put a product operation inside a lookup.

Return a synchronous service object or throw. A promise or missing service leaves ownership uncertain and stops fallback, even from JavaScript. Check the producer's members in the adapter before returning the object.

## When fallback is safe

After a successful read, use `closeBinding(() => handle.close())` from `native-boundary/open` for a synchronous release. Call it once. Failure or incomplete cleanup throws `BindingCleanupError` even though the read succeeded.

In a synchronous adapter use `rollbackBinding(error, () => handle.close())` from `native-boundary/open` when setup fails. Supply independent releases in cleanup order. Return each close result directly so a pending promise stays visible. Clean rollback rethrows the original failure. A throw or non-void result blocks fallback and preserves the original and cleanup errors in order. Never use rollback to turn uncertain work into a clean refusal.

When adapting a binding result to an older loader from the same installation, throw its original error. Only a clean refusal permits fallback. A failed or cancelled open, pending synchronous work and failed service cleanup stop outer selection even through a cached error or an exhausted pair. Wrapping the error yourself loses that decision. Keep operations outside loaders. An ordinary application exception carries no retry decision.

Before caching a failure as unavailable or replacing it with a diagnostic, check `blocksBindingFallback(error)` from `native-boundary/open`. If true, preserve and rethrow that error. False means this installation has no veto. The producer must still allow retry. Keep loaders and selectors on the same installed copy.

Use `BindingCleanupError.is(error)` only to identify cleanup failures. Existing loaders can throw `new BindingCleanupError([failure, cleanup], "Binding cleanup failed", { cause: failure })` after failed rollback. Include just the cleanup error if acquisition succeeded. Pending work and lost handoffs can block fallback without a cleanup error.

**@deprecated** Automatic retry after incomplete cleanup or an uncertain effect. Use one route if initialization or async handoff can leave uncertain effects or cannot reliably mark failed cleanup. Check outer loaders and later calls too.

`borrowService` keeps no cache. If callers share a binding, mark the open pending and stop synchronous reentry before calling it. Throwing inside the first lookup can start the alternate. Store the outcome before issuing a warning. Otherwise a loader or warning handler can [open the same resource twice](docs/measurements.md#construction-and-generated-bindings).

Keep reporting failures from interrupting delivery or cleanup. Reading the message of the error passed to `report` can run loader code and throw. Treat that error as private diagnostics. For public reporting, [build a separate error](docs/boundary.md#release-exposure) without attaching the original.

When both lookups fail, `AggregateError.errors` keeps both causes in order, even when identical or nested.

**@deprecated** Inferring attempts from errors. Count entries inside the loader. One loader can throw its own aggregate of two causes.

## Local use

Run `bun run pack:local` with an absolute output directory. Install the archive or unpack it unchanged as a file dependency. This keeps build tools and Git hooks out of the consumer. Rebuild any bundle that embeds the loader. Updating the dependency leaves the old code in that bundle.

Run `bun run check:installed` separately from `bun run check`. It compiles outside clients against the packed declarations and exercises native FFI and Wasm on all three server hosts, Node-API on Bun and Node, and Wasm in available browsers and `workerd`. This requires the pinned toolchains and a native linker. A skipped host gives no evidence about that host.

With the [local service client](docs/measurements.md#installed-binding-clients), add `--consumer` to compare metadata, catalog reads and a stateful object through release on the same binary. Bun must deliver them through FFI and recover through Node-API in development when the FFI file is missing. A type fingerprint refusal means that replacement failed. Follow [the service upgrade instructions](#call-rust-from-javascript) before using the new runtime.

These checks exercise selected calls. They cannot establish [full compatibility](docs/compatibility.md#proof-of-coverage) or show that your application uses the replacement. Check your ordinary entry point with the packed dependency and verify that withholding the replaced operation changes the result.

Check the [excluded cases](docs/measurements.md) before [reproducing a benchmark](docs/benchmarks.md#rerunning). A driver can omit failed cases and still exit successfully.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.

The type generation is ported from [ts-rs](https://github.com/Aleph-Alpha/ts-rs) under the [MIT license](rust/crates/native-boundary/LICENSE-MIT).
