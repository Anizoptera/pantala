# Roadmap

## Maintainer requirements

The [maintainer's HLD](HLD.md) sets the floor. Own reusable Rust ↔ JS behavior in one library. Fully replace `ts-rs`. Cover FFI in both directions, prioritizing Bun, then Node.js, then Deno. Support JS calls into WebAssembly and WebAssembly calls back into JS.

Give callers one typed operation per job. Install only what it needs. Automatically choose the richest permitted answer within the caller's limits. Preserve wire behavior, state and control over effects. Keep long work responsive, progressive and cancellable. Never replay uncertainty or lose cleanup. Minimize disclosure and total work through release. [Truth and limiting harm come first](HLD.md#who-decides).

**Needs a ruling.** None for the isolated clients under working names. Only the maintainer can change caller guarantees, costs, risks or permissions. This plan grants no consumer edits, new public loader callbacks, universal Wasm port, browser commitment, final package name, publication or deployment.

**Derived design.** The delivery order, interfaces and checks below are proposals. [Injecting a failure after real release](docs/measurements.md#recovery-across-callers) exposed retries in a cached loader and an independent fresh open. Even fixing an inner loader leaves outer callers free to repeat the mistake.

## First usable results

Start with [opening a typed binding](#typescript-factories). Deliver `backendMetadataSupport(id)` on a borrowed host first. In the same package support `await openBridge()` for an independently owned service. The library decides which path to enter, what can be reused, when to stop and who must release. A caller that still decides whether a throw permits fallback fails the delivery.

Once the [acquisition outcomes](docs/boundary.md#acquisition-outcomes) are available, the fresh bridge, wider metadata interface and [Wasm calls](#webassembly) can proceed independently. Only the wider interface needs the client type checker. [Rust types and values](#rust-values-and-declarations), [Bun FFI](#first-bun-call) and [exact writes](#rust-exact-writes) can start independently of the factories. None requires switching a live consumer.

Each result includes its first [outside client](docs/boundary.md#package-adoption) and the [failure checks](docs/boundary.md#verification) through cleanup and next use. Compare [exposure](docs/boundary.md#release-exposure) and [whole-call cost](docs/measurements.md#avoidable-work) against the incumbent and smaller equivalent answers. Keep installed use, [adoption](#typescript-adoption) and [host parity](#host-parity) separate.

### TypeScript factories

Bind existing exports [as one service per open](docs/boundary.md#from-installation-to-the-ordinary-call). The client module imports the packed factory and supplies its required members, producer conversions, permitted host bindings and lifetime. It exports the domain calls. Infer the service from the checked members. Keep raw handles, adapter outcomes and selector callbacks private. A fixed build calls one adapter directly.

Share the recovery decision wherever selection remains. Preserve [existing imports and behavior](README.md#when-fallback-is-safe) separately. A thrown error alone cannot grant a retry and the old helpers accept a returned refusal as success. Keep the compiler out of every runtime build.

**For each installed result** use the [host and build matrix](docs/boundary.md#runtime-coverage). Build once per input set, then run isolated host clients in parallel against that archive. Use the same cases for [selection alone and ordinary calls](docs/boundary.md#selection-and-recovery-checks). A missing host, route or direction fails its claim even if every discovered test passes.

- [ ] **Deliver the cached reader from the installed archive.** Edits: factories and host adapters in `src/`, `package.json`, `tsconfig.build.json`, `scripts/pack-local.ts`, installed clients and `README.md`.
  - [ ] **Bind the narrow interface.** Open on first use in fixed Bun and selectable builds. A client declaring only the [two readers](docs/measurements.md#metadata-reads) must work without other exports or a session. Capture both, hide extra keys and run only the requested reader. Preserve detail, unknown and unavailable answers, including a known key followed by a null character and suffix. Mutating a reply must spare the next read.
  - [ ] **Publish one outcome per owner.** Reserve before entering. Reject synchronous reentry without a second attempt. Cache before [reporting](docs/measurements.md#loader-and-generator-controls). A throwing or reentrant warning must spare the first and next answer. Fail after registration and require neither unloading nor repeat registration. A replacement must spare old users.
  - [ ] **Distinguish refusal from failure.** With a working alternate, remove a prerequisite, then fail [after an initializer writes](docs/measurements.md#native-initialization) and separately during rollback. Only clean refusal can recover. Force the inner route and exercise the outer retry and cache hit. Restore access and require recovery when the observation expires. Preserve both the original effect and the remaining budget.
  - [ ] **Report what actually ran.** Block a route before entry, then fail it inside the adapter with the same cause. Compare [reported steps](docs/boundary.md#reporting-and-compatibility) with actual entries, releases and submissions. Preserve causes privately without inspecting them. Expose only permitted effects, uncertainty and safe action. A denied grant must never suggest rebuilding a binary.
  - [ ] **Ship the same owner to JS and typed clients.** Include [private imports](docs/measurements.md#installed-entry-points) and type-only dependencies. Compile valid and invalid calls against the archive. Run with a competing alias. Require shared identity, no host I/O at import and no selector, development loader or compiler in the fixed output. Withhold a JS chunk and a declaration separately to expose false passes.
- [ ] **Open the general TS interface through metadata.** Derive [one check](docs/boundary.md#resolving-the-interface) from the configured client project. An unresolved inherited type must block generation. Read metadata then use another service with one open. Reject missing static factories and nonconstructible replacements before caching on either route. Preserve receivers and optional exports without a second list or opening a session. Apply [existing conversions](docs/boundary.md#matching-a-call) once. Reject incompatible replies behind matching names. Edits: build-time export checks and adapters.
- [ ] **Convert and evaluate batches synchronously after async open.** Edits: fresh factory, bridge adapters and installed client.
  - [ ] **Bind both methods together.** Require one label and a valid batch protocol even when `plain` works. Run `evaluate` and conversion on the selected instance. Keep direct Bun FFI usable under an addon ban. Force each path and deny each dependency separately. Reopen after file repair without inheriting a stale refusal.
  - [ ] **Transfer ownership once.** Keep the service wrapped across awaits without reading `then`. Interrupt preparation, rollback and handoff. A late acquisition must close once unless transferred. Change only close success after an ABI mismatch. Require both methods via the alternate after clean refusal and zero fallback on failed close. Preserve work and close failures together.
  - [ ] **Close independently.** Reenter close during a call, close twice and call both methods through saved references. Refuse new entry immediately, finish accepted work, release after last use and preserve a sibling over the same file. Reject promises from synchronous methods and cleanup even through JS.

### WebAssembly

Use the [same factory decisions](#typescript-factories) on Bun, Node.js and Deno. Bind [Wasm exports and imports](docs/compatibility.md#wasm-bindings) independently of a native port. A compiled module can be shared without sharing an instance, its authority or its state.

- [ ] **Read a value from JS through a Wasm export.** Bind a scalar without memory or a native loader. Run the fixed reader directly and borrow it across reads. Reject a changed signature before startup, even when the file path and names match. Check exact Number and BigInt delivery. Edits: module checks, export adapter and installed reader.
- [ ] **Return a JS answer to Wasm.** Exercise a permitted import during startup and from a running export. Require the module to use the reply. Vary [only the import result width](docs/measurements.md#wasm-ownership-and-initialization). Require zero instantiations on mismatch or denied authority. Deliver a throw or an unexpected promise as the protocol's failure, never a plausible integer. Close during reentry and retain host work through its last access. Edits: import binding, callback delivery and installed module.
- [ ] **Keep state with the issuing instance.** Grow memory during a callback. Check the original bytes at offset zero and a new range after growth. Share storage across instances with separate counters. Reject a foreign handle and a freed allocation even with a fresh view. Edits: memory access and instance ownership.
- [ ] **Share an async open only for compatible borrowers.** Use two readers awaiting one authorized instance. Reverse arrival, cancel or revoke one and vary eligibility after refusal. Withdraw both, replace the pending generation and finish the old one late. Check [release, wait cycles and independent progress](docs/boundary.md#selection-and-recovery-checks) without relying on cancellation to resolve a cycle. Keep the fresh bridge independent. Edits: shared acquisition and waiter ownership.
- [ ] **Recover across targets only before irreversible effects.** Use an installed test operation with both implementations. Compare native alone, Wasm alone and automatic selection. Permit recovery on clean refusal. Trap after a startup callback and separately after a data write with no callback. Require the original effect and zero alternate entries even through an outer loader. Preserve [state continuity](docs/compatibility.md#wasm-bindings) on the next call. Edits: target selection, generated adapters and installed client.

### Rust values and declarations

Share [attribute and direction rules](docs/compatibility.md#rust-author-interfaces) without coupling the outputs. Edits: `rust/crates/native-boundary`, optional derive crate, exports and feature wiring.

- [ ] **Decode file carriers.** Generate [ordered Rust values and TS membership](docs/compatibility.md#finite-wire-values) in the existing export beside unchanged recursive `ts-rs` declarations. Preserve Rust iteration and the [serialized union across sibling builds](docs/measurements.md#rust-wire-values). Accept a read alias without emitting it. Reject ambiguous identity and detect omissions from both lists against the enum and real serialization.
- [ ] **Exchange commands and frames.** Replace `ts-rs` in memory for these roots. Give a standalone TS client [the actual input and output shapes](docs/compatibility.md#which-codec-decides-the-shape). Distinguish two uses of one type where only one reader accepts null. Preserve legacy declarations across writer omissions and sibling Serde features. Handle a reversed range rejection and the next valid completion.

### First Bun call

- [ ] **Read a directory through Bun FFI.** Bind the [target declaration and read protocol](docs/compatibility.md#typed-and-dynamic-calls) on a worker. A [short destination](docs/measurements.md#foreign-declaration-checks) must preserve the same next name and inode. Retain raw bytes across later reads and close, including the [long multibyte name on Darwin](docs/measurements.md#foreign-declaration-checks). Distinguish end with a stale error from a failed refill. Close once on early exit and retain both causes if read and close fail. Edits: signature reader, target shim, Bun adapter and caller.

### Rust exact writes

- [ ] **Copy a receipt or a held batch.** Use the installed writer from both producers. Reject short or oversized lengths before writing any bytes. Retry the original claim. Copy payload and cursor together for receipts, including empty success. Only the batch copy consumes its claim. Keep [exact writes](docs/boundary.md#validate-the-final-write) allocation-free under `no_std` and preserve prefix writes. Edits: core crate and outside clients.

## Send a command from JS

Use the [command and frame definitions](#rust-values-and-declarations) on an existing session. Link arguments, reply cases and effects at the [operation](docs/compatibility.md#proposed-operation-model) with or without standalone declarations. Edits: mappings, generator, admission and dispatch.

- [ ] **Generate [`await session.send(command)`](docs/compatibility.md#shared-types-in-installed-calls) in [session order](docs/boundary.md#ordered-operations).** A renamed input must reach Rust. Deliver [one unchanged command](docs/measurements.md#command-conversion) even after a pre-dispatch refusal. Return domain rejection. Never replay a command on a damaged reply. Interleave commands, cancellation and a poll. Conversion failure must unblock the next turn. Delayed reads and terminal frames must preserve order while another session progresses.

## Foreign calls and callbacks

Extend the [Bun binding](#first-bun-call) per capability, independently of Rust type export. Fixed and [runtime declarations](docs/compatibility.md#typed-and-dynamic-calls) share symbol and layout checks. Edits: symbol resolution, target layouts, memory owners and host adapters.

- [ ] **Bind libraries and the current process** from headers, compiled exports and runtime declarations. Preserve the prepared callee despite descriptor changes. Reject swapped argument tuples before entry.
- [ ] **Marshal typed values.** Preserve exact integers, narrow returns, wide text and aggregates under reentry.
- [ ] **Borrow and return memory.** Bind views, copies and out parameters to the correct allocation and allocator. Permit adjacent spans, reject forbidden overlap and expired borrows on direct and worker calls.
- [ ] **Read [exported data](docs/compatibility.md#exported-data).** Change a scalar and redirect a pointer without reopening. Keep the snapshot and update live reads. Distinguish an unavailable symbol from zero and a stored null. Block access through a released owner.

### Callbacks

Use the [producer's delivery contract](docs/boundary.md#native-calls-to-js) independently of host parity. Edits: registration, dispatch and completion.

- [ ] **Return a direct answer.** Check zero, failure and [alternating wide replies](docs/measurements.md#callback-delivery) in the native caller. Close during registration or return must preserve active borrows and siblings.
- [ ] **Deliver worker notifications.** Stop admission with a wake queued. Preserve events across argument reuse, merged wakes and a full channel. Release after both native return and JS drain in either order.
- [ ] **Answer a waiting worker.** Use the notification path and matched reply where direct return is unavailable. Refuse self-blocking waits. Reuse slots, answer out of order and cancel one request. A stale reply must spare the new call.

## Call JS from Rust

- [ ] **Generate a typed callback** from [Rust definitions](#rust-values-and-declarations) and only the [delivery mode](#callbacks) the producer uses. Export declarations independently. A Rust input rename must change the callback reply alone in the [reverse direction](docs/compatibility.md#shared-types-in-installed-calls). Edits: generator, signatures and adapters.
- [ ] **Serve concurrent requests with deferred replies.** Report acceptance without waiting for JS. Preserve a reply that races acceptance. Saturate bytes and items independently. Cancellation and owner death must free capacity safely. A stale completion must spare a reused slot. Edits: request ownership and dispatch.

## Services on a shared host

- [ ] **Open borrowed and fresh services** from the [sync factory](#typescript-factories). Clean refusal leaves siblings usable. Failed handoff after publication forbids replacement. Close must block [constructor and detached method access](docs/measurements.md#binding-type-differences) through the closed service while accepted work finishes and the borrowed host stays usable. Interrupt registration and [shutdown](docs/boundary.md#closing-with-work-in-flight) under load. Verify late release and owner death from a survivor. Edits: acquisition ownership and service constructors.

## Catalog submission

Use the [shared file check](#typescript-factories) independently of service construction. Edits: generator, schema binding, submission and collection.

- [ ] **Carry the open decision through first submission.** After a clean bridge refusal recover through permitted direct FFI. Deny their shared FFI dependency and require neither path to enter it. Fail cleanup after a successful read and after a failed read. Require no outer retry or duplicate submission on cold or cached failure. A separate direct call must still work when independent.

- [ ] **Read a catalog without a session.** Bind [command, decoder and release](docs/compatibility.md#binding-identity) to the accepting instance. On reopen or fallback, remap compatible codes and refuse incompatible versions before dispatch. An [early wake](docs/measurements.md#callback-delivery) must deliver once on acceptance and never trigger collection on refusal. Replacement must spare existing work. Identical bytes under different reply codes must distinguish failure from empty.

## Session collection after sync submission

- [ ] **Open a live session.** Extend [submission](#catalog-submission) with authority, cancellation and [handle transfer](docs/boundary.md#who-cleans-up). Interrupt before and after acceptance under byte and item pressure. Release unclaimed handles. Keep delivered handles usable after reply release. Edits: admission, collection and registration.
- [ ] **Recover an [acknowledged pull](docs/boundary.md#delivery-and-observation).** A retry must repeat the event until the producer accepts its acknowledgement, then advance. Reject foreign cursors. Keep empty, end and failure distinct. Edits: cursor mapping, pull and cancellation.

## Rust declaration compatibility

Extend [standalone declarations](#rust-values-and-declarations) independently of callable bindings.

- [ ] **Replace the remaining trait, attributes and integrations.** Cover [published and source clients](docs/compatibility.md#rust-to-typescript) separately without `ts-rs`. Compile renamed dependencies and explicit derive paths with defaults off. Preserve manual types, recursive generics, overrides, absence, nulls and integer precision in each direction. Edits: trait, derive and integrations.
- [ ] **Export complete trees.** Match manual, in-memory and test-driven exports under client settings. Keep same-named imports distinct. Run a [downstream generator](docs/compatibility.md#when-declarations-feed-another-generator) on the staged output. A failed decoder must leave the previous tree usable. Publish an [authorized sibling](docs/measurements.md#rust-wire-values) and refuse a redirected write outside it. A partial export must preserve siblings. Collisions, concurrent writers and interrupted updates must spare user edits. Edits: exporter and [publication](docs/boundary.md#package-adoption).

## Generate calls that return bytes

Derive the method, host table and Rust assertions from [one operation](docs/compatibility.md#proposed-operation-model). Reject target drift under unchanged names, including conditional macro exports. Use [async open](#typescript-factories) for conversion and batches. Other callers can use existing writers independently.

Include a [collector](docs/boundary.md#validate-the-final-write) only with a held reply. Preserve the ABI. Failure before copy, lost copy status and failure after consumption must leave the correct owner responsible without discarding a replacement.

Edits: producer exports, offline generator, target checks, TS bindings, collection and writeback.

- [ ] **Convert an identifier.** Pass only the encoded prefix after buffer reuse. Reject coercion and overruns without touching a batch slot.
- [ ] **Evaluate a batch.** On [overflow](docs/measurements.md#complete-replies) exclude competing execution, copy and discard across builds and transports, including legacy access. Deliver once and preserve the next mutation.
- [ ] **Read the presented frame.** Collect original cells and dimensions across resize and repaint. A fresh read sees the replacement. Neither read paints.
- [ ] **Read selected text alone.** Keep the original across an equal-length replacement. Distinguish empty from failure.
- [ ] **Update state.** Keep logic and text tickets independent. Preserve references and caller fields. Reject [unsafe destinations](docs/boundary.md#synchronous-utf-8-replies), conflicting aliases and invalid bytes without partial writes.

## Batch calls — adapt within the release limits

After the [generated batch call](#generate-calls-that-return-bytes), deliver independently.

- [ ] **Select per delegated batch.** Prepare [alternatives](docs/boundary.md#binding-and-execution) at async open. Vary live permission and cost without reopening. Keep calls synchronous and [one sequence](docs/measurements.md#binding-identity) across transports. Split methods only where shared promises allow. Edits: loader, generator and close.
- [ ] **Offer a narrower interface.** Enforce [combined disclosure](docs/boundary.md#release-exposure) across methods and fallback. Report cost and lost routes. Edits: release generator and adapters.

## Stream delivery

Deliver each mode independently with its first caller. Preserve cancellation and cleanup at capacity.

- [ ] **Stream ordered progress.** Deliver an early range before completion. Unblock the missing head under pressure. A premature end cannot hide a gap. Preserve wakes during disarm. Edits: producer, admission and drain.
- [ ] **Subscribe without a gap.** Capture updates during registration. After retention loss restore a snapshot only for eligible readers. Reject a replaced issuer's cursor. Edits: subscriptions and cursors.
- [ ] **Share completion.** Detach and rejoin without reexecution. Transfer exclusive results once or release on withdrawal. Edits: completion ownership.

## Host parity

Expand each host from its [installed bindings](docs/boundary.md#runtime-coverage) to [full FFI](docs/compatibility.md#foreign-calls). Keep [Wasm](#webassembly) separate from the host's native capabilities. Include packaged Windows and Linux x64 binaries alongside macOS arm64. Require [equivalent results](docs/compatibility.md#proof-of-coverage) through cleanup per target. Report permitted losses, refusals and missing runs separately. Edits: package targets, loaders and adapters.

- [ ] **Bun.** Bind linked symbols, function pointers and runtime C. Pass [one view](docs/measurements.md#passing-a-view) through each. Native code must receive the offset and written count even with spare capacity. Denied compilation must recover or refuse explicitly.
- [ ] **Node.js.** Preserve callback liveness through last delivery and allow natural exit afterwards. Keep [worker replies](docs/measurements.md#callback-delivery) usable without addons on supported targets. Enforce memory access and executable-memory restrictions separately.
- [ ] **Deno.** Exercise structs, callbacks and [static data](docs/measurements.md#foreign-declaration-checks). A bind-time value must never satisfy a live read. With prompts disabled, grant each [file](docs/measurements.md#runtime-permissions) separately, both and neither. Revoke after open. On each route try the retained methods and a fresh open. Require zero unauthorized entries and safe release of prior work. Keep the grant in a control and require both services to deliver.

## TypeScript adoption

In authorized installations [migrate connected retries together](docs/boundary.md#package-adoption). Rebuild embedded copies. [Prove each decision moved](docs/boundary.md#what-to-share), including when a fallback succeeds. Edits: migration tooling, manifests, builds and adopting clients.

- [ ] **Replace the [partial development guards](docs/measurements.md#loader-and-generator-controls).** Apply the [general interface check](#typescript-factories) on both routes before caching, independently of switching retry policy. Keep freshness checks. Remove only the single-key reader and require rejection even with the matrix intact. Edits: development guard and binding contract.

### Independent async installation

- [ ] **Switch the bridge** to the [async factory](#typescript-factories). Remove local retry and rollback decisions. Label errors from actual attempts. Preserve [host preferences](docs/boundary.md#runtime-coverage), both methods through close, recovery after file restoration and a public client free of native dependencies. Repeat the ABI mismatch and close contrast through the installed bridge. Disabling only its packed open must block both methods. Edits: bridge loader and clients.

### Sync installation

- [ ] **Switch [shared recovery](docs/measurements.md#recovery-across-callers) together.** Replace local retries from the checked general binding through service lookup, catalog open and first submission. Exercise metadata, ancestry, jobs and catalog reads with and without the host shim. Run metadata first and catalog first. Preserve answers through reporting failure. Failed cleanup must stop outer retries even on cache hits. Keep independent direct calls usable. Edits: loader, caches, service types, constructors and catalog adapter.
  - [ ] **Preserve constructor ownership.** Retain [fresh and borrowed lifetimes](#services-on-a-shared-host) through direct and selected constructors. Reject promises from synchronous constructors and cleanup even via JS.
  - [ ] **Keep builds separate.** Run the [fixed Bun installation](docs/boundary.md#runtime-coverage) without selector code, selector types or development loaders. Check lazy development selection on both hosts without forcing a transport.
- [ ] **Switch every caller sharing the [catalog](#catalog-submission) and [session](#session-collection-after-sync-submission) schema.** Include refresh, schema preparation and preview. Reuse shared recovery. Remove local schema prerequisites, receipt and release decisions. Malformed checks and failed cleanup must still block outer retry. Rebind codes and cursor widths on reopen. Reject unrelated tables. Pending reads must finish before natural worker exit. Termination must spare siblings. Edits: schema producer, adapter and native registration.

### Generated operations

- [ ] **Switch [command dispatch](#send-a-command-from-js).** Remove local encoding. Preserve ordering, domain errors and damaged reply handling across old and new endpoints. Edits: command adapter.
- [ ] **Replace conversion and batch wrappers** as their [calls](#generate-calls-that-return-bytes) land. Remove local length, status and release decisions. Reject overruns and collect an overflow once. Edits: bridge adapters.
- [ ] **Replace frame, selection and update ticket handling** independently where ownership allows. Preserve snapshots, aliases and subsequent writes. Edits: adapters and writeback.

## Rust adoption

Switch authorized consumers per installed feature. For each [exact write](#rust-exact-writes), delegate length validation and copying after the producer checks ownership and handles discard. Force refusal in the installed writer alone and require the producer to retain the claim without writing. Keep discard and release local. Edits: manifests, adopting producers, decoders, imports and generated outputs.

- [ ] **Replace the handwritten carrier list with generated membership.** Publish both files through the existing export. Keep selector order. Match the [existing union](docs/compatibility.md#rust-to-typescript) in both directions. Accept [older carriers](docs/measurements.md#rust-wire-values) directly and through the catalog. Reject unknown carriers, invalid identifiers and extra fields.
- [ ] **Use [exact writes](#rust-exact-writes) for receipts.** Retry on the original claim. Release separately even on empty success.
- [ ] **Replace batch copy.** Refuse spare capacity without consumption. Collect or discard on the issuing thread.
- [ ] **Replace text and logic copy.** Reject stale tickets and wrong lengths without disturbing the other slot.

### Replace `ts-rs` exports

Use the [complete tree exporter](#rust-declaration-compatibility). Automate [dependency and import changes](docs/boundary.md#package-adoption) for standalone clients and existing core users. Batch edits by [shared dependencies](docs/compatibility.md#when-declarations-feed-another-generator). Distinguish [adoption from removal](docs/compatibility.md#binding-compatibility). Edits: migration tooling, derives, export roots, consumer generators and publication.

- [ ] **Switch the protocol and session crates together.** Keep [terminal state](docs/measurements.md#declaration-consumers) usable from frames and live session events. Preserve shared prompts, approval types, readonly inputs and independently imported declarations. Use the same session dependency for ingestion. Resolve raw entry and section fields through the installed UI and domain packages without importing another package's source.
  Publish the producer’s value lists with the title, node and manifest decoders. Preserve unknown stored tags through re-encoding. Accept a title with only its string value. Reject an empty title object. Stop publication on a renamed or incompatible value field or a changed role type hidden by an override.
- [ ] **Move preservation exports.** Derive the carrier union from its values. Remove the two-way type comparison once the union and membership share one definition. A missing variant must still fail against Rust serialization.
- [ ] **Move settlement exports.** Move the flattened envelope with the row. Publish the materialized session decoder with its declarations. Preserve the domain schema through a local alias. Reject a same-named replacement from the wrong package before publication.
