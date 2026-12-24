# Roadmap

## Maintainer requirements

The [maintainer's HLD](HLD.md) sets the floor. Own reusable Rust ↔ JS behavior in one library. Fully replace `ts-rs`. Cover FFI in both directions, prioritizing Bun, then Node.js, then Deno. Support JS calls into WebAssembly and WebAssembly calls back into JS.

Give callers one typed operation per job. Install only what it needs. Automatically choose the richest permitted answer within the caller's limits. Preserve wire behavior, state and control over effects. Keep long work responsive, progressive and cancellable. Never replay uncertainty or lose cleanup. Minimize disclosure and total work through release. [Truth and limiting harm come first](HLD.md#who-decides).

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name, a deployment, new public loader callbacks, a universal Wasm port and a browser commitment still need a ruling. Only the maintainer can change caller guarantees, costs, risks or permissions.

**Work order.** The first release waits for the first two.

1. [Move the largest consumer](#largest-consumer) to generated services. It decides whether the library covers a real program.
2. [Run the examples of the other bridges](#examples-of-other-bridges) here. The comparison so far rests on their guides.
3. After the release: the [UUID bridge](#uuid-bridge) and the [terminal UI](#terminal-ui). Both are finished and tested. Both repositories count as public, and the maintainer wants nothing of this library public earlier.

**Derived design.** The delivery order, interfaces and checks below are proposals. [Injecting a failure after real release](docs/measurements.md#recovery-across-callers) exposed retries in a cached loader and an independent fresh open. Even fixing an inner loader leaves outer callers free to repeat the mistake.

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

- [ ] **Apply the finished replacement** of the text, logic, frame, selection and ticket handling after the first release. It is one saved patch, because it names a local copy of this library and carries its JavaScript. Replace both with the released packages, regenerate, and run that project's full lab check on both runtimes. Keep the writeback of changed state in the consumer: only it knows its records. The maintainer allowed local commits, no pushes. Edits: producer module, generated binding, drivers and lockfile.

### Largest consumer

- [ ] **Move its remaining hand-written Node-API functions to generated services** and delete its own value bridge, cancellation flags and hand-copied types. Join its modules as one service with [`joinCalls`](README.md#objects-promises-and-callbacks). Move whole modules in large groups, those that share an object together. Build and test once per group. Done when its production build needs no Node-API code and its own tests pass on each permitted route. Anything a call needs and the library lacks is fixed here first. Edits: its bridge crate, its binding package and their callers.

### Examples of other bridges

- [ ] **Port each value and lifetime shape of their own examples** to one generated service: napi-rs first, then wasm-bindgen, UniFFI and Neon. Run it on every host. Write a shape that behaves differently or is refused into the [comparison](docs/compatibility.md#other-bridges) with its reason. Fix here what an authorized caller needs. Done when every row there names what was run. Edits: the example service, its client and the comparison.

### Proposals, not queued

- **Remove `openBinding`, `openBindingAsync` and `emitHostCapture`.** No known project calls them. `openService` with `prefer` opens the same routes without the [unsafe default retry](README.md#open-a-binding), and generated services need no captured interface. Promote it before the first release, while no published caller can break.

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
