# Native boundary work order

## Scope and permissions

The [HLD](HLD.md) requires one typed operation per job, full `ts-rs` replacement, bidirectional FFI and Wasm, and an experimental Blood path. Preserve effects, wire behavior, ownership, responsiveness and disclosure limits before optimizing. The library owns reusable decisions. Applications own permissions and acceptable losses.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name, a deployment, new public loader callbacks and a universal Wasm port still need a ruling. Only the maintainer can change caller guarantees, costs, risks or permissions.

Work top down. Start with the first uncovered operation in an authorized caller. Resolve only its prerequisites, then deliver that operation through the installed package before widening the comparison. Skip only the action a hold prevents. Rank independent gaps by caller harm and work unblocked per effort. Put each newly exposed failure beside its owner before changing code. No speed-only work ahead of correctness.

## Consumer adoption

Start with the service's generated contracts. [Dependency removal and protocol tests](docs/measurements.md#installed-binding-clients) cover the release graph, database test graph, request schemas and session replay. Keep the upstream generator excluded. Reopen that decision only for a demonstrated service need.

- [ ] Trace service export roots from the writers to application imports. Edits: caller requirements. An omitted root must remain visible even if its adapter disappears.
- [ ] Regenerate those exports together in isolation. Edits: affected declarations and generators. Compare clean output against the committed contracts with inherited generation disabled.
- [ ] Compile the downstream readers against that output. Edits: service readers. Withhold a required field and locate the failing reader.
- [ ] Build the combined library from the verified service revision in isolation. Edits: release inputs. The interrupted release build cleared patch checks but produced no verified artifact. Require a fresh binary before bundling.
- [ ] Verify the ordinary CLI with that library. Edits: isolated package links and bundle. Require a native integrity result on a disposable database. Reject resolution through live workspace packages.
- [ ] Omit the combined asset at bundle time. Edits: isolated CLI build. Require failure at native resolution even with a working development addon.
- [ ] Reconcile remaining projects against ordinary launchers and downstream readers. Edits: caller requirements. Keep held uses and missing entry points visible.
- [ ] Fix the service test feedback loop. Edits: test invocation and build reuse. Compare identical inputs through cleanup under the local budgets. Cold compilation exceeded five minutes. A warm rerun cannot clear it.

