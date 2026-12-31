# Call Rust from JavaScript

The [README](../README.md#call-rust-from-javascript) shows how to declare a service and call it. This page answers what comes after that, one question per section.

## Generated files

- **The library.** `<crate>-library.ts` exports `connect`, which gives you every function by module, `library` for everything on this page that opens a service, and the type `Library`. Each test of an exported module writes it, so tests can run at the same time or one alone. The file of a module that went away is deleted. Its types in `into/` and `from/` stay, and nothing uses them.
- **The modules.** Each has a file too, such as `textSearch.ts`, for a program that wants that one alone. Types it takes lie in `into/` and types it returns in `from/`. A type whose `#[ts(export_to = "../..")]` leaves that folder goes there too, because both directions cannot share one file.
- **Type-checking.** Every host, bundler and `tsc` takes the files as they are. TypeScript before 5.2 wants `TS_RS_IMPORT_EXTENSION=js` for `cargo test`.

## Open a service

`connect({ .. })` opens at the first call and keeps the library for good. If no build can run, that call throws and says why for each. A second argument hears which builds were passed over, for example to log a fallback. A module that this build leaves out behind a feature throws at its own calls, and the others work. The rest of this section is for a program that must not block while it opens, or that closes what it opened.

Opening can block while the host loads the library. On macOS the first load of a new file takes 30 to 190 ms, because the system examines it. `openService(offerBuilds(library, { native }))` lets another thread wait for that, so your thread stays free. It needs worker access on Node and an `--allow-ffi` that covers `/usr/lib/libSystem.B.dylib` on Deno. `cachedBinding` cannot wait, and neither can `connect`, so open a new file with `openService` first where a frame matters. Every process also loads the system frameworks your library links. CoreFoundation alone takes Bun and Deno 5 to 12 ms, and `chrono` links it for its `clock` feature. Look with `otool -L`.

`nativeCalls`, `wasmCalls`, `offerBuilds`, `cLibrary` and the others only describe a build. Two functions open it:

- **`cachedBinding(binding)`** does what `connect` does and hands you the result instead of throwing. Call the reader each time to recheck access. A restored grant can restart a search refused before loading. Once an initializer fails, the reader keeps that failure even if another build becomes available. A second argument hears which builds were passed over.
- **`await openService(binding, signal)`** opens a service of your own. Close it on every path, or use `using`. Readers who need the same instance share the promise and agree on who closes it.

`prefer(first, second)` tries the builds in order. The first sets the interface, and the others must accept every argument it accepts.

**A build is passed over only before it loads.** A missing file, a denied permission or an explicitly unimplemented permission check blocks that route. Other check errors stop selection. Loading runs code, so whatever fails afterwards ends the search. Inspect the result to see which builds were tried.

```ts
const opened = await openService(prefer(first, second), controller.signal);
if (!opened.ok) {
  opened.error.kind; // "refused", "failed" or "cancelled"
  opened.error.effect; // "none": nothing ran, so you may try again. "uncertain": something may have
  opened.error.causes; // the file and what the system said. They can be private, so the message leaves them out
}
opened.steps; // [{ route: "FFI", status: "blocked", reason: "file unavailable" }, ..]
```

Withdraw with `controller.abort(reason)`. While files are looked up or a module compiles, that takes effect at once. Once the library runs, it is closed first, and `effect` is `"uncertain"`. Opening and synchronous methods run on the calling thread, so put blocking work on a worker.

- **Reopening a service.** Reuse the same binding for independent services from one build. Generated FFI services with a port keep the checked library loaded across opens. Each opening checks access and owns its objects, callbacks and shutdown. Keep the file in place for reply workers. Windows does not let anybody delete or replace it before the process ends, so give an update a new name. Use a distinct path and binding for a different build.
- **Upgrading generated services.** Upgrade the Rust crate and JS runtime together, rebuild the library and run `cargo test` to regenerate the tables. The runtime compares its protocol, the signatures and nested type fingerprints before handing out a service, so a forgotten half of the upgrade is refused by name. Loading can still run initializers. Comments do not affect the check, but renaming the module or its Cargo package does. Handwritten `impl TS`, `Serialize` or `Deserialize` can change the wire format without changing the fingerprint.
- **Closing the service.** New calls are refused at once. Accepted ones still answer. Then every object is dropped. The library itself stays loaded, because its threads outlive their work.
- **Closing with `using`.** Anything with a `close()` also works with `using`: a service and every object. In a project whose TypeScript `lib` lacks `Symbol.dispose` only `close()` is typed.
- **Exit.** Pending calls keep the process running. An idle service does not.

## Ship several builds

- **Order of the builds.** `connect` and `offerBuilds` try FFI, then the same file as an addon, then WebAssembly. Node.js loads the addon first, because it calls its FFI experimental and prints a warning once a program uses it. The addon can do everything FFI can. On Deno a grant for one file covers [callbacks that run at once](#objects-promises-and-callbacks) in an addon and not in FFI, so a service with such calls takes the addon there. FFI is [a little faster there](measurements.md#which-build-to-try-first) for calls with text. Use [`prefer`](#open-a-service) to specify an order yourself, for example `connect(prefer(nativeCalls(file, library), addonCalls(file, library)))`.
- **Bundle size.** `offerBuilds` brings the code for all three, about 4 KB compressed more than `nativeCalls` alone. If your release ships one build, use its own function there. Put the development choice inside `if (process.env.RELEASE !== "1") { .. }`: Bun removes such a block with its imports, but keeps the imports of code that follows an early `return`.
- **A library that is an addon already.** The feature `node-addon`, on by default, makes the library register itself with Node.js. If another crate such as `napi` does that, turn default features off, or two crates want the same symbol. One function of that addon then has to forward its five arguments, `(service: f64, call: u32, request: &[u8], length: u32, reply: &mut [u8]) -> f64`, to the generated `files::serve_call`. With several modules it tries each and returns the first answer that is not `NaN`. Name it as `addon: { file, serve: "callFiles" }`. If your code has already loaded the addon, add `exportsInUse: () => itsExports`, so that it is not loaded twice. Everything works the same except `call(..)`, which is refused with `effect: "none"`, so a service with such callbacks takes WebAssembly before this addon.
- **A bundle.** Bun, esbuild and others leave `new URL("./libtextlib.dylib", import.meta.url)` as it is, so put the library beside the bundle.
- **One file with everything in it.** With Bun, import the library as a file and pass what you get. `bun build --compile main.ts` then puts it into the program:

  ```ts
  import library from "./libtextlib.dylib" with { type: "file" };
  const { textSearch } = connect({ native: library });
  ```

  With Deno keep `new URL(..)` and name the file: `deno compile --allow-ffi --allow-read --include libtextlib.dylib main.ts`.
- **One package for several platforms.** Give `native` a file for each: `darwin-arm64`, `linux-x64-gnu`, `linux-x64-musl`, `win32-x64` and so on. `musl` is Alpine. The others need not exist. With `--permission` on Linux, allow Node to read `/proc/self/maps`, which names the C library.
- **Building for Alpine and Windows.** Rust builds no `cdylib` for musl by default: set `RUSTFLAGS="-C target-feature=-crt-static"`. The file then needs `libgcc_s.so.1`, which the Alpine images of Node, Bun and Temurin have and a bare Alpine gets with `apk add libgcc`. On Windows a library built with the tools of Microsoft needs `vcruntime140.dll`, which a new Windows does not have, and then loading ends the search. Build with `-C target-feature=+crt-static` and it needs nothing.

On a server choosing Wasm directly, read the file asynchronously before calling `wasmCalls`, as in the [route comparison](../scripts/compare-routes.mts). Pass the bytes to retain signature checks. A synchronous fallback reader avoids opening an unused file but can block when selected.

### In a browser or a Cloudflare Worker

The same generated table and the same Rust code, built with `cargo build --release --target wasm32-wasip1`. Add that target once with `rustup target add wasm32-wasip1`. Only the way to get the module differs:

```ts
import { openService, wasmCalls } from "native-boundary/binding";
import { textSearch } from "./generated/textSearch";

// Browser: compiles while it downloads.
const module = await WebAssembly.compileStreaming(fetch("/search.wasm"));
// Cloudflare Worker: import module from "./search.wasm";
const opened = await openService(wasmCalls(module, textSearch));
```

The [browser and Worker client](../scripts/browser-client.mts) exercises [selected values, objects, promises, streams and callbacks](../scripts/bridge-shapes-client.mts) and the experimental Blood module. Check the installed run for skipped engines. The [server client](../scripts/service-client.mts) separately tests cancellation under load and recovery after a trap.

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

## What crosses

- **What crosses how.** A lone string and a returned `String` cross as UTF-8. If a function takes only numbers and truth values, they cross in registers or as memory. `-0` reaches an `f64` as itself, and anything but a finite number or a boolean, such as `new Number(5)`, throws before the function runs. A number or truth value as the whole answer crosses the same way. Structured answers can use [columns](#what-crosses) in place of JSON. Nested lists arrive as ordinary arrays in either format.
- **Lists of numbers.** `&[f64]`, `Vec<f64>` and the lists of `f32` and of integers up to 32 bits cross as memory. JavaScript passes the matching typed array or a plain list, and gets a typed array back. `NaN`, `-0` and infinities survive. A number that does not fit, such as 1.5 for an `i32`, throws before the function runs. Bytes must be a `Uint8Array`. This holds for a whole argument or answer. Use ordinary arrays for lists inside a struct or an `Option` and for lists of 64-bit integers. For bytes at any depth use [`calls::Bytes`](#what-crosses).
- **Large numeric inputs.** Prefer the generated method's typed array when you already own one. Plain lists are checked and copied in one pass before the caller can change them, even when the answer comes later. A million plain numbers usually hold the thread for 1 to 3 ms and a typed array for under 0.5, growing with the length. Getters run synchronously and can delay submission.
- **What crosses inside JSON.** Every value arrives as itself or the call throws before the function runs. Text, finite numbers, truth values, lists, plain objects and whatever has a `toJSON` cross. A `Map`, a promise nobody awaited, an error, a nested function or any other object that JSON would print as `{}` is refused. `NaN` and infinities in an answer arrive as they are, at any depth. As an argument they need a list of numbers of their own. A missing argument or field is `None`, and `-0` becomes `0`. A fraction keeps every digit. For that the `calls` feature turns on `float_roundtrip` in `serde_json`, which holds for your whole build and makes reading long fractions a little slower.
- **Nothing inside nothing.** `None` is `null`, so `Some(None)` would arrive as `None`. The compiler refuses `Option<Option<T>>` and `Option<()>` in a signature: use an enum with a variant for each case, or a `bool`. In a field of a record it compiles, and there `#[serde(default, skip_serializing_if = "Option::is_none")]` leaves the outer `None` out, so that a missing field and `null` differ.
- **Types called like one of ours.** The attribute sees how a type is spelled, not what it is. In a signature `Option`, `Result`, `Vec`, `String`, `Box`, `Arc`, `Rc`, `Callback`, `Stream` and `Cancellation` therefore mean those of Rust and of this library. Bring a type of your own with such a name in under another one, `use orders::Cancellation as OrderCancellation`. JavaScript still sees its real name.
- **Many arguments.** At most 16 can cross beside each other, not counting lists of numbers. Take a record for more. A condition such as `#[cfg(unix)]` belongs on the whole function, never on one argument.
- **Values that contain their own kind,** such as a tree or an expression. An argument can go 128 levels deep. An answer can go as deep as the stack of the thread that writes it: 1,000 levels arrived on every host tried here, a direct call usually reaches far more, and an `async fn` runs on a thread with less. A deeper one throws with `effect: "uncertain"`, because the function ran. In WebAssembly the module stops instead. Rust itself ends the program when it drops such a value one level inside the other, so return a flat list where the depth has no limit.
- **Reading input.** Each JSON field is read once, so a getter cannot pass the check with one value and send another. A hole in a list becomes `null`.
- **Shared memory.** A view of a `SharedArrayBuffer` is copied before the function runs, so what another worker writes meanwhile does not reach Rust. A direct call needs no such copy of ordinary memory.
- **Resizing buffers.** A valid empty view is accepted. A detached view or one that no longer fits its buffer fails before entry. Resize the buffer to fit or pass a live view.
- **Large answers.** Rust keeps an answer that does not fit and JavaScript collects it. The function never runs twice.
- **Large answers as columns.** A list from 8 records, or 64 bare values, crosses as one column per field instead of JSON, nested records and lists included. Any other answer does so once the function's last answer was larger than 2 KB. JavaScript receives the same plain values either way. Maps, `f32`, enums with data in them and values more than 64 levels deep have no column and send the whole answer as JSON, so `Serialize` can run twice. Text kept from one record keeps the text of its whole column in memory. Where code made from text is forbidden, building the objects takes longer.
- **Objects, bytes and big integers anywhere.** `calls::Held<Reader>` is an object at any depth of an argument or an answer: `Vec<Held<Reader>>`, or a field of a struct. Make one with `Held::new(reader)`. It is a counted reference, so Rust can keep a clone. `calls::Bytes` does the same for a `Uint8Array`, for example for file paths that need not be UTF-8. `calls::BigInt<u64>` is a `bigint` in JavaScript, for integers above 2^53 such as hashes, database keys and nanoseconds. It takes any 64-bit or 128-bit integer, and an argument that does not fit is refused before the function runs. A plain `u64` stays a `number`, so an ordinary count needs no conversion. A map cannot have `BigInt` keys: use a `String`. All three also work in streams, errors and callbacks. If the answer never arrives, because the call was cancelled or failed, its objects are dropped. An empty `impl Ticket {}` in the module gives an object JavaScript can only pass back and close.
- **Another JSON library.** `#[calls::export(json = sonic_rs)]` reads and writes all JSON of that service with `sonic_rs::from_str` and `sonic_rs::to_vec` instead of `serde_json`: arguments, answers, errors, streams and callbacks. `#[calls::implemented_by_caller(json = sonic_rs)]` does it for a trait of the caller. Any path with functions of these two names will do, so a small module of your own can adapt a library or take `from_str` from one and `to_vec` from another. JavaScript notices nothing, and everything on this page holds for each library that reads fractions exactly, because the values are checked before it sees them. Its own type for unread JSON works, and that of `serde_json` is refused. An answer that crosses as columns, numbers or memory never meets the library, nor does a call from Kotlin or Java. It pays for many fractions and records and costs time for long texts, so [compare](measurements.md#how-answers-cross) with your own data. For `wasm32-unknown-unknown` the library must build without `wasm-bindgen`. `sonic_rs` does not, so use `wasm32-wasip1` with it.
- **JSON you already have.** Return a type that wraps `Box<serde_json::value::RawValue>`. JavaScript gets the text without Rust parsing it, and Kotlin and Java get the values in it. Name its TypeScript type with `#[ts(as = "Settings")]` on the field.

## Errors, panics and traps

- **Errors.** `Result` becomes `{ ok }`. A call failure with `effect: "none"` means the function never ran. With `"uncertain"` it may have run. Never replay it blindly. An error thrown by a direct [callback](#objects-promises-and-callbacks) gets `"uncertain"` too. Look in `cause` for a frozen error, a thrown value that is no error or an inner refusal. Where the stack is nearly spent, a call throws the `RangeError` of the engine, and the service goes on. A `close()` that throws it changed nothing, so call it again further up. A Wasm module that runs out of stack inside a call has to stop, as after any trap. A panic or an unsafe integer can lose the answer after execution. For integers above 2^53 use [`calls::BigInt`](#what-crosses).
- **After a panic.** A caught native unwind can leave the service callable. Its error can include the panic message unless the service [withholds it](#arrange-modules). A panic while Rust drops an object, an argument or an unread answer reaches only Rust's panic hook. `close()` does not throw for it, and everything else is still released. An abort ends the process. A Wasm trap interrupts outstanding submissions with `effect: "uncertain"` even while a callback is pending. Queued and new calls fail with `effect: "none"`. Close the trapped service and open a new instance from the same binding. Keeping the binding retains compiled code without keeping the closed instance alive.
- **Nested traps.** If an immediate callback traps the same Wasm instance, the enclosing call fails with the original trap even if the callback catches it. Later callbacks on that instance stop. Do not retry the enclosing call blindly.

## Objects, promises and callbacks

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

Closing the service immediately refuses new calls through its objects, including detached methods. Calls already admitted still finish. A joined service needs the name `close` for itself.

- **Objects.** A `pub struct` in the module stays in Rust and JavaScript holds an object with its `pub` methods. Methods take `&self`, because several calls can use one object at once. They are no own properties in JavaScript, so compare two objects with `===`. A deep comparison can call different ones equal. Keep what changes in a `Mutex`. `close()` drops the object once running calls finish. One nobody closed is dropped after garbage collection. An object you passed to an `async fn` or returned from a callback stays with Rust as long as it needs it, so you may close yours at once. Rust requires `Send` and `Sync`. A type without them, such as one that holds an `Rc`, fits if you wrap it in [`send_wrapper::SendWrapper`](https://docs.rs/send_wrapper) and give the object no `async fn`: every call and the drop then stay on the thread that opened the service.
- **Promises.** An `async fn` returns a promise and takes an optional `AbortSignal` last. Native calls use Rust worker threads by default. To use a native executor such as Tokio, name its spawn function with `#[calls::export(spawn = crate::on_runtime)]`. Calls may finish out of order. When order matters, await each one or queue the work in an ordinary function.
- **Cancelling.** Call `controller.abort(reason)`. Dispatching an event alone does not cancel. The promise rejects at once with an `AbortError`. Its `effect` is `"none"` if the function is known never to have started and `"uncertain"` otherwise. An abort during conversion releases the reserved place without entering Rust. Rust drops a running function at its next `.await`. One that never awaits runs to its end.
- **Cleaning up first.** An `async fn` with a `calls::Cancellation` argument is told to stop and never dropped. JavaScript does not see the argument. The function awaits `cancellation.requested()`, cleans up and returns. Code that computes and cannot await looks at `is_requested()`, or at the shared `flag()` if it wants an `Arc<AtomicBool>`. The promise waits for that answer, so an object that was just opened still reaches you. If the function never started, the promise rejects as above.
- **Callbacks.** In an `async fn`, `request(..).await` runs the JavaScript function and waits for its answer or promise. That also slows Rust down to the speed of JavaScript. In an ordinary function, `call(..)` runs it at once and cannot take a promise. The error it throws reaches the caller. Another call refused inside it arrives as the `cause`, because its `effect: "none"` would be false for the call around it. A callback lives as long as the call that received it. Lending a function to an ordinary one first makes sure of 96 KB of stack. Without that Node ends the process where it cannot enter the function, and Bun could not send its answer back. So let no Rust function that itself needs more than that use `call(..)`. Rust can keep [an object of yours](#let-rust-keep-your-object) for longer.
- **Events and input.** A pending call is a subscription: an `async fn` that awaits `on_event.request(..)` in a loop can use each answer, and aborting the call withdraws the function. To read a `ReadableStream` of the caller, take a `Callback<(), Option<Bytes>>` and await one chunk at a time. The source then never runs ahead of Rust. The [example](../rust/crates/native-boundary/examples/service/bridge_shapes.rs) has both, as `watch` and `take_bytes`.
- **Streams.** Return `calls::Stream<T>` from `Stream::new(any_futures_stream)` or `Stream::from_iterator(iterator)`. Read it with `for await (const item of service.items())`. A read takes up to 64 items that are ready. While the reader takes them all, each further read may take twice as many, up to 1,024. It ends after about 1 ms of polling, and large items make reads shorter again. Leaving the loop early therefore wastes at most 64 items or about as many as you read, whichever is more. `Stream<Vec<u8>>` and other streams of number arrays deliver one item at a time. Pulling limits reads from the stream, not what an independent producer buffers. Give such a producer a bounded channel: it then waits for its reader and ends once the reader leaves or the service closes, as [`make_numbers`](../rust/crates/native-boundary/examples/service.rs) does. Every `next()` requested before the service closes is answered in order, even when another read is pending. Later reads can drain items that already arrived. Call `return()` to cancel outstanding reads. Leaving the loop requests cancellation and closes handles in unread items. Close the handles in items you received yourself. A caught stream panic or conversion failure preserves the preceding items before the loop throws. A Wasm trap ends the instance and loses the items of that read.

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

The [example](../rust/crates/native-boundary/examples/service/bridge_shapes.rs) is `Shelf`, and `tune` shows a listener.

## Arrange modules

- **Several modules.** The [library file](#generated-files) joins them all. To open only some together, use `joinCalls({ files, search })`. A function takes an object of another module as `Held<Reader>`. Two modules cannot both export an object of the same name, which the export refuses. Two in different places cannot have one name, which the compiler refuses. In Kotlin and Java that holds for every type of the program, because all of them share a package, and the export refuses the second. Each keeps its own limit, and one stale module refuses the whole library. Do not link two versions of one package that exports a service: where its functions are the same in both, the linker can keep one version without saying so. `cargo tree -d` lists such pairs. An object from a service opened separately is refused.
- **Functions behind a feature.** `#[cfg(..)]` works on a function, a method, an `impl` and a method of a [trait you keep](#let-rust-keep-your-object). Generate with every feature. A build that leaves a whole module out still serves the others. One in which a module has fewer functions is refused as a stale one.
- **Modules that a macro writes.** `macro_rules!` can write the whole module, with `#[calls::export]` on it. The attribute sees only what stands in the module: a function that comes from a macro called inside it, or from another file, does not cross. Bring one in with a `pub fn` that calls it.
- **Revealing less.** JavaScript names every function, and both sides name every field that crosses. `#[calls::export(withhold)]` keeps the rest back: the C symbol no longer names the module, and JavaScript learns that a call was refused or failed, but not Rust's message. Debugging gets harder. Calls cost the same. Rust still prints a panic to stderr, and the compiler still puts source paths into the library unless your build removes them.

## Keep the event loop free

- **Blocking.** An ordinary function runs on the calling thread. Use an `async fn` for long native work. In this Wasm build an async function still runs on the JS thread between yields. Move blocking work to a worker.
- **Frame-sensitive callers.** [Open, call and close in a worker](../scripts/worker-client.mts). Start it before the interaction and reuse it across jobs. [Worker startup and large replies](measurements.md#turns-of-about-2-ms) can themselves miss a frame. Wait for a ready message before relying on startup and a completion receipt before ending a process that owns writes. Keep handles and immediate callbacks in that worker. An addon that forwards calls supports async callbacks only. Send typed arrays when available. Transfer a buffer only if you own all its views and can give them up. Return just the fields the caller needs.
- **Many answers at once.** All services on a thread share about 2 ms of delivery, then the host takes a turn and delivery goes on in the same order. A burst can take longer in total than in one block. One answer is never split, though a large column reply is decoded across turns. Converting arguments, your callback, a JSON parse and one Rust poll on Wasm each run to their end. Page or stream what is large.
- **WebAssembly.** This build polls futures on the JS thread. A signal cannot interrupt a running poll.
- **Progress on WebAssembly.** Futures take turns with JavaScript between their polls, so another call can finish or cancel. A large `Vec<T>` answer is packed across turns as well if `T: Send`. The function's own computation is not split.

## Limit what runs at once

- **Concurrency.** `#[calls::export(limit = 64)]` lets at most 64 async functions of each open module run at once. Without a limit, JavaScript submits immediately. Further calls wait in order with copied arguments. A call waiting for another in the same module keeps its place, so leave enough places for those dependencies.
- **Input memory.** The async calls of one module that have not ended may hold 256 MB of encoded arguments together. The next one is refused with `effect: "none"`, so await some and call again. Set another bound with `nativeCalls(file, { ...table, inputLimit: bytes })`, or on each table before joining. A call alone may bring any amount. A cancelled call keeps its bytes and its place until Rust lets go of the work.
- **What the bound leaves out.** Results, callback payloads and whatever Rust stores itself. Stream reads pass both limits, so await each before asking for the next.

## Hosts, workers and permissions

- **Who waits for answers.** Rust wakes Bun FFI and, on every host, the library as its own addon, which Node takes first. Deno waits without a thread of its own. Node FFI, the addon of another crate and Bun FFI inside a worker start one reply worker per service at the first promise or stream read. On Node and for such addons it opens the file again, so keep that file in place, also when you pass `exportsInUse`. If another library took its place, the call is refused. Deno needs the worker only for an addon whose exports you wrapped or whose symbols are hidden, and blocks 10 to 14 ms to start it.
- **When the reply worker fails.** Without permission to start it, the call rejects with `effect: "none"` and synchronous methods go on working. If it dies later, the service stops: sent calls reject with `"uncertain"` and waiting ones with `"none"`. Open a new service.
- **Worker startup failure.** If the default native pool cannot start any worker, each waiting call rejects with `effect: "none"`. No function ran. A later call can try again. A failed extra worker leaves the queue with the existing workers.
- **Workers.** Each worker opens the library for itself. When one ends without closing, Rust drops its objects and cancels its calls as its thread leaves. Work that never awaits runs to its end without holding the worker. Where a reply worker waits for Rust, Node may need a quarter of a second to end the worker, write a report or take a profile. Rust statics are shared by all threads of the process, so keep state per caller in an object.
- **Node permissions.** Synchronous services can keep Rust objects without worker access. A table containing a promise or stream read needs worker access for the entire service, including joined modules, unless the library is its own addon. Without it the binding skips that build before loading. Finish calls and close owned services before dropping access. After FFI revocation an idle cached service can exit, but Node can deny explicit native cleanup.
- **Deno.** `--allow-ffi=<file>` is enough. If you order the builds yourself, know that FFI then refuses `call(..)` with `effect: "none"`, because Deno lets a library call a function through FFI only with `--allow-ffi` for every file. [As an addon](#ship-several-builds) it may. Revoking the file grant also stops new calls through objects and stream readers you already hold. Close them to release their resources.
