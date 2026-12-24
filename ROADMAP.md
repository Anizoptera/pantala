# Roadmap

## Maintainer requirements

The [maintainer's HLD](HLD.md) sets the floor. Own reusable Rust ↔ JS behavior in one library. Fully replace `ts-rs`. Cover FFI in both directions, prioritizing Bun, then Node.js, then Deno. Support JS calls into WebAssembly and WebAssembly calls back into JS.

Give callers one typed operation per job. Install only what it needs. Automatically choose the richest permitted answer within the caller's limits. Preserve wire behavior, state and control over effects. Keep long work responsive, progressive and cancellable. Never replay uncertainty or lose cleanup. Minimize disclosure and total work through release. [Truth and limiting harm come first](HLD.md#who-decides).

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name, a deployment, new public loader callbacks, a universal Wasm port and a browser commitment still need a ruling. Only the maintainer can change caller guarantees, costs, risks or permissions.

**Work order.** Start with [what the HLD promises and the library lacks](#promised-and-missing), in the order given there. Two adoption tasks wait for an outside event:

| Waits for | Unblocks |
|---|---|
| The first release of this library. The maintainer wants nothing of it public earlier | [UUID bridge](#uuid-bridge) |
| Unfinished edits by others in the terminal UI checkout are committed | [Terminal UI](#terminal-ui) |

**Derived design.** The delivery order, interfaces and checks below are proposals. [Injecting a failure after real release](docs/measurements.md#recovery-across-callers) exposed retries in a cached loader and an independent fresh open. Even fixing an inner loader leaves outer callers free to repeat the mistake.

## Promised and missing

Generated services send every struct, list and number array as JSON. The [HLD](HLD.md#what-callers-get) asks for 10× to 100× gains by removing conversions, and the [benchmarks](docs/benchmarks.md) already show the faster routes. Keep the caller's types and calls unchanged in each task. Measure the installed call before and after on every host, with wrong-answer controls.

- [ ] **Send number arrays as typed arrays.** For 10,000 floats JSON took 74 times as long going in and 33 times as long coming out. Edits: `calls.rs`, the derive, `calls.ts`.
- [ ] **Send lists of flat records as columns.** For 1,000 records JSON took 19 to 27 times as long. Cut text by UTF-16 offsets, never by bytes. Edits: the same files.
- [ ] **Choose the encoding per call.** Small values can stay JSON. When Rust holds a tree, the measured tape beat JSON on all 11 documents by 1.09 to 4.50 times. When Rust holds only JSON text, pass the text on. Today the choice of route follows permission and the caller's order alone, never the input.
- [ ] **Limit work in flight.** An `async fn` accepts calls without any bound on count or memory. Let the producer state a limit and make further calls wait. Edits: `calls/pool.rs`, `calls.ts`.
- [ ] **Stream results.** Return a Rust stream as an async iterator that slows Rust to the speed of its reader. A callback or a `next` method written by hand does this today.
- [ ] **Offer less exposure.** The consumer cannot yet choose to [reveal less](docs/boundary.md#release-exposure) at a cost. Report first what the shipped JS and binary reveal together.
- [ ] **Compare with the established bridges.** Only `ts-rs` and `ffi-rs` were checked for what they can do. List what napi-rs, wasm-bindgen, UniFFI, Specta, Koffi and Neon let callers do, and adopt or reject each gap with a reason.

## Protect recovery through the first call

Keep the cached metadata and catalog clients on the [installed factories](#typescript-factories). Use the [caller controls](docs/measurements.md#recovery-across-callers) when changing their bindings. Passing by translating errors or choosing retries in either client fails the delivery.

Each result includes its first [outside client](docs/boundary.md#package-adoption) and the [failure checks](docs/boundary.md#verification) through cleanup and next use. Compare [exposure](docs/boundary.md#release-exposure) and [whole-call cost](docs/measurements.md#avoidable-work) against the incumbent and smaller equivalent answers. Keep installed use and [adoption](#adoption) separate.

**For each installed result** use the [host and build matrix](docs/boundary.md#runtime-coverage). Build once per input set, then run isolated host clients in parallel against that archive. Use the same cases for [selection alone and ordinary calls](docs/boundary.md#selection-and-recovery-checks). A missing host, route or direction fails its claim even if every discovered test passes.

### TypeScript factories

Bind existing exports [as one service per open](docs/boundary.md#from-installation-to-the-ordinary-call). Use the [packed API](README.md#bind-a-service) in the client module. Supply required members, producer conversions, permitted host bindings and lifetime. Export the domain calls. Keep raw handles, adapter outcomes and selector callbacks private.

Share the recovery decision wherever selection remains. Preserve [existing imports and behavior](README.md#when-fallback-is-safe) separately. A thrown error alone cannot grant a retry and the old helpers accept a returned refusal as success. Keep the compiler out of every runtime build.

Reuse the [installed reader and bridge](docs/measurements.md#installed-binding-clients). Preserve both metadata readers, [generated member lookup](docs/boundary.md#resolving-the-interface) and the separate [producer checks](docs/boundary.md#matching-a-call). The fixed reader needs no selector. An independent async open binds conversion and batch together and collects held replies without resubmitting.

## Adoption

In authorized installations [migrate connected retries together](docs/boundary.md#package-adoption). Rebuild embedded copies. [Prove each decision moved](docs/boundary.md#what-to-share), including when a fallback succeeds. Edits: migration tooling, manifests, builds and adopting clients.

On the Rust side switch each authorized consumer per installed feature. For each [exact write](docs/boundary.md#validate-the-final-write), delegate length validation and copying after the producer checks ownership and handles discard. Force refusal in the installed writer alone and require the producer to retain the claim without writing. Keep discard and release local. Edits: manifests, producers, decoders and generated outputs.

### UUID bridge

- [ ] **Merge the finished replacement** of the conversion and batch wrappers after the first release. It waits on a branch that must never be pushed, because it names a local copy of this library. Replace that path with the released version, rerun the shared suites on every forced route and merge. The repository is public and its unpushed commits already carry the built JS package, so its main branch waits for the release too. Edits: dependency, lockfile and installed package.

### Terminal UI

- [ ] **Replace text, logic, frame, selection and update ticket handling** once the edits others have open there are committed. The maintainer allowed local commits, no pushes. Take each independently where ownership allows. Reject stale tickets and wrong lengths without disturbing the other slot. Preserve snapshots, aliases and later writes. Edits: producers, adapters and writeback.

### Proposals, not queued

- **Remove `openBinding`, `openBindingAsync` and `emitHostCapture`.** No known project calls them. `openService` with `prefer` opens the same routes without the [unsafe default retry](README.md#open-a-binding), and generated services need no captured interface. Promote it before the first release, while no published caller can break.
- **Move more hand-written Node-API functions to generated services.** The largest consumer runs one group of calls this way and keeps the rest on its own bridge. Promote a group when a failure or cost in its bridge reaches users.

## WebAssembly

Use the [same factory decisions](#typescript-factories) on Bun, Node.js and Deno. Bind [Wasm exports and imports](docs/compatibility.md#wasm-bindings) independently of a native port. A compiled module can be shared without sharing an instance, its authority or its state.

Reuse the [installed calls in both directions](docs/measurements.md#installed-binding-clients). Preserve [instance ownership](README.md#bind-a-wasm-module), independent withdrawal and [startup effect checks](docs/measurements.md#wasm-ownership-and-initialization) across native and Wasm alternatives.

**Proposals, not queued.** No permitted caller needs either yet. Both come from [wasmshake](https://github.com/sudo-kw/wasmshake), read at `4941b31`.

- **Callbacks where the host refuses to compile at run time.** Cloudflare Workers reject `new WebAssembly.Module(bytes)`, so a JS function cannot be turned into a table entry by generating a small module. The alternative reserves slots at the end of the function table at build time. Each slot calls one import with its slot number and JS maps the number to the callback ([mechanism](https://github.com/sudo-kw/wasmshake/blob/4941b31/guide.md#L211-L214)). Limits: a fixed number of slots per signature. When the host creates the table, it must also be told the larger size, or loading fails with `LinkError` ([finding](https://github.com/sudo-kw/wasmshake/blob/4941b31/benchmarks/big-name-targets.md)). Open here: who releases a slot, and what a late call through a reused slot reaches. Promote it when a client must pass callbacks into Wasm on such a host.
- **A module delivered in two files.** A first call to rarely used code can load a second module that shares the first one's memory, globals and table. A call into Wasm cannot wait, so on a browser's main thread the second file must be downloaded before a call can need it ([notes](https://github.com/sudo-kw/wasmshake/blob/4941b31/research/09_wasm_splitting_lazy_loading.md)). A binding must then treat both as one instance: one owner, one close, and a failed second load reported as a failed call that may already have had effects, never as a reason to replay it. Promote it when a client ships such a module.

## Blood libraries

[Native calls work](README.md#call-a-blood-library-experimental) as an experimental arm. Keep it out of every other path. The language's own security policy says its ownership checker "still accepts some unsafe programs" (read 2026-12-23), and no caller needs it yet.

**Proposals, not queued.** Promote one when a client ships a Blood library that needs it.

- **Declarations from the header.** Blood writes a C header, and callers copy its signatures by hand. A wrong copy can corrupt memory.
- **WebAssembly.** A crash stops the instance with `unreachable` instead of returning zero, so the instance must be discarded. Linking needs `wasm-ld`.
- **Calls on another thread and callbacks.** The worker that runs the call would have to read the crash record itself. On Deno none of our code runs on that thread.