[Installed service evidence](docs/measurements.md#installed-binding-clients) covers metadata, catalog, fingerprint lifetime and palette reads on Bun FFI and development addon recovery. Keep declaration, join-order and bundled import checks separate from runtime coverage.

[Interrupted handoff](docs/measurements.md#session-handoff) returns unclaimed keys without repeating failed registration. Concurrent session closes preserve sibling access.

## Isolated adoption

[Isolated trials](docs/measurements.md#complete-replies) cover synchronous UUID conversion, lost replies and paired terminal drivers. The interactive launcher uses the renderer directly. Check three-way conflicts and rebuild embedded copies on [adoption](docs/boundary.md#package-adoption). Keep public changes behind release.

## Independent coverage

The [installed C client](scripts/c-client.mts) exercises competing variadic aliases on one worker and compares offsets with C after declaration changes. It checks view bounds, sparse writes, inherited field names, single argument reads and immediate and retained callbacks after revoking the caller’s declarations.

Use [source requirements](docs/compatibility.md#proof-of-coverage) for the operation under review. Extend the existing outside clients. Do not build a parallel registry of implementation names.

The [development service inventory](docs/measurements.md#installed-binding-clients) matches Rust modules, tables and binary exports, including the separately opened highlighter.

- [ ] Reconcile pinned references with their public interfaces and upstream examples. Edits: [bridge comparisons](docs/compatibility.md#other-bridges). For each capability identify the preserved outcome, counterexample or evidence for exclusion. Removing a local example cannot remove the obligation.
- [ ] Reconcile host capabilities independently of available bindings. Edits: host expectations. Vary permissions and target builds. Separate unavailable prerequisites from unsupported operations.
- [ ] Match each [host and build](docs/boundary.md#runtime-coverage) to actual entries and releases. Edits: installed, browser and Linux drivers. Distinguish refusals, different contracts, duplicates and missing directions. Never substitute forced for automatic results.
- [ ] Enforce [exposure limits](docs/boundary.md#release-exposure) before choosing routes. Edits: generation and artifact checks. Inspect JS, native paths, stderr, errors and unused fallback code separately.
- [ ] Verify automatic choices on live inputs. Edits: selector and installed clients. Change permission, size and available capacity without reopening. Compare forced routes, fidelity and owner continuity.

[Installed checks](docs/measurements.md#installed-binding-clients) cover selected declarations, calls, refusals, cleanup and Linux target execution. The [service client](scripts/service-client.mts) rejects a missing addon on Bun and Node. Compare only observed routes. Build once per input set and run isolated clients in parallel.

The [Blood client](scripts/blood-client.mts) checks single-read native declarations and recovery after signature refusal. The [Wasm client](scripts/blood-module-client.mts) changes declarations before opening. Emulated Linux x64 Bun verifies the compile veto on both threads without executing the Wasm build.

## Rust declarations and migration

- [ ] Check published [ts-rs](docs/compatibility.md#rust-to-typescript) trait and derive users. Edits: derive and integration clients. Compile manual implementations, overrides and aliases. Compare diagnostics.
- [ ] Check optional type mappings in isolation. Edits: Cargo features, types and clients. Separate published cases from later additions and build without default features.
- [ ] Verify [directional wire types](docs/compatibility.md#shared-types-in-installed-calls). Edits: generator and installed codecs. Change a nested field once. Cross old and new writers, readers and callbacks against actual serialized values.
- [ ] Prevent mixed exports on interruption. Edits: export publisher. Stop between writes and require a complete old or new set without stale files.
- [ ] Preserve [downstream generation](docs/measurements.md#declaration-consumers). Edits: exporter and dependent generators. Resolve qualified imports and verify finite values through the final decoder.
- [ ] Automate breaking migrations. Edits: migration tooling, manifests, imports and generated outputs. Preview changes, interrupt and resume, rerun without edits and compile existing clients. Keep the compiler out of runtime bundles.

## Calls under load

Use the [pending call](docs/boundary.md#closing-with-work-in-flight) as the sole owner through release. Preserve direct calls. Compare [Asupersync and Beacon](docs/measurements.md#lifecycle-sources) where their ownership rules differ.
[Installed queue cases](docs/measurements.md#avoidable-work) exercise FIFO, cancellation, snapshot stability and callback delivery. These do not bound retained bytes or establish executor stop.

- [ ] Separate withdrawal from executor stop and last access. Edits: calls, task pool and port. Cancel before acceptance, during delivery and after commit. Require no replay, premature reuse or lost cleanup failure.
- [ ] Preserve progress under pressure. Edits: stream and callback delivery. Stall the reader, fill the queue and close without cancellation. Require the last promised item and independent shutdown.
- [ ] Settle caller recovery on overload before adding refusals. Edits: call contract. Preserve FIFO and submission-time values under mutation. A new caller-visible rejection needs a maintainer decision. This holds only behavior that changes what callers receive.
- [ ] Bound waiting snapshots before copying. Edits: call admission and encoder. Saturate count and bytes separately. Check mutation after submission, reentry and rollback on conversion failure.
- [ ] Carry each reservation through execution and unread delivery. Edits: port and Rust executor. Saturate each stage separately. Retries share the budget and restore it once.
- [ ] Check event-loop responsiveness through conversion and delivery under load. Edits: installed workload and call path. Measure stalls while work is outstanding against the [frame budget](HLD.md). Preserve submission-time values.

## Foreign calls

Compare [host interfaces](docs/compatibility.md#foreign-calls) in Bun, Node.js, Deno order. Use the actual callee and both Linux architectures. A refusal documents a limit. It does not settle whether a different implementation can preserve the call.

- [ ] Resolve code and exported data independently. Edits: C bindings and clients. Check library and process lookup with missing symbols and denied access.
- [ ] Verify runtime C compilation. Edits: host adapter and client. Disable compilation while keeping ordinary library calls available.
- [ ] Verify pointer calls. Edits: C bindings and clients. Check null, a live function and refusal after owner close.
- [ ] Resolve by-value layouts including Node refusals. Edits: host adapters and C fixtures. Compare nested offsets, register returns and writeback against target C.
- [ ] Resolve variadic floats and structs. Edits: host adapters and C fixtures. Cross the register boundary with mixed fixed and extra arguments and compare a typed native wrapper.
- [ ] Pair errors with results for Koffi and node-ffi-rs cases. Edits: native call adapters and C client. Compare a same-thread wrapper with direct host capture under interleaved successes and failures.
- [ ] Check Koffi wide text. Edits: C client and conversions. Distinguish units, terminators, embedded zeros and returned storage. Keep Windows claims separate.
- [ ] Verify [foreign-thread callbacks](docs/boundary.md#native-calls-to-js), including Node restrictions. Edits: C hosts and callback client. Separate notification from returning an answer. Close during registration, delivery and return.
- [ ] Verify caller memory against Koffi, napi-rs and wasm-bindgen cases. Edits: span bindings and installed clients. Require explicit copy or live semantics through detachment, growth, cancellation and release.

## WebAssembly

- [ ] Bind [signature evidence](docs/compatibility.md#wasm-bindings) to compiled artifacts. Edits: Wasm loader and generator. Change a return width under identical names. Reject before startup where signatures are promised.
- [ ] Verify imports and exports independently on each server. Edits: Wasm clients. Share code across instances, grow memory, withdraw one caller and trap during startup. Preserve the sibling without replay.
- [ ] Compare wasm-bindgen callbacks and suspension on browser and edge hosts. Edits: browser client and Worker tests. Verify the return reaches Wasm before dependent work.
- [ ] Verify browser and edge progress under load. Edits: browser client and Worker tests. Distinguish cancellation from still-running work, then trap one instance and reuse a sibling.

## Reference decisions

Use the [observable differences](docs/compatibility.md#other-bridges) to decide whether a caller needs a new path. Compare eliminating the cost with improving the reference mechanism. Measure the same outcome, including failure and cleanup. Edits: the corresponding installed comparison and its contract. Keep private callers under their aliases. These comparisons grant no migration rights.

- [ ] napi-rs and Neon retained callbacks. Require push delivery after registration returns, a decision where needed and no invocation after withdrawal.
- [ ] napi-rs stream failure. Edits: installed iterator comparison. After valid bytes, distinguish a rejected read from an error item followed by another value. Check cleanup in both cases.
- [ ] napi-rs streamed input. Edits: installed writer comparison. Stall and cancel a write. Count retained bytes at both ends and require release without consuming more input.
- [ ] napi-rs generator input. Compare a steered iterator with the method client through completion and early return. Check producer release and the last accepted input.
- [ ] napi-rs function values. Compare callbacks inside records and returned functions with separate arguments and methods. Check capture, invocation after return and withdrawal.
- [ ] napi-rs object identity. Compare repeated handles, equality, constructors and independent closure against shared state.
- [ ] napi-rs and wasm-bindgen properties. Compare construction failure, getter reads and setter effects with factory and method calls.
- [ ] napi-rs, UniFFI and Neon errors. Distinguish domain values, thrown class identity and transport failure. Check what both Rust and JS receive on callback failure.
- [ ] Compare large integers with napi-rs, wasm-bindgen and Koffi. Round-trip values outside JS number precision without rounding.
- [ ] Compare set projections with napi-rs, UniFFI and Neon. Distinguish membership from duplicate list entries in both directions.
- [ ] Compare time projections with napi-rs, UniFFI and Neon. Vary precision and zone independently and check the receiving value.
- [ ] Compare tagged tuples and lists with napi-rs and UniFFI. Cross writers and readers to expose renamed or lost payloads.
- [ ] UniFFI nested objects. Interrupt delivery after one handle transfers. Check release counts and the next use of each surviving sibling.
- [ ] Neon host values. Check receivers, descriptors, thrown identity and environment lifetime where a plain value loses behavior.
- [ ] wasm-bindgen and Neon host calls. Compare an explicit callback with host access under the same permissions. Check the returned answer and refusal of unauthorized calls.
- [ ] UniFFI traits. Compare shared mutable state across methods, retained receivers and exactly one destructor.
- [ ] Specta declarations. Compile equivalent Rust projections through both generators and compare installed TypeScript use.
- [ ] OpenTUI conversions. Check signed zero, integer widths and subviews at the receiving function.
- [ ] Termless replies. Feed bytes separately from draining. Preserve partial output, ordering and end of stream.
- [ ] oh-my-pi match delivery. Pause the callback and compare queued and delivered matches on cancellation.
- [ ] Atomic match delivery. Cancel mid-traversal with a stalled reader. Check final delivery and release against its own producer.
- [ ] openai-oxide push delivery. Stall the receiver and close with a blocked producer. Check progress and final delivery.
- [ ] noumena-ncode pull delivery. Stop reads, fill the producer queue and cancel. Check bounded retention and independent close.

## Comparisons without migration rights

Edits: isolated comparisons only. Use the original caller as the control. Keep private identities in the local consumer inventory.

- [ ] Parked parser. Compare versioned bytes, exact numbers, option layout, stream handles, cancellation and browser builds. Preserve its pure-call retry policy.
- [ ] Held data exports. Check the original generated contracts and downstream readers in isolation. Keep the implementation hold.
- [ ] Held inspector. Trace worker cancellation and one release of each returned string. Exclude the retired interface.
- [ ] Legacy codec. Establish current use before comparing empty calls and required-size retries. Keep the implementation hold.
- [ ] System libraries. Check directory entry lifetime through refill and close, including a real read failure. Keep filesystem policy local.

## Conditional design choices

Investigate only when the named operation needs it. Keep required capabilities open even without an adopter.

- [ ] For callbacks without runtime compilation, compare direct imports with [wasmshake slots](docs/compatibility.md#wasm-bindings). Edits: Wasm build comparison. Exhaust slots and deliver a late call after reuse.
- [ ] For split Wasm, compare preloading with suspension. Edits: module client. Fail the second load after an effect and require one close without replay.

## Blood libraries

[Bounded Wasm memory](docs/measurements.md#installed-binding-clients) exposes a missing free in the packed client.

Keep [Blood experimental](README.md#call-a-blood-library-experimental). These proposals depend on a caller needing the operation.

- [ ] Generate declarations from the emitted header. Edits: generator and Blood client. Change one width and reject a stale binding.
- [ ] Compare worker execution with a native wrapper. Edits: Blood client. Distinguish zero from a crash on the executing thread, including Deno.
- [ ] Check callback reentry. Edits: Blood fixture. Preserve the outer crash record through a nested call or refuse before entry.

## Performance after correctness

- [ ] Qualify [benchmark evidence](docs/measurements.md#avoidable-work) before ranking. Edits: comparison clients outside archived programs. Reject missing rows, stale writes and same-size corruption through cleanup.
- [ ] Compare prefix reads with full drains. Edits: stream producer and installed client. Count unused allocations, individual closes and crossings alongside first delivery and throughput.
- [ ] Compare direct calls, fusion, batching, columns and retained replies. Edits: measured routes. Charge startup, conversions, first useful result, recovery, release and retained bytes. Check held-out inputs before changing defaults.

## Release and public integration

- [ ] Confirm package names with the maintainer. Edits: package metadata and imports. Compile outside clients with the confirmed names before preparing a release.
- [ ] Verify the exact candidate from an isolated registry in each consumer. Edits: release inputs. Resolve actual artifacts, build all affected outputs and rerun [Linux checks](AGENTS.md#rules) on the release revision.
- [ ] Publish only on explicit instruction. Edits: authorized release metadata. Match published artifacts to the verified candidate. A release grants no push or merge permission.
- [ ] After release, replace the UUID trial's local dependency and regenerate. Edits: manifest, lockfile and installed package. Rerun all routes before an authorized merge. Hold main pushes until release.
- [ ] After release, replace the terminal patch's local path and bundled JS. Edits: manifest, lockfile and generated binding. Require both lab runtimes to pass on the released packages.
