# Roadmap

## Maintainer requirements

The [HLD](HLD.md) requires one typed operation per job, full `ts-rs` replacement, bidirectional FFI and Wasm, and an experimental Blood path. Preserve effects, wire behavior, ownership, responsiveness and disclosure limits before optimizing. The library owns reusable decisions. Applications own permissions and acceptable losses.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name, a deployment, new public loader callbacks and a universal Wasm port still need a ruling. Only the maintainer can change caller guarantees, costs, risks or permissions.

Read top down. Dependencies precede users. Among ready tasks, prefer the most caller harm or blocked work removed per unit of effort. Skip only the step a hold prevents. An unchecked comparison names a decision, not a promise to copy a reference.

## Adoption

Use [isolated installs](docs/boundary.md#package-adoption) before consumer edits. Inspect three-way conflicts even on success. Trace the resolved package and binary. Rebuild embedded copies. Withhold each [delegated decision](docs/boundary.md#what-to-share) separately, including on successful fallback. Public changes wait for release.

### Service upgrade

- [x] [Runtime substitution](docs/measurements.md#installed-binding-clients) rejects refusal, binary mismatch, missing calls and shared omissions in the public regression test.
- [x] The isolated upgrade preserves all four reads with vendored and packed JS. Both isolated and live substitution reject the old tables before the first read.
- [x] Both mixed binary and table pairs fail symbol lookup with rebuild instructions. Loading effects remain uncertain.
- [x] Rebuilding the previous pair in isolation restores all four answers.
- [x] A single workspace pin preserves per-crate features and resolves one library and derive.
- [x] Both locked graphs resolve the same new library and derive. The dependent planner proof passes.
- [x] The migrated service matches clean generation and packed JS. Each public read works first under Bun FFI. The roster and detail comparison rejects omitted and misassigned matrix rows.
- [x] Installed Bun service and C setup faults close once and preserve both causes. The consumer uses the packed repair.
- [x] Optimized producer accepts exponent 63 and panics at 64. Installed routes check native recovery and Wasm invalidation.
- [x] Under Bun FFI each reader opening first sees the same terminal error on missing symbols, stale fingerprints and failed rollback in either module. No outer retry.
- [x] Installed Node FFI client exits after grant loss between the last answer and shutdown. Detached calls refuse entry.
- [x] Late worker refusal closes the allocated Rust port. Installed clients verify delivery and exit without transferring buffers.
- [x] Early worker denial skips both Node carriers. The separate portless metadata table still answers.
- [x] Both joined Node carriers serve each first read on the baseline binary and refuse cached and detached calls after revocation.
- [x] Isolated and live builds match packed reads after the Node repair.
- [x] A [nested rename](docs/measurements.md#installed-binding-clients) changes the type fingerprint under the same symbol. Both crossed pairs fail on all three FFI hosts.
- [x] A strict outside client consumes inferred open and cached wrapper declarations and rejects the stale nested field.
- [x] Queued session conversion failure, protocol rejection, start, event, cancel acknowledgement and cancelled terminal arrive in order on both builds.
- [x] Damaged queued replies retain uncertain effects. Invalid UTF-8 fails while a real replacement character and BOM survive.
- [x] Truncated columns, side bytes and numeric arrays fail with old bytes still available.
- [x] Installed addon rejects negative lengths and unknown completion codes after execution.
- [x] Allocation failure claiming refusal preserves uncertainty, the original error and a single execution.
- [x] Packed and embedded decoders agree on the four reads. Live cancellation stays ordered. The generated service supersedes the handwritten receipt copy.

### UUID bridge

- [x] The isolated generated service rejects the old table. Regeneration preserves synchronous conversion on forced and automatic routes.
- [x] In both profiles the [generated service](docs/measurements.md#complete-replies) delivers every ID. Forced loss of an oversized reply leaves the next ID unchanged from successful delivery.
- [x] The handwritten control preserves the slot on refusal and consumes it on exact copy or discard.
- [x] Forced and automatic local routes preserve synchronous conversion in debug and release.
- [x] Batch collection preserves the next generator ID across buffer growth in the isolated bridge.

### Terminal UI

- [x] The isolated patch applies cleanly with launch options, all four input forms and the current renderer build. The modifier fixture draws an unbound key from the key table.
- [x] Both runtimes pass the lab suite. [Frame loss](docs/measurements.md#complete-replies) preserves the next read and sibling access. Blocked writeback preserves caller state.
- [x] Both real programs return the keyboard and exit when Quit follows the first frame. Earlier input remains unverified.

## Calls under load

Use the [pending call](docs/boundary.md#closing-with-work-in-flight) as the sole owner through release. Preserve direct calls. Compare [Asupersync and Beacon](docs/measurements.md#lifecycle-sources) where their ownership rules differ.

- [x] Running calls ignore synthetic aborts and observe real cancellation despite stopped event propagation.
- [x] Under saturation a synthetic abort preserves the queued snapshot. Real cancellation withdraws it.
- [x] A damaged cancellation acknowledgement after dispatch reports uncertain effects.
- [x] The packed runtime passes installed reads and session cancellation, plus isolated UUID and terminal trials.
- [x] One circulating place exposes callback order 2 then 1 on Bun, Node and Deno before the FIFO repair.
- [x] Module admission lives separately from dispatch.
- [x] Installed callbacks enter in FIFO order through getter reentry, conversion failure and cancellation.
- [x] [Waiting inputs](docs/measurements.md#avoidable-work) retain exact bytes after mutation without per-call scratch.
- [x] Installed addon inputs match after different prior calls. Direct and queued mixed requests preserve nested bytes without copying a second frame.
- [ ] Encode callback replies with their header in place. Edits: input encoder and call dispatch. Compare success and failure bytes for direct and async IDs and count copies of nested data.
- [x] The installed client checks native and Wasm production limits after one pull, independent of how early the batch ends.
- [x] Invalid submission IDs report uncertainty without sending a stop to Rust.
- [x] Repeating a live ID leaves its original caller's answer intact.
- [x] Installed callbacks finish in forced reverse order. Saturation follows the generated limit.
- [x] Callback-free calls skip slot allocation. Installed callers cover direct and async callbacks, cancellation and extra arguments.
- [x] Dropped and migrated waits release the old executor before cancellation. The live wait receives the stop.
- [x] Repeated wakes schedule one successor after a pending poll and none after completion.
- [x] Dropping an unread callback releases its handles. Delivered handles and sibling requests survive.
- [x] Only the first answer after dequeue settles a Rust callback. Replaced wakers drop outside the lock.
- [x] One recipient returns each JS queue place. Installed clients preserve FIFO, per-module limits and accepted work across close.
- [x] Unprintable throws retain their direct cause and reach Rust on rejection.
- [x] Truncated event headers report uncertainty. The next installed operation succeeds.
- [x] The installed client checks reuse after damaged receipts, then isolates late completions from event faults. The enclosing call survives both damaged event kinds.
- [x] [Queue handoff](docs/measurements.md#avoidable-work) touches only neighbors. FIFO and withdrawal match a separate queue model across refills.
- [x] With one stalled survivor, repeated withdrawals show stable post-collection heap on Bun and Node.
- [x] Installed silent reads wait for Rust to poll before cancellation and observe release without a timer.
- [x] Wasm releases the cancelled stream before another submission and on immediate port close.
- [x] A callback tagged as a completion receives a refusal. The enclosing installed call finishes without running the damaged callback.
- [x] A fresh Rust port distinguishes leaked unread objects from early release after transfer without spinning or polling.
- [ ] Confirm caller recovery on overload before adding refusals. Edits: call contract. The saturation client requires submission-time values. Deferred reads would change them.
- [ ] Bound waiting snapshots before copying. Edits: call admission and encoder. Saturate count and bytes separately. Check mutation after submission, reentry and rollback on conversion failure.
- [ ] Carry each reservation through execution and unread delivery. Edits: port and Rust executor. Saturate each stage separately. Retries share the budget and restore it once.
- [ ] Separate withdrawal from executor stop and last access. Edits: calls, task pool and port. Cancel before acceptance, during delivery and after commit. Require no replay, premature reuse or lost cleanup failure.
- [ ] Preserve progress under pressure. Edits: stream and callback delivery. Stall the reader, fill the queue and close without cancellation. Require the last promised item and independent shutdown.
- [x] `Stream::from_iterator` documents where a blocking `next` runs on each executor.

## Evidence for installed calls

Use the [outside clients](docs/measurements.md#installed-binding-clients). Build once per input set and run isolated clients in parallel against that archive. A passing example covers only its observed route.

- [x] Installed C aliases preserve both signatures and execution modes under prototype names.
- [x] Failed conversion releases unpublished C callbacks while preserving a nested registration through library close.
- [x] The installed foreign callback client observes both native return and JS delivery before withdrawal.
- [x] Refused Node posts leave no live port. Losing a worker rejects both outstanding calls with uncertain effects. A fresh call succeeds.
- [x] Node module input starts both C and service workers. The restricted installed client checks service delivery.
- [x] Both Linux architectures [reuse compilation and rerun tests](docs/measurements.md#installed-binding-clients) within budget on warm builds. An older Rust edit and a broken installed client fail independently on ARM64.
- [x] On ARM64 and emulated x64, backdated native and Wasm errors surface without downloading or recompiling third-party crates.
- [x] On an ARM64 builder with cached Docker tools, cold Cargo builds, source rebuilds and warm runs finished within the local ceiling. A backdated Rust test and all three JS runtimes reported the requested CPU on both Linux targets.
- [x] Linux uses committed tool pins despite a dirty checkout. A manifest mismatch fails the frozen install. Both targets reuse unchanged JS dependencies and rerun the clients.
- [ ] Match each [host and build](docs/boundary.md#runtime-coverage) to actual entries and releases. Edits: installed, browser and Linux drivers. Distinguish refusals, different contracts, duplicates and missing directions. Never substitute forced for automatic results.
- [ ] Enforce [exposure limits](docs/boundary.md#release-exposure) before choosing routes. Edits: generation and artifact checks. Inspect JS, native paths, stderr, errors and unused fallback code separately.
- [ ] Verify automatic choices on live inputs. Edits: selector and installed clients. Change permission, size and available capacity without reopening. Compare forced routes, fidelity and owner continuity.
- [x] Removing the catalog call and its assertions fails the baseline check.
- [x] FFI, addon and Wasm reject a missing module fingerprint at binding construction. Zero remains valid.
- [x] Returning a stream releases unread nested handles. The installed client checks native counts, queued reads, repeated return and use of the delivered item.
- [x] Blood SIMD skips distinguish the Bun main thread and worker on emulated Linux.
- [x] Browser skips identify platform selection and missing launcher paths separately.
- [x] C worker placement and JS progress have a synchronous control and a native release gate.
- [x] Close with accepted work checks destruction from a sibling after the last accepted turn.
- [x] Array conversion uses the actual view type and span, including shadowed properties.
- [x] Aborting during conversion stops immediate and queued calls before dispatch.
- [x] Browser import checks parse static imports and re-exports separately from dynamic loading.
- [x] The [native pool](docs/boundary.md#execution-and-lifetime) refuses all waiting calls without polling when the last start fails. The isolated queue test covers recovery and a surviving worker.

## Rust declarations and migration

- [ ] Check published [ts-rs](docs/compatibility.md#rust-to-typescript) trait and derive users. Edits: derive and integration clients. Compile manual implementations, overrides and aliases. Compare diagnostics.
- [ ] Check optional type mappings in isolation. Edits: Cargo features, types and clients. Separate published cases from later additions and build without default features.
- [ ] Verify [directional wire types](docs/compatibility.md#shared-types-in-installed-calls). Edits: generator and installed codecs. Change a nested field once. Cross old and new writers, readers and callbacks against actual serialized values.
- [ ] Prevent mixed exports on interruption. Edits: export publisher. Stop between writes and require a complete old or new set without stale files.
- [ ] Preserve [downstream generation](docs/measurements.md#declaration-consumers). Edits: exporter and dependent generators. Resolve qualified imports and verify finite values through the final decoder.
- [ ] Automate breaking migrations. Edits: migration tooling, manifests, imports and generated outputs. Preview changes, interrupt and resume, rerun without edits and compile existing clients. Keep the compiler out of runtime bundles.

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
- [ ] napi-rs object identity. Compare repeated handles, equality, constructors and independent closure against shared state.
- [ ] Neon host values. Check receivers, descriptors, thrown identity and environment lifetime where a plain value loses behavior.
- [ ] UniFFI traits. Compare shared mutable state across methods, retained receivers and exactly one destructor.
- [ ] Specta declarations. Compile equivalent Rust projections through both generators and compare installed TypeScript use.
- [ ] OpenTUI conversions. Check signed zero, integer widths and subviews at the receiving function.
- [ ] Termless replies. Feed bytes separately from draining. Preserve partial output, ordering and end of stream.
- [ ] oh-my-pi match delivery. Pause the callback and compare queued and delivered matches on cancellation.
- [ ] Atomic match delivery. Cancel mid-traversal with a stalled reader. Check final delivery and release against its own producer.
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
- [ ] Compare prefix reads with full drains. Edits: stream producer and installed client. Count unused allocations, individual closes and crossings alongside first delivery and throughput.
- [ ] Compare direct calls, fusion, batching, columns and retained replies. Edits: measured routes. Charge startup, conversions, first useful result, recovery, release and retained bytes. Check held-out inputs before changing defaults.

## Release and public integration

- [ ] Obtain the maintainer's naming decision before renaming. Edits: package metadata and imports. If unchanged, use `@anizoptera/native-boundary` and keep the crate names.
- [ ] Verify the exact candidate from an isolated registry in each consumer. Edits: release inputs. Resolve actual artifacts, build all affected outputs and rerun [Linux checks](AGENTS.md#rules) on the release revision.
- [ ] Publish only on explicit instruction. Edits: authorized release metadata. Match published artifacts to the verified candidate. A release grants no push or merge permission.
- [ ] After release, replace the UUID trial's local dependency and regenerate. Edits: manifest, lockfile and installed package. Rerun all routes before an authorized merge. Hold main pushes until release.
- [ ] After release, replace the terminal patch's local path and bundled JS. Edits: manifest, lockfile and generated binding. Require both lab runtimes to pass on the released packages.
