# native-boundary

One typed boundary between Rust and JavaScript, Kotlin or Java:

- [Call Rust functions](#call-rust-from-javascript) from Bun, Node.js and Deno with one attribute, and from [browsers and Cloudflare Workers](#in-a-browser-or-a-cloudflare-worker) through WebAssembly.
- [Call the same functions from Kotlin and Java](#call-rust-from-kotlin-or-java), on the JVM and on Android, or [start Java from Rust](#start-java-from-rust).
- [Generate TypeScript from Rust types](#generate-typescript-from-rust), in place of `ts-rs`.
- [Call any C library](#call-a-c-library), a [Blood library](#call-a-blood-library-experimental) or a [WebAssembly module](#bind-a-wasm-module) by declaring what it exports.

It needs Bun 1.4.0, Node.js 22 or Deno 2.6.10, or a newer one. Node.js has FFI from 26 on and takes the addon or WebAssembly before that. C structs by value and `errno` need Bun 1.4.5. Kotlin and Java need Java 8 or Android 6.

Both packages are private until the first release. [How it works](docs/boundary.md), [what is covered](docs/compatibility.md) and [the figures behind it](docs/measurements.md) are separate.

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

`cargo test` writes `textSearch.ts` to `TS_RS_EXPORT_DIR`, with the types it takes in `into/` and the ones it returns in `from/`. A type whose `#[ts(export_to = "../..")]` leaves that folder goes there too, because both directions cannot share one file. The import below suits Bun and bundlers. Node.js and Deno need file extensions: set `TS_RS_IMPORT_EXTENSION=ts` for `cargo test` and import `"./generated/textSearch.ts"`, or use `js` for both if you compile them first. Build the crate as a `cdylib` and open it:

```ts
import { cachedBinding, nativeCalls } from "native-boundary/binding";
import { textSearch } from "./generated/textSearch";

const search = cachedBinding(nativeCalls("/abs/libsearch.dylib", textSearch));
const opened = search();
if (!opened.ok) throw opened.error;
const found = opened.value.findLines({ text: "a" }, "ab\ncd");
// { ok: true, value: string[] } | { ok: false, error: SearchError }
```

Ship more than one build, for example one for [WebAssembly](#in-a-browser-or-a-cloudflare-worker), and name them all. The library picks the best one for the runtime and falls back to the next:

```ts
const search = cachedBinding(
  offerBuilds(textSearch, {
    native: "/abs/libsearch.dylib",
    addon: { file: "/abs/search.node", serve: "callTextSearch" },
    wasm: () => readFileSync("/abs/search.wasm"), // runs only when it is needed
  }),
);
```

- **Order of the builds.** For a service with immediate callbacks, `offerBuilds` tries FFI with callback access, then WebAssembly. An addon or a file-only Deno grant can still serve other methods when no Wasm build is offered. Both refuse immediate callbacks. Wasm runs work on the thread draining the port. Without immediate callbacks the order is FFI, addon, Wasm, except on Node where the addon comes first based on [small calls in the measured build](docs/measurements.md#which-build-to-try-first). Use [`prefer`](#open-a-service) to specify an order yourself.
- **Bundle size.** `offerBuilds` brings the code for all three, about 4 KB compressed more than `nativeCalls` alone. If your release ships one build, use its own function there. Put the development choice inside `if (process.env.RELEASE !== "1") { .. }`: Bun removes such a block with its imports, but keeps the imports of code that follows an early `return`.
- **What crosses how.** A lone string and a returned `String` cross as UTF-8. If a function takes only numbers and truth values, they cross as memory. `-0` reaches an `f64` as itself, and anything but a finite number or a boolean, such as `new Number(5)`, throws before the function runs. A number or truth value as the whole answer crosses the same way. Structured answers can use [columns](#objects-promises-and-callbacks) in place of JSON. Nested lists arrive as ordinary arrays in either format.
- **Lists of numbers.** `&[f64]`, `Vec<f64>` and the lists of `f32` and of integers up to 32 bits cross as memory. JavaScript passes the matching typed array or a plain list, and gets a typed array back. `NaN`, `-0` and infinities survive. A number that does not fit, such as 1.5 for an `i32`, throws before the function runs. Bytes must be a `Uint8Array`. This holds for a whole argument or answer. Use ordinary arrays for lists inside a struct or an `Option` and for lists of 64-bit integers. For bytes at any depth use [`calls::Bytes`](#objects-promises-and-callbacks).
- **Large answers.** Rust keeps an answer that does not fit and JavaScript collects it. The function never runs twice.
- **What crosses inside JSON.** Every value arrives as itself or the call throws before the function runs. Text, finite numbers, truth values, lists, plain objects and whatever has a `toJSON` cross. A `Map`, a promise nobody awaited, an error, a nested function or any other object that JSON would print as `{}` is refused. `NaN` and infinities in an answer arrive as they are, at any depth. As an argument they need a list of numbers of their own. A missing argument or field is `None`, and `-0` becomes `0`. A fraction keeps every digit. For that the `calls` feature turns on `float_roundtrip` in `serde_json`, which holds for your whole build and makes reading long fractions a little slower.
- **Resizing buffers.** A valid empty view is accepted. A detached view or one that no longer fits its buffer fails before entry. Resize the buffer to fit or pass a live view.
- **Reading input.** Each JSON field is read once, so a getter cannot pass the check with one value and send another. A hole in a list becomes `null`.
- **Errors.** `Result` becomes `{ ok }`. A call failure with `effect: "none"` means the function never ran. With `"uncertain"` it may have run. Never replay it blindly. An error thrown by a direct [callback](#objects-promises-and-callbacks) gets `"uncertain"` too. Look in `cause` for a frozen error, a thrown value that is no error or an inner refusal. A panic or an unsafe integer can lose the answer after execution. For integers above 2^53 use [`calls::BigInt`](#objects-promises-and-callbacks).
- **Upgrading generated services.** Upgrade the Rust crate and JS runtime together, rebuild the library and run `cargo test` to regenerate the tables. The runtime compares its protocol, the signatures and nested type fingerprints before handing out a service, so a forgotten half of the upgrade is refused by name. Loading can still run initializers. Comments do not affect the check, but renaming the module or its Cargo package does. Handwritten `impl TS`, `Serialize` or `Deserialize` can change the wire format without changing the fingerprint.
- **After a panic.** A caught native unwind can leave the service callable. Its error can include the panic message unless the service [withholds it](#objects-promises-and-callbacks). A panic while Rust drops an object, an argument or an unread answer reaches only Rust's panic hook. `close()` does not throw for it, and everything else is still released. An abort ends the process. A Wasm trap interrupts outstanding submissions with `effect: "uncertain"` even while a callback is pending. Queued and new calls fail with `effect: "none"`. Close the trapped service and open a new instance from the same binding. Keeping the binding retains compiled code without keeping the closed instance alive.
- **Blocking.** An ordinary function runs on the calling thread. Use an `async fn` for long native work. In this Wasm build an async function still runs on the JS thread between yields. Move blocking work to a worker.
- **Frame-sensitive callers.** [Open, call and close in a worker](scripts/worker-client.mts). Start it before the interaction and reuse it across jobs. [Worker startup and large replies](docs/measurements.md#turns-of-about-2-ms) can themselves miss a frame. Wait for a ready message before relying on startup and a completion receipt before ending a process that owns writes. Keep handles and immediate callbacks in that worker. The addon supports async callbacks only. Send typed arrays when available. Transfer a buffer only if you own all its views and can give them up. Return just the fields the caller needs.

On a server choosing Wasm directly, read the file asynchronously before calling `wasmCalls`, as in the [route comparison](scripts/compare-routes.mts). Pass the bytes to retain signature checks. A synchronous fallback reader avoids opening an unused file but can block when selected.

### In a browser or a Cloudflare Worker

The same generated table and the same Rust code, built for `wasm32-wasip1`. Only the way to get the module differs:

```ts
import { openService, wasmCalls } from "native-boundary/binding";
import { textSearch } from "./generated/textSearch";

// Browser: compiles while it downloads.
const module = await WebAssembly.compileStreaming(fetch("/search.wasm"));
// Cloudflare Worker: import module from "./search.wasm";
const opened = await openService(wasmCalls(module, textSearch));
```

The [browser and Worker client](scripts/browser-client.mts) exercises [selected values, objects, promises, streams and callbacks](scripts/bridge-shapes-client.mts) and the experimental Blood module. Check the installed run for skipped engines. The [server client](scripts/service-client.mts) separately tests cancellation under load and recovery after a trap.

- **Time, random numbers and printing.** On `wasm32-wasip1` ordinary Rust has them in every host: `SystemTime::now()`, `Instant`, `getrandom` and whatever builds on it, and `println!` and panic messages in the console. Files, sockets, environment variables, threads and sleeping are absent, and Rust gets the usual error or panic for them. `wasm32-unknown-unknown` works too. There a clock panics, random numbers need a crate that brings its own JavaScript, and a panic leaves no message. A module that needs `wasm-bindgen` is refused.
- **Large modules.** Chrome refuses to start a module above 8 MB on the main thread of a page. Open it in a `Worker`, which also keeps long calls off the page.
- **Signatures.** A compiled module exposes names and kinds but hides scalar signatures. A generated service compares its own fingerprints, so a stale build is still refused. Pass bytes to `wasmBinding` where you can.

### Choose the route for each call

When no call depends on an earlier one, promise it with `#[calls::export(stateless)]` and skip opening:

```ts
const words = statelessService(wordTools, offerBuilds(wordTools, { native: file, wasm: readModule }));
words.countWords("a b"); // 2
```

Each call takes the first build that can run it. The next one loads only when it is needed. If a permission is revoked, or a panic stopped the WebAssembly instance, the next call still gets its answer. A build that was missing is passed over while another one answers, which spares every call a look at the disk, and is looked for again before a call fails. A call that already ran is never repeated. When none is available, the call throws with the reason of every build in `errors`. Its `effect` is `"none"` unless a library failed while it loaded.

If a Wasm supplier throws, the same call never invokes that offer again. The next call can try it again. A failed initializer stays failed because it may already have changed state.

### Objects, promises and callbacks

Closing the service immediately refuses new calls through its objects, including detached methods. Calls already admitted still finish. A joined service needs the name `close` for itself.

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
- **JSON you already have.** Return a type that wraps `Box<serde_json::value::RawValue>`. JavaScript gets the text without Rust parsing it, and Kotlin and Java get the values in it. Name its TypeScript type with `#[ts(as = "Settings")]` on the field.
- **Objects.** A `pub struct` in the module stays in Rust and JavaScript holds an object with its `pub` methods. Methods take `&self`, because several calls can use one object at once. They are no own properties in JavaScript, so compare two objects with `===`. A deep comparison can call different ones equal. Keep what changes in a `Mutex`. `close()` drops the object once running calls finish. One nobody closed is dropped after garbage collection. An object you passed to an `async fn` or returned from a callback stays with Rust as long as it needs it, so you may close yours at once. Rust requires `Send` and `Sync`. A type without them, such as one that holds an `Rc`, fits if you wrap it in [`send_wrapper::SendWrapper`](https://docs.rs/send_wrapper) and give the object no `async fn`: every call and the drop then stay on the thread that opened the service.
- **Objects, bytes and big integers anywhere.** `calls::Held<Reader>` is an object at any depth of an argument or an answer: `Vec<Held<Reader>>`, or a field of a struct. Make one with `Held::new(reader)`. It is a counted reference, so Rust can keep a clone. `calls::Bytes` does the same for a `Uint8Array`, for example for file paths that need not be UTF-8. `calls::BigInt<u64>` is a `bigint` in JavaScript, for integers above 2^53 such as hashes, database keys and nanoseconds. It takes any 64-bit or 128-bit integer, and an argument that does not fit is refused before the function runs. A plain `u64` stays a `number`, so an ordinary count needs no conversion. A map cannot have `BigInt` keys: use a `String`. All three also work in streams, errors and callbacks. If the answer never arrives, because the call was cancelled or failed, its objects are dropped. An empty `impl Ticket {}` in the module gives an object JavaScript can only pass back and close.
- **Reopening a service.** Reuse the same binding for independent services from one build. Generated FFI services with a port keep the checked library loaded across opens. Each opening checks access and owns its objects, callbacks and shutdown. Keep the file in place for reply workers. Windows does not let anybody delete or replace it before the process ends, so give an update a new name. Use a distinct path and binding for a different build.
- **Several modules.** `nativeCalls(file, joinCalls({ files, search }))` opens modules of one library together, as `value.files` and `value.search`. A function takes an object of another module as `Held<Reader>`. Two modules cannot both export a class of the same name. In Kotlin and Java that holds for every type of the program, because all of them share a package, and the export refuses the second. Each keeps its own limit, and one stale module refuses the whole library. Do not link two versions of one package that exports a service: where its functions are the same in both, the linker can keep one version without saying so. `cargo tree -d` lists such pairs. For a Node-API addon, let the forwarding function try each module and return the first answer that is not `NaN`. An object from a service opened separately is refused.
- **Functions behind a feature.** `#[cfg(..)]` works on a function, a method, an `impl` and a method of a [trait you keep](#let-rust-keep-your-object). Generate with the features you ship, because a build with others is refused as a stale one.
- **Modules that a macro writes.** `macro_rules!` can write the whole module, with `#[calls::export]` on it. The attribute sees only what stands in the module: a function that comes from a macro called inside it, or from another file, does not cross. Bring one in with a `pub fn` that calls it.
- **Promises.** An `async fn` returns a promise and takes an optional `AbortSignal` last. Native calls use Rust worker threads by default. To use a native executor such as Tokio, name its spawn function with `#[calls::export(spawn = crate::on_runtime)]`. Calls may finish out of order. When order matters, await each one or queue the work in an ordinary function.
- **Concurrency.** `#[calls::export(limit = 64)]` lets at most 64 async functions of each open module run at once. Without a limit, JavaScript submits immediately. Further calls wait in order with copied arguments. A call waiting for another in the same module keeps its place, so leave enough places for those dependencies.
- **Input memory.** The async calls of one module that have not ended may hold 256 MB of encoded arguments together. The next one is refused with `effect: "none"`, so await some and call again. Set another bound with `nativeCalls(file, { ...table, inputLimit: bytes })`, or on each table before joining. A call alone may bring any amount. A cancelled call keeps its bytes and its place until Rust lets go of the work.
- **What the bound leaves out.** Results, callback payloads and whatever Rust stores itself. Stream reads pass both limits, so await each before asking for the next.
- **Large numeric inputs.** Prefer the generated method's typed array when you already own one. Plain lists are checked and copied in one pass before the caller can change them, even when the answer comes later. A million plain numbers usually hold the thread for 1 to 3 ms and a typed array for under 0.5, growing with the length. Getters run synchronously and can delay submission.
- **Streams.** Return `calls::Stream<T>` from `Stream::new(any_futures_stream)` or `Stream::from_iterator(iterator)`. Read it with `for await (const item of service.items())`. A read takes up to 64 items that are ready. While the reader takes them all, each further read may take twice as many, up to 1,024. It ends after about 1 ms of polling, and large items make reads shorter again. Leaving the loop early therefore wastes at most 64 items or about as many as you read, whichever is more. `Stream<Vec<u8>>` and other streams of number arrays deliver one item at a time. Pulling limits reads from the stream, not what an independent producer buffers. Give such a producer a bounded channel: it then waits for its reader and ends once the reader leaves or the service closes, as [`make_numbers`](rust/crates/native-boundary/examples/service.rs) does. Every `next()` requested before the service closes is answered in order, even when another read is pending. Later reads can drain items that already arrived. Call `return()` to cancel outstanding reads. Leaving the loop requests cancellation and closes handles in unread items. Close the handles in items you received yourself. A caught stream panic or conversion failure preserves the preceding items before the loop throws. A Wasm trap ends the instance and loses the items of that read.
- **Cancelling.** Call `controller.abort(reason)`. Dispatching an event alone does not cancel. The promise rejects at once with an `AbortError`. Its `effect` is `"none"` if the function is known never to have started and `"uncertain"` otherwise. An abort during conversion releases the reserved place without entering Rust. Rust drops a running function at its next `.await`. One that never awaits runs to its end.
- **Cleaning up first.** An `async fn` with a `calls::Cancellation` argument is told to stop and never dropped. JavaScript does not see the argument. The function awaits `cancellation.requested()`, cleans up and returns. Code that computes and cannot await looks at `is_requested()`, or at the shared `flag()` if it wants an `Arc<AtomicBool>`. The promise waits for that answer, so an object that was just opened still reaches you. If the function never started, the promise rejects as above.
- **Callbacks.** In an `async fn`, `request(..).await` runs the JavaScript function and waits for its answer or promise. That also slows Rust down to the speed of JavaScript. In an ordinary function, `call(..)` runs it at once and cannot take a promise. The error it throws reaches the caller. Another call refused inside it arrives as the `cause`, because its `effect: "none"` would be false for the call around it. A callback lives as long as the call that received it. Rust can keep [an object of yours](#let-rust-keep-your-object) for longer.
- **Events and input.** A pending call is a subscription: an `async fn` that awaits `on_event.request(..)` in a loop can use each answer, and aborting the call withdraws the function. To read a `ReadableStream` of the caller, take a `Callback<(), Option<Bytes>>` and await one chunk at a time. The source then never runs ahead of Rust. The [example](rust/crates/native-boundary/examples/service/bridge_shapes.rs) has both, as `watch` and `take_bytes`.
- **Many answers at once.** All services on a thread share about 2 ms of delivery, then the host takes a turn and delivery goes on in the same order. A burst can take longer in total than in one block. One answer is never split, though a large column reply is decoded across turns. Converting arguments, your callback, a JSON parse and one Rust poll on Wasm each run to their end. Page or stream what is large.
- **Progress on WebAssembly.** Futures take turns with JavaScript between their polls, so another call can finish or cancel. A large `Vec<T>` answer is packed across turns as well if `T: Send`. The function's own computation is not split.
- **Closing the service.** New calls are refused at once. Accepted ones still answer. Then every object is dropped. The library itself stays loaded, because its threads outlive their work.
- **Revealing less.** JavaScript names every function, and both sides name every field that crosses. `#[calls::export(withhold)]` keeps the rest back: the C symbol no longer names the module, and JavaScript learns that a call was refused or failed, but not Rust's message. Debugging gets harder. Calls cost the same. Rust still prints a panic to stderr, and the compiler still puts source paths into the library unless your build removes them.
- **Nested traps.** If an immediate callback traps the same Wasm instance, the enclosing call fails with the original trap even if the callback catches it. Later callbacks on that instance stop. Do not retry the enclosing call blindly.
- **Exit.** Pending calls keep the process running. An idle service does not.
- **Hosts without FFI.** Node 24 has none. Build the same library as a Node-API addon and let one addon function forward its five arguments, `(service: f64, call: u32, request: &[u8], length: u32, reply: &mut [u8]) -> f64`, to the generated `files::serve_call`. Then name it as `addon` in [`offerBuilds`](#call-rust-from-javascript), or use `addonCalls("/abs/files.node", "callFiles", files)` alone. If your code has already loaded the addon, pass `exportsInUse: () => itsExports`, or the function last to `addonCalls`, so that it is not loaded twice. Everything works the same except `call(..)`, which is refused with `effect: "none"`.
- **Deno.** `--allow-ffi=<file>` is enough, except for `call(..)`. Deno lets native code call a function directly only with `--allow-ffi` for every file. Without it that one call fails with `effect: "none"`. Revoking the file grant also stops new calls through objects and stream readers you already hold. Close them to release their resources.
- **One package for several platforms.** Pick the file by `process.platform` and `process.arch`. Linux has two C libraries, and only `process.report.getReport().header.glibcVersionRuntime` tells them apart on Bun and Node: Alpine and other musl systems have none. Do not try both files with `prefer`. Alpine can load the glibc file, and elsewhere a musl file fails in a way that ends the search. Rust builds no `cdylib` for musl by default: set `RUSTFLAGS="-C target-feature=-crt-static"`. The file then needs `libgcc_s.so.1`, which the Alpine images of Node, Bun and Temurin have and a bare Alpine gets with `apk add libgcc`. On Windows a library built with the tools of Microsoft needs `vcruntime140.dll`, which a new Windows does not have, and then loading ends the search too. Build with `-C target-feature=+crt-static` and it needs nothing.
- **Worker startup failure.** If the default native pool cannot start any worker, each waiting call rejects with `effect: "none"`. No function ran. A later call can try again. A failed extra worker leaves the queue with the existing workers.
- **Who waits for answers.** Bun FFI is woken by Rust and Deno waits without a thread of its own. Node FFI, addons and Bun FFI inside a worker start one reply worker per service at the first promise or stream read. On Node and for addons it opens the file again, so keep that file in place, also when you pass `exportsInUse`. If another library took its place, the call is refused. Deno needs the worker only for an addon whose exports you wrapped or whose symbols are hidden, and blocks 10 to 14 ms to start it.
- **When the reply worker fails.** Without permission to start it, the call rejects with `effect: "none"` and synchronous methods go on working. If it dies later, the service stops: sent calls reject with `"uncertain"` and waiting ones with `"none"`. Open a new service.
- **Closing.** Anything with a `close()` also works with `using`: a service and every object. In a project whose TypeScript `lib` lacks `Symbol.dispose` only `close()` is typed.
- **Workers.** Each worker opens the library for itself. When one ends without closing, Rust drops its objects and cancels its calls as its thread leaves. Work that never awaits runs to its end without holding the worker. Node may need a quarter of a second to end it. Rust statics are shared by all threads of the process, so keep state per caller in an object.
- **Node permissions.** Synchronous services can keep Rust objects without worker access. A table containing a promise or stream read needs worker access for the entire service, including joined modules. Without it the binding skips that build before loading. Finish calls and close owned services before dropping access. After FFI revocation an idle cached service can exit, but Node can deny explicit native cleanup.
- **WebAssembly.** This build polls futures on the JS thread. A signal cannot interrupt a running poll.

### Let Rust keep your object

A Rust client that uses your network or storage asks for it from any of its methods, long after the call that received it. Write what it needs as a trait. The caller implements it:

```rust
use native_boundary::calls::{self, Bytes, CallbackFailed};

#[calls::implemented_by_caller]
#[async_trait::async_trait] // the `async-trait` crate, for `async fn`. It goes below
pub trait Storage: Send + Sync {
    async fn load(&self, key: String) -> Result<Option<Bytes>, StorageError>;
    fn name(&self) -> Result<String, CallbackFailed>;
}

#[calls::export]
pub mod notebook {
    pub fn open(storage: Arc<dyn Storage>) -> Notes { .. }
}
```

```ts
class Files implements Storage {
  async load(key: string, signal: AbortSignal) {
    return { ok: true as const, value: await read(key, signal) };
  }
  name() {
    return "files";
  }
}
const book = notebook.open(new Files());
```

- **Every method returns a `Result`,** because your code can fail and Rust has to hear it. With `CallbackFailed` you return the value or throw. With an error of your own you return `{ ok: true, value }` or `{ ok: false, error }`. That type needs `From<CallbackFailed>`, which receives whatever you throw. A method with a body belongs to Rust, so nobody has to write it.
- **Rust asks at any time,** also while no call runs, until it drops the object. When it stops waiting for an answer, the `AbortSignal` in the last argument fires.
- **An ordinary `fn` answers at once.** From JavaScript, Rust can ask it only on the thread that passed the object, so during a call. Where [`call(..)` is refused](#objects-promises-and-callbacks) an object with such a method is refused too, before anything runs. Prefer `async fn`.
- **Hold what Rust gave you.** Neither object keeps the process running. If nobody holds `book`, it is garbage, Rust drops it and with it your `Files`, and a listener goes quiet.
- **Close a circle yourself.** If your object holds the Rust object that keeps it, the collector sees no end to either. Call `close()`.
- **Where it fits:** an argument of its own, as `Arc<dyn Storage>`, `Box<dyn Storage>` or an `Option` of them. Inside a record or a list JavaScript could not tell it from plain data, so pass it beside the record. It is no answer either, and a `stateless` module cannot take one.

The [example](rust/crates/native-boundary/examples/service/bridge_shapes.rs) is `Shelf`, and `tune` shows a listener.

## Call Rust from Kotlin or Java

The same module serves Java 8 and newer and Android 6 and newer. Enable the `java` feature and name a folder for each language you want. Without the feature a named folder fails the test. `cargo test` then writes the classes beside the TypeScript:

```sh
NATIVE_BOUNDARY_KOTLIN=app/generated NATIVE_BOUNDARY_PACKAGE=text cargo test   # or NATIVE_BOUNDARY_JAVA
```

Build the crate as a `cdylib` and add one line. The archive is not published yet, so [`pack:java`](#local-use) writes a Maven repository to name in your build:

```kotlin
implementation("anizoptera:native-boundary-kotlin:0.0.0")  // Kotlin, brings the coroutines
implementation("anizoptera:native-boundary:0.0.0")         // Java, brings nothing else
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

- **Any thread may call,** and one library serves all of them. Open it once and keep it.
- **Failures** throw `CallFailed` with the same `effect` as in JavaScript. An exception in a function you passed comes back as its cause. So does an `Error`, such as too little stack or memory. A listener of a `Later` that throws reaches the uncaught exception handler of its thread, which on Android normally ends the app, and the other listeners still run. If its executor refuses it, it runs on the thread that brings the answers.
- **Objects and streams** are `AutoCloseable`. The collector closes a forgotten one, but only when it runs.
- **A function you pass** works until the Rust function ends. Rust calls it from any of its threads.
- **An object Rust may keep** implements the interface that [the Rust trait](#let-rust-keep-your-object) became. Rust asks it on its own threads, so make it safe for several at once. An `async fn` is a `suspend fun` in Kotlin and an ordinary method in Java. When Rust stops waiting, the coroutine is cancelled or the thread interrupted. What it throws becomes an error in Rust.
- **Coroutines.** Cancelling the coroutine cancels the call and waits until Rust has let go.

There are three ways into the library, tried in this order. `library.through(Route.JNA)` picks one.

| Route | Where | Needs |
|---|---|---|
| `JNI` | Everywhere, and the fastest | Nothing |
| `FOREIGN` (`java.lang.foreign`) | Java 22 and newer | `--enable-native-access` to avoid a warning |
| `JNA` | Everywhere | The `net.java.dev.jna:jna` library, on Android as `@aar` |

The archive brings its own rules for R8 and ProGuard, and what GraalVM needs to build a native image. There `JNI` and `FOREIGN` work and JNA refuses.

**Crates that ask for the Java machine or the Android `Context`,** such as those that use `ndk-context`, get it from you. Define `JNI_OnLoad` in the crate that builds the library. This library defines none. Java runs yours when `JNI` loads the file, and the other two routes do not.

**What crosses differently.** `i8` and `i16` are `Byte` and `Short`. `u8`, `u16` and `i32` are `Int`, `u32` and the 64-bit types are `Long`, and `calls::BigInt` is a `BigInteger`. A lone 64-bit number above 2^53 is refused, while one inside a record or list is exact. A `u64` from 2^63 on needs `calls::BigInt`. A generic type becomes one class per filling, such as `AroundCorner`. A type that Rust reads and writes with different fields becomes `Query` and `QueryInput`. A name Java already uses gets a `_`. Give each set of services a package of its own.

### Start Java from Rust

A Rust program can run Java 9 or newer inside itself. Java passes in a function, and Rust calls it from any thread:

```rust
use native_boundary::calls::java::Machine;

let java = Machine::start(java_home, &["-Djava.class.path=app.jar"], &[phrase_book::JAVA])?;
java.main("app.Main", &[])?; // there: new PhraseBook(Library.inProgram()).translateWith(text -> ..)
```

[The example](rust/crates/native-boundary/examples/java_program.rs) shows both halves. A process can start Java only once. On Android Java always runs first, so load the library there and pass the function in.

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

The methods are typed from the declarations. **The declarations must match the library.** Nothing can check them, and a wrong one can corrupt memory. A bare name such as `libc.so.6` lets the system find the file, and so does a path below `/usr/lib` or `/System` on macOS, where no file exists. `libc.so.6` and `libutil.so.1` open on Alpine too, so a list of names to try is not needed. Name the library that has the symbol: only Node can open the running program itself. The result is an ordinary binding, so [`prefer` and the other openers](#open-a-service) work with it. Code that cannot wait, such as a constructor, opens it with `cachedBinding(shapes)()`.

- **Signatures.** `cLibrary` captures the arguments, return type and callback contract at construction. Create a new binding to change them. Editing a callback later must never shorten its lifetime or change what C receives on failure.
- **Structs.** `struct` captures field order, types and inline array lengths once. Offsets in `read` and `write` are relative to the supplied view. The whole struct, including padding, must fit inside it. Supply every array element. A conversion error can leave earlier fields written, so discard that result.
- **Numbers.** 64-bit integers and `usize` arrive as `bigint`. A value that does not fit is refused before C runs.
- **Buffers.** `bytes+usize` and `bytes+u32` turn one `Uint8Array` into the address and the length. `bytes` passes only the address, of any array view or `ArrayBuffer`: `pipe(new Int32Array(2))`. For a wider array declare the length yourself, because some C functions count elements and others bytes. C writes straight into it.
- **Text.** `cstring` adds the closing zero byte. A returned one is copied and never freed. For wide text pass its units and a closing zero as `bytes`, and read a returned `pointer` with `copyMemory`.
- **Variadic functions.** Write `"..."` where the C declaration has it, then what this call passes: `fcntl: { args: ["i32", "i32", "...", "bytes"], returns: "i32" }`. Without the marker C reads the wrong memory on Apple silicon and reports no error. After it only integers, pointers, text and buffers can follow. A float or a struct is refused, and on Windows for ARM so is a float before it.
- **Error codes.** Add `errno: true` and the method gives `{ value, errno }`, where 0 means that C reported none. On Windows it is what `GetLastError` gives, for the functions of the system. Only Bun can do this, through its built-in C compiler. It needs no headers or tools on the machine. Do not read either code with a second call. The runtime can change it in between: on Bun 6 of 400,000 readings of `errno` were wrong, and of `GetLastError` 2 of 200,000.
- **What a host refuses.** Floats after `...`, `errno` outside Bun, and structs by value on Node need a compiler that knows the target. Export one Rust function per C function and [call that](#call-rust-from-javascript). It works on every host, as [these three](rust/crates/native-boundary/examples/service/c_tools.rs) do.
- **Other names.** `closeFile: { symbol: "close", args: ["i32"], returns: "i32" }` calls `close` as `closeFile`. Use it for `close` and `then`, which the binding needs, and to declare one variadic function several times.
- **Structs.** `Point.write(value)` and `Point.read(bytes)` convert, with C's padding. Pass the bytes for a pointer, or name `Point` itself as the type to pass it by value. A `cstring` field takes text and a `bytes` field takes a buffer. The written struct keeps both alive, so `struct({ argv: ["cstring", 3] })` needs no `addressOf`. Reading a `bytes` field gives its address.
- **Variables.** `{ data: type }` reads the value on every call. `{ data: "address" }` gives its place.
- **Callbacks.** A function works during the call, and `null` passes none, which is how C libraries take a listener away. With `keep: true` each registration stays alive until the library closes. Where possible register once and pass subscription IDs separately. Wait for C to stop using the callbacks before closing. If a callback throws, C gets `failure` and finishes. The call that invoked it throws with the first cause and `effect: "uncertain"`, even when registered earlier. With `anyThread: true` C may call it from its own threads. It runs later, returns nothing and reports errors outside the call.
- **One callback, several uses.** `cCallback({ callback: ["u32"], returns: "void" }, run)` gives a function one `address` until you call its `close()`. Use it to add and remove a listener by the same address, to fill a struct of functions, or to give up one callback while the library stays open. Declare the argument as `pointer`. It may close itself while it runs. Make C forget the address first.
- **Later.** Leave buffers untouched until the promise settles. These calls cannot be cancelled. Deno can overlap them. Bun and Node run them one at a time on one worker per open library. If it exits before replying, the promise rejects with `effect: "uncertain"`. Check what changed before repeating the operation. The next `later` call starts a replacement worker.
- **Memory.** `copyMemory` and `viewMemory` read what an address points to, `addressOf` gives the address of a buffer and `cFunctionAt` calls a function pointer. You have to know that the memory is still valid.

| | Bun | Node.js | Deno |
|---|---|---|---|
| Struct by value | through its built-in C compiler | refused | yes |
| `errno: true` | the same | refused | refused |
| `cFunctionAt` | yes | yes, from a version with `DynamicLibrary.toFunction` (tested on 26.15.1) | yes |
| `anyThread` | yes | refused | yes |
| Permission | none | `--allow-ffi` under the permission model | `--allow-ffi=<file>`, or `--allow-ffi` for callbacks, variables, returned text and memory |

**C permissions and errors.** On Node, give worker access to a binding that declares any `later` calls. Keep direct calls in a separate binding if they must work without that grant. Dropping worker access before the first submission rejects its promise with `effect: "none"`. An existing worker can finish. A closed binding or an invalid argument can throw synchronously even for `later`. Put the call and the `await` inside the same `try`.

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

Copy the declarations from the header Blood writes. Nothing can check them, and a wrong one can corrupt memory. They follow the same rules as [a C library](#call-a-c-library), and a slice `[u8]` is `bytes+usize`. After a crash, whatever the function already changed stays changed, and the next call works.

- **Both builds capture the declaration when you create the binding.** Set `symbol` to call an export under a different method name. Give every alias of that export the same signature. Keep the runtime's thread, allocator and crash functions out of the declarations. Create a new binding to change a signature.
- **Wasm memory.** Overlapping byte views of the same buffer see one another's writes. Changes are copied back even after a trap. A returned `cstring` must be valid UTF-8 ending in a zero byte. Invalid text loses the answer after the call ran.
- **Wasm traps.** Open a fresh instance after a trap in the allocator, the function or cleanup. An allocation failure before function entry has `effect: "none"`. A release failure after the call has `effect: "uncertain"`. Do not repeat that call blindly.
- **Callbacks.** A `CFn` parameter takes a callback as [C does](#call-a-c-library), in a native library only. The function may call the library again. Each call reports its own crash, and if your function threw before that, the crash carries it as its `cause`. Passing `null` for a plain `CFn` is a crash.
- **No `later`.** The note stays on the thread that ran the call. For long work open the library in a `Worker`.
- **Keep the default runtime names.** A library built with `--rt-prefix` does not open.
- **Some crashes still end the process,** for example a second crash while Blood cleans up after the first.
- **[Compiler check](docs/compatibility.md#blood).** Blood 0.0.26 native and Wasm on macOS arm64, on Bun, Node.js and Deno. The installed check keeps the capped 0.0.23 module to test memory reuse.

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
| A type called `yield` or `null` prints broken TypeScript, and an imported `Promise` hides the global one. | The export refuses the first and gives the second an alias. |
| A type of your own called `Option` or `String` beside the derive does not compile. | The derive writes every name in full. |
| `Duration`, `SystemTime`, `VecDeque`, `RangeFrom` and the like need a type of your own. | They have one, as Serde writes them. |
| One Serde attribute it does not know, such as `deserialize_with`, cancels every attribute in the same `#[serde(..)]` list. | The others still count. |
| BSON's `ObjectId` is a `string`, `PhantomData<T>` a `T`, and a `sync::Weak<T>` is never null. | They are what Serde writes: `{ $oid: string }`, `null` and `T \| null`. |
| `rename(serialize = "a", deserialize = "b")` is ignored. | The name Rust writes is used, or [either one by direction](#declare-each-direction). |

The first line of each file differs too, so update any check that looks for the old banner. Files of deleted types stay on disk until you remove them. Check the dependency versions behind each feature. For example, `jiff-impl` targets Jiff 1 (`ZonedDateTime`) and `bson-uuid-impl` targets BSON 3. Cargo treats a type from a different major release as a different type.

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

## Open a service

Opening can block while the host loads the library. On macOS the first load of a new file takes 30 to 190 ms, because the system examines it. `openService` lets another thread wait for that, so your thread stays free. It needs worker access on Node and an `--allow-ffi` that covers `/usr/lib/libSystem.B.dylib` on Deno. `cachedBinding` cannot wait, so open a new file with `openService` first where a frame matters. Every process also loads the system frameworks your library links. CoreFoundation alone takes Bun and Deno 5 to 12 ms, and `chrono` links it for its `clock` feature. Look with `otool -L`.

`nativeCalls`, `wasmCalls`, `offerBuilds`, `cLibrary` and the others only describe a build. Two functions open it:

- **`cachedBinding(binding)`** returns a reader that opens at the first call and keeps the library for good. Call the reader each time to recheck access. A restored grant can restart a search refused before loading. Once an initializer fails, the reader keeps that failure even if another build becomes available. A second argument hears which builds were passed over.
- **`await openService(binding, signal)`** opens a service of your own. Close it on every path, or use `using`. Readers who need the same instance share the promise and agree on who closes it.

`prefer(first, second)` tries the builds in order. The first sets the interface, and the others must accept every argument it accepts.

**A build is passed over only before it loads.** A missing file, a denied permission or an explicitly unimplemented permission check blocks that route. Other check errors stop selection. Loading runs code, so whatever fails afterwards ends the search. Inspect the result to see which builds were tried.

```ts
const opened = await openService(prefer(first, second), controller.signal);
if (!opened.ok) {
  opened.error.kind; // "refused", "failed" or "cancelled"
  opened.error.effect; // "none": nothing ran, so you may try again. "uncertain": something may have
  opened.error.causes; // may contain private paths, so the message has none
}
opened.steps; // [{ route: "FFI", status: "blocked", reason: "file unavailable" }, ..]
```

Withdraw with `controller.abort(reason)`. While files are looked up or a module compiles, that takes effect at once. Once the library runs, it is closed first, and `effect` is `"uncertain"`. Opening and synchronous methods run on the calling thread, so put blocking work on a worker.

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

The module must define what the callback's failure reply means. A throw, promise or invalid reply sends that value to Wasm and fails the enclosing JS call. Startup can [write memory before trapping](docs/measurements.md#what-the-hosts-do). Never replay that open.

Signatures are checked before anything runs. A `WebAssembly.Module` tells only names and whether each is a function or a memory. The host checks the size and sharing of an imported memory itself, and a misfit ends the search. Blood and generated services need a memory exported as `memory`.

Use signed i32 numbers, signed i64 bigints, f32 or f64 numbers and single or void results. Imported memory is caller-owned. Refresh views after growth. Compilation can be shared across fresh instances. Startup and calls run synchronously, so isolate unbounded work on a worker.

For offsets or handles, pass a fourth argument to `wasmBinding`, a projection from checked exports to domain methods. Create the handle table **inside** that projection, once per instance. Give the caller opaque objects and resolve them only through that table. Retire a handle before release. A new view after growth cannot prove that the allocation is still live. Startup has already run, so projection failure stops selection.

A method you supply can run several exports. If one refuses its arguments after another ran, the method throws with `effect: "uncertain"`. The refusal stays in `cause` and applies only to that export.

## Local use

Run `bun run pack:local` with an absolute output directory. Install the archive or unpack it unchanged as a file dependency. This keeps build tools and Git hooks out of the consumer. Rebuild any bundle that embeds the loader. Updating the dependency leaves the old code in that bundle. For Kotlin and Java, `bun run pack:java <folder>` writes a Maven repository: `maven { url = uri("<folder>") }` in Gradle. It needs a Java below 22, one from 22 on, and `kotlinc`.

`bun run check` covers the source and the Rust tests. `bun run check:installed` compiles and runs outside clients against the packed archive on Bun, Node.js, Deno, the installed browsers and `workerd`. It needs the pinned toolchains and a C compiler, and prints what it could not run. `bun run check:linux` does the same on Linux for ARM and x64, and needs Docker. `bun run check:java` runs Java and Kotlin clients on every Java it finds, and `bun run check:android` runs them on every running emulator, also shrunk with R8.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.

The type generation is ported from [ts-rs](https://github.com/Aleph-Alpha/ts-rs) under the [MIT license](rust/crates/native-boundary/LICENSE-MIT).
