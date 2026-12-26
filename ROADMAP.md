# Roadmap

## Maintainer requirements

The [HLD](HLD.md) requires one typed operation per job, full `ts-rs` replacement, bidirectional FFI and Wasm, and an experimental Blood path. Preserve effects, wire behavior, ownership, responsiveness and disclosure limits before optimizing. The library owns reusable decisions. Applications own permissions and acceptable losses.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name, a deployment, new public loader callbacks and a universal Wasm port still need a ruling. Only the maintainer can change caller guarantees, costs, risks or permissions.

Read top down. Dependencies precede users. Among ready tasks, prefer the most caller harm or blocked work removed per unit of effort. Skip only the step a hold prevents. An unchecked comparison names a decision, not a promise to copy a reference.

## Evidence for installed calls

Use the [outside clients](docs/measurements.md#installed-binding-clients). Build once per input set and run isolated clients in parallel against that archive. A passing example covers only its observed route.

- [x] [Installed consumer checks](docs/measurements.md#installed-binding-clients) require both metadata readers and the catalog on Bun FFI. Removing the catalog and its assertions fails. The candidate rejects the consumer's legacy tables before dispatch.
- [x] FFI, addon and Wasm reject a missing module fingerprint at binding construction. Zero remains valid.
- [x] Returning a stream releases unread nested handles. The installed client checks native counts, queued reads, repeated return and use of the delivered item.
- [ ] Identify skipped Blood calls by runtime and thread. Edits: Blood client. Distinguish worker and main skips on emulated Linux.
- [ ] Report which browser launch condition failed. Edits: serverless driver. Distinguish platform selection from a missing executable.
- [ ] Match each [host and build](docs/boundary.md#runtime-coverage) to actual entries and releases. Edits: installed, browser and Linux drivers. Distinguish refusals, different contracts, duplicates and missing directions. Never substitute forced for automatic results.
- [ ] Enforce [exposure limits](docs/boundary.md#release-exposure) before choosing routes. Edits: generation and artifact checks. Inspect JS, native paths, stderr, errors and unused fallback code separately.
- [ ] Verify automatic choices on live inputs. Edits: selector and installed clients. Change permission, size and available capacity without reopening. Compare forced routes, fidelity and owner continuity.
- [x] C worker placement and JS progress have a synchronous control and a native release gate.
- [x] Abandoned document delivery checks the native count before abort and after destruction.
- [x] Close with accepted work checks destruction from a sibling after the last accepted turn.
- [x] Array conversion uses the actual view type and span, including shadowed properties.
- [x] Aborting during conversion stops immediate and queued calls before dispatch.
- [x] Browser import checks parse static imports and re-exports separately from dynamic loading.
- [x] The [native pool](docs/boundary.md#execution-and-lifetime) refuses all waiting calls without polling when the last start fails. The isolated queue test covers recovery and a surviving worker.

## Adoption

Use [isolated installs](docs/boundary.md#package-adoption) before consumer edits. Inspect three-way conflicts even on success. Trace the resolved package and binary. Rebuild embedded copies. Withhold each [delegated decision](docs/boundary.md#what-to-share) separately, including on successful fallback. Public changes wait for release.

- [ ] The service consumer's joined tables lack type fingerprints. Compare its pinned Rust and vendored JS with the candidate. Edits: private installation and generated bindings. Exercise old and new endpoints both ways before changing pins.
- [ ] Check [shared recovery](docs/boundary.md#runtime-coverage) through both metadata readers and the catalog in either opening order. Edits: joined service and installed client. Vary missing members, permission and rollback. Preserve fixed selection and block outer retries on uncertainty.
- [ ] Verify the [typed service](README.md#bind-a-service) from the installed entry. Edits: generator and outside clients. Reject signature drift even when lookup succeeds. Emit wrapper declarations without leaking adapter types or compiler dependencies.
- [ ] Verify ordered session commands and replies. Edits: installed session client and producer. Fail conversion before a valid command and cancel during delivery. Preserve order and distinguish refusal from a damaged reply.
- [ ] Delegate [exact writes](docs/boundary.md#validate-the-final-write) on each authorized Rust path. Edits: producers and decoders. Refuse the installed writer alone. Require no write, retained ownership and local discard.

### UUID bridge

- [ ] Verify conversion and batch on every forced route and automatic selection. Edits: isolated bridge and generated calls. Preserve synchronous use, shared generator state and collection without resubmission. Never push the trial branch.

### Terminal UI

- [ ] Resolve the terminal patch conflicts against current sources in isolation. Edits: private patch, manifest, FFI wrapper and Rust guidance. Require a conflict-free application preserving current behavior.
- [ ] Run the reconciled replacement through both lab runtimes. Edits: generated binding, producer and drivers. Compare text, logic, frames, selection and ticket release. Keep state writeback local.

## Calls under load

Use the [pending call](docs/boundary.md#closing-with-work-in-flight) as the sole owner through release. Preserve direct calls. Compare [Asupersync and Beacon](docs/measurements.md#lifecycle-sources) where their ownership rules differ.

- [ ] Decide overload behavior from caller guarantees before changing admission. Edits: call contract. Distinguish a required immediate snapshot from an input that may be read later. Escalate any new refusal or cost.
- [ ] Separate call ownership from queue and receipt lookup without changing behavior. Edits: calls, port and installed service client. Preserve FIFO, per-module limits and accepted work across close.
- [ ] Reserve count and bytes before copying. Edits: call admission and Rust executor. Saturate waiting, running and unread work separately. Reentry and sibling retries must share capacity and restore it once.
- [ ] Separate withdrawal from executor stop and last access. Edits: calls, task pool and port. Cancel before acceptance, during delivery and after commit. Require no replay, premature reuse or lost cleanup failure.
- [ ] Preserve progress under pressure. Edits: stream and callback delivery. Stall the reader, fill the queue and close without cancellation. Require the last promised item and independent shutdown.
- [x] `Stream::from_iterator` documents where a blocking `next` runs on each executor.

## Rust declarations and migration

- [ ] Establish [ts-rs parity](docs/compatibility.md#rust-to-typescript) against published and later source cases separately. Edits: derive, types and integration clients. Cover Cargo features, trait users, overrides, aliases, warnings and isolated builds.
- [ ] Verify [directional wire types](docs/compatibility.md#shared-types-in-installed-calls). Edits: generator and installed codecs. Change a nested field once. Cross old and new writers, readers and callbacks against actual serialized values.
- [ ] Preserve downstream generation. Edits: export publisher and [declaration consumers](docs/measurements.md#declaration-consumers). Interrupt publication and check stale files, qualified imports, finite values and dependent decoders.
- [ ] Automate breaking migrations. Edits: migration tooling, manifests, imports and generated outputs. Preview changes, interrupt and resume, rerun without edits and compile existing clients. Keep the compiler out of runtime bundles.

## Foreign calls

Compare [host interfaces](docs/compatibility.md#foreign-calls) in Bun, Node.js, Deno order. Use the actual callee and both Linux architectures. A refusal documents a limit. It does not settle whether a different implementation can preserve the call.

- [ ] Cover symbols, process lookup, runtime compilation and pointer calls. Edits: C bindings and clients. Vary permissions, exported data, null values and owner lifetime separately.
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
- [ ] napi-rs object identity. Compare repeated handles, equality, constructors and independent closure against shared state.
- [ ] Neon host values. Check receivers, descriptors, thrown identity and environment lifetime where a plain value loses behavior.
- [ ] UniFFI traits. Compare shared mutable state across methods, retained receivers and exactly one destructor.
- [ ] Specta declarations. Compile equivalent Rust projections through both generators and compare installed TypeScript use.
- [ ] OpenTUI conversions. Check signed zero, integer widths and subviews at the receiving function.
- [ ] Termless replies. Feed bytes separately from draining. Preserve partial output, ordering and end of stream.
- [ ] oh-my-pi and Atomic match delivery. Pause the callback and cancel mid-traversal. Count queued and delivered matches separately.
- [ ] openai-oxide push delivery. Stall the receiver and close with a blocked producer. Check progress and final delivery.
- [ ] noumena-ncode pull delivery. Stop reads, fill the producer queue and cancel. Check bounded retention and independent close.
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

Keep [Blood experimental](README.md#call-a-blood-library-experimental). These proposals depend on a caller needing the operation.

- [ ] Generate declarations from the emitted header. Edits: generator and Blood client. Change one width and reject a stale binding.
- [ ] Compare worker execution with a native wrapper. Edits: Blood client. Distinguish zero from a crash on the executing thread, including Deno.
- [ ] Check callback reentry. Edits: Blood fixture. Preserve the outer crash record through a nested call or refuse before entry.

## Performance after correctness

- [ ] Qualify [benchmark evidence](docs/measurements.md#avoidable-work) before ranking. Edits: comparison clients outside archived programs. Reject missing rows, stale writes and same-size corruption through cleanup.
- [ ] After correctness, compare direct calls, fusion, batching, columns and retained replies. Edits: measured routes. Charge startup, conversions, first useful result, recovery, release and retained bytes. Check held-out inputs before changing defaults.

## Release and public integration

- [ ] Obtain the maintainer's naming decision before renaming. Edits: package metadata and imports. If unchanged, use `@anizoptera/native-boundary` and keep the crate names.
- [ ] Verify the exact candidate from an isolated registry in each consumer. Edits: release inputs. Resolve actual artifacts, build all affected outputs and rerun [Linux checks](AGENTS.md#rules) on the release revision.
- [ ] Publish only on explicit instruction. Edits: authorized release metadata. Match published artifacts to the verified candidate. A release grants no push or merge permission.
- [ ] After release, replace the UUID trial's local dependency and regenerate. Edits: manifest, lockfile and installed package. Rerun all routes before an authorized merge. Hold main pushes until release.
- [ ] After release, replace the terminal patch's local path and bundled JS. Edits: manifest, lockfile and generated binding. Require both lab runtimes to pass on the released packages.
