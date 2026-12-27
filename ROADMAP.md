# Native boundary work order

## Scope and permissions

The [HLD](HLD.md) requires one typed operation per job, full `ts-rs` replacement, bidirectional FFI and Wasm, and an experimental Blood path. Preserve effects, wire behavior, ownership, responsiveness and disclosure limits before optimizing. The library owns reusable decisions. Applications own permissions and acceptable losses.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name, a deployment, new public loader callbacks and a universal Wasm port still need a ruling. Only the maintainer can change caller guarantees, costs, risks or permissions.

Work top down. Start with the first uncovered operation in an authorized caller. Resolve only its prerequisites, then deliver that operation through the installed package before widening the comparison. Skip only the action a hold prevents. Rank independent gaps by caller harm and work unblocked per effort. Put each newly exposed failure beside its owner before changing code. No speed-only work ahead of correctness.

## Consumer adoption

Start with the service's generated contracts. [Dependency removal and protocol tests](docs/measurements.md#installed-binding-clients) cover the release graph, database test graph, request schemas and session replay. Keep the upstream generator excluded. Reopen that decision only for a demonstrated service need.

- [ ] Compile the downstream readers against that output. Edits: service readers. Withhold a required field and locate the failing reader.
- [ ] Build the combined library from the verified service revision in isolation. Edits: release inputs. The interrupted release build cleared patch checks but produced no verified artifact. Require a fresh binary before bundling.
- [ ] Verify the ordinary CLI with that library. Edits: isolated package links and bundle. Require a native integrity result on a disposable database. Reject resolution through live workspace packages.
- [ ] Omit the combined asset at bundle time. Edits: isolated CLI build. Require failure at native resolution even with a working development addon.
- [ ] Reconcile remaining projects against ordinary launchers and downstream readers. Edits: caller requirements. Keep held uses and missing entry points visible.
- [ ] Say the first cause in the message of a failed opening. Edits: `failure` in the opening history. The message says “Read error.causes”, that property is not enumerable, and a consumer that shows only `message` hid “This build and its generated TypeScript come from different source” in its screen, its test output and its wrapped error. Require the cause in `message` alone.
- [ ] Fix the service test feedback loop. Edits: test invocation and build reuse. Compare identical inputs through cleanup under the local budgets. Cold compilation exceeded five minutes. A warm rerun cannot clear it.

[Installed service evidence](docs/measurements.md#installed-binding-clients) covers metadata, catalog, fingerprint lifetime and palette reads on Bun FFI and development addon recovery. Keep declaration, join-order and bundled import checks separate from runtime coverage.

[Interrupted handoff](docs/measurements.md#session-handoff) returns unclaimed keys without repeating failed registration. Concurrent session closes preserve sibling access.

## Isolated adoption

[Isolated trials](docs/measurements.md#complete-replies) cover synchronous UUID conversion, lost replies and paired terminal drivers. The interactive launcher uses the renderer directly. Check three-way conflicts and rebuild embedded copies on [adoption](docs/boundary.md#package-adoption). Keep public changes behind release.

## Independent coverage

The [installed C client](scripts/c-client.mts) exercises competing variadic aliases on one worker and compares offsets with C after declaration changes. It checks view bounds, sparse writes, inherited field names, single argument reads and immediate and retained callbacks after revoking the caller’s declarations.

Two laws judge every call on every host: [each value](scripts/every-value.mts) arrives as itself or is refused, and [each lifetime](scripts/every-ending.mts) ends clean in any order.

Use [source requirements](docs/compatibility.md#proof-of-coverage) for the operation under review. Extend the existing outside clients. Do not build a parallel registry of implementation names.

The [development service inventory](docs/measurements.md#installed-binding-clients) matches Rust modules, tables and binary exports, including the separately opened highlighter.

- [ ] Reconcile host capabilities independently of available bindings. Edits: host expectations. Vary permissions and target builds. Separate unavailable prerequisites from unsupported operations.
- [ ] Match each [host and build](docs/boundary.md#runtime-coverage) to actual entries and releases. Edits: installed, browser and Linux drivers. Distinguish refusals, different contracts, duplicates and missing directions. Never substitute forced for automatic results.
- [ ] Enforce [exposure limits](docs/boundary.md#release-exposure) before choosing routes. Edits: generation and artifact checks. Inspect JS, native paths, stderr, errors and unused fallback code separately.
- [ ] Verify automatic choices on live inputs. Edits: selector and installed clients. Change permission, size and available capacity without reopening. Compare forced routes, fidelity and owner continuity.

[Installed checks](docs/measurements.md#installed-binding-clients) cover selected declarations, calls, refusals, cleanup and Linux target execution. The [service client](scripts/service-client.mts) rejects a missing addon on Bun and Node. Compare only observed routes. Build once per input set and run isolated clients in parallel.

The [Blood client](scripts/blood-client.mts) checks single-read native declarations and recovery after signature refusal. The [Wasm client](scripts/blood-module-client.mts) changes declarations before opening. Emulated Linux x64 Bun verifies the compile veto on both threads without executing the Wasm build.

## Rust declarations

[The original suite, its exported files and Serde itself](docs/measurements.md#installed-binding-clients) judge the generator. Six families of service contracts regenerate without `ts-rs`.

## Calls under load

A producer thread behind a [bounded channel](README.md#call-rust-from-javascript) stops with its reader on return, cancellation and close. Use the [pending call](docs/boundary.md#closing-with-work-in-flight) as the sole owner through release. Preserve direct calls. Compare [Asupersync and Beacon](docs/measurements.md#lifecycle-sources) where their ownership rules differ.
[Installed queue cases](docs/measurements.md#avoidable-work) exercise FIFO, cancellation, snapshot stability, callback delivery, places held until work ends, turns of about 2 ms and a bound on the arguments of unfinished calls. Work that was cancelled but still runs gives its bytes back early: the thread pool bounds how much of it exists.

## Foreign calls

Compare [host interfaces](docs/compatibility.md#foreign-calls) in Bun, Node.js, Deno order. Use the actual callee and both Linux architectures. A refusal documents a limit. It does not settle whether a different implementation can preserve the call. Where a host refuses a C call, a [Rust function around it](README.md#call-a-c-library) is the route. The [C client](scripts/c-client.mts) settles functions, data, runtime compilation, callbacks and lent memory.

## WebAssembly

The [module client](scripts/wasm-client.mts) settles signatures, imports, instances, memory growth and traps on each server. The [bridge client](scripts/browser-client.mts) runs in browsers and in workerd.

## Reference decisions

[Each difference](docs/compatibility.md#other-bridges) to napi-rs, wasm-bindgen, UniFFI, Neon, Specta and Koffi names its reason and the local case. Reopen one only for a caller. Use the [observable differences](docs/compatibility.md#other-bridges) to decide whether a caller needs a new path. Compare eliminating the cost with improving the reference mechanism. Measure the same outcome, including failure and cleanup. Edits: the corresponding installed comparison and its contract. Keep private callers under their aliases. These comparisons grant no migration rights.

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
- [ ] Automate breaking migrations. Edits: migration tooling, manifests, imports and generated outputs. Preview changes, interrupt and resume, rerun without edits and compile existing clients. Keep the compiler out of runtime bundles.
- [ ] After release, replace the terminal patch's local path and bundled JS. Edits: manifest, lockfile and generated binding. Require both lab runtimes to pass on the released packages.
