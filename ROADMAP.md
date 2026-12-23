# Roadmap

## Maintainer requirements

The [maintainer's HLD](HLD.md) sets the floor. Own reusable Rust ↔ JS behavior in one library. Fully replace `ts-rs`. Cover FFI in both directions, prioritizing Bun, then Node.js, then Deno. Support JS calls into WebAssembly and WebAssembly calls back into JS.

Give callers one typed operation per job. Install only what it needs. Automatically choose the richest permitted answer within the caller's limits. Preserve wire behavior, state and control over effects. Keep long work responsive, progressive and cancellable. Never replay uncertainty or lose cleanup. Minimize disclosure and total work through release. [Truth and limiting harm come first](HLD.md#who-decides).

**Needs a ruling.** None for the isolated clients under working names. Only the maintainer can change caller guarantees, costs, risks or permissions. This plan grants no consumer edits, new public loader callbacks, universal Wasm port, browser commitment, final package name, publication or deployment.

**Derived design.** The delivery order, interfaces and checks below are proposals. [Injecting a failure after real release](docs/measurements.md#recovery-across-callers) exposed retries in a cached loader and an independent fresh open. Even fixing an inner loader leaves outer callers free to repeat the mistake.

## Protect recovery through the first call

- [x] **Protect [installed commands](docs/measurements.md#recovery-across-callers) through settlement.** Cancellation or close during lookup prevents submission. Lost receipts block replay and unsafe release. Rejected delivery releases the reply and reference separately.

Keep the cached metadata and catalog clients on the [installed factories](#typescript-factories). Use the [caller controls](docs/measurements.md#recovery-across-callers) when changing their bindings. Passing by translating errors or choosing retries in either client fails the delivery.

Use existing bindings for these calls. [Rust types](#rust-values-and-declarations), [Bun FFI](#first-bun-call) and [exact writes](#rust-exact-writes) are independent. Switch the [independently owned bridge](#independent-async-installation) as soon as authorized. It need not wait for shared recovery.

Each result includes its first [outside client](docs/boundary.md#package-adoption) and the [failure checks](docs/boundary.md#verification) through cleanup and next use. Compare [exposure](docs/boundary.md#release-exposure) and [whole-call cost](docs/measurements.md#avoidable-work) against the incumbent and smaller equivalent answers. Keep installed use, [adoption](#typescript-adoption) and [host parity](#host-parity) separate.

**For each installed result** use the [host and build matrix](docs/boundary.md#runtime-coverage). Build once per input set, then run isolated host clients in parallel against that archive. Use the same cases for [selection alone and ordinary calls](docs/boundary.md#selection-and-recovery-checks). A missing host, route or direction fails its claim even if every discovered test passes.

### TypeScript factories

Bind existing exports [as one service per open](docs/boundary.md#from-installation-to-the-ordinary-call). Use the [packed API](README.md#bind-a-service) in the client module. Supply required members, producer conversions, permitted host bindings and lifetime. Export the domain calls. Keep raw handles, adapter outcomes and selector callbacks private.

Share the recovery decision wherever selection remains. Preserve [existing imports and behavior](README.md#when-fallback-is-safe) separately. A thrown error alone cannot grant a retry and the old helpers accept a returned refusal as success. Keep the compiler out of every runtime build.

Reuse the [installed reader and bridge](docs/measurements.md#installed-binding-clients). Preserve both metadata readers, [generated member lookup](docs/boundary.md#resolving-the-interface) and the separate [producer checks](docs/boundary.md#matching-a-call). The fixed reader needs no selector. An independent async open binds conversion and batch together and collects held replies without resubmitting.

### Recovery across callers

- [x] **Match the [installed loader controls](docs/measurements.md#recovery-across-callers) through first submission with the service factories.** Clean refusal permits direct FFI. Shared denial and failed cleanup stop cold and cached recovery. Withholding the installed command entry blocks the ordinary catalog alone.

## Services on a shared host

- [ ] **Open borrowed and fresh services** from the [sync factory](#typescript-factories). Clean refusal leaves siblings usable. Failed handoff after publication forbids replacement. Close must block [constructor and detached method access](docs/measurements.md#binding-type-differences) through the closed service while accepted work finishes and the borrowed host stays usable. Interrupt registration and [shutdown](docs/boundary.md#closing-with-work-in-flight) under load. Verify late release and owner death from a survivor. Edits: acquisition ownership and service constructors.

### Sync installation

Keep ABI conversion, registration and wakeups behind the installed runtime imports. Supply symbol names and paths in the adapter. One [process reader](README.md#bind-services-on-a-process-owned-host) holds the opening state and settled value or failure. Its lifetime differs from a service with explicit close.

- [x] **Switch [shared recovery](docs/measurements.md#recovery-across-callers) together.** Metadata, ancestry, Jobs and catalog use installed factories. Withhold each opener separately. Vary shim availability and call order. Count submissions after cleanup failure.
  - [x] **Preserve the first metadata answer.** One warning can reenter and throw without reopening the host.
  - [x] **Preserve constructor ownership.** Borrowed services share the host. A fresh constructor cannot replay a lost handoff. Synchronous acquisition and cleanup reject promises.
  - [x] **Separate fixed and development builds.** Fixed Bun entries omit development selection. A compiled client refuses a missing embedded bridge. Development can recover through an authorized addon.

## Catalog submission

Use the [shared file check](#typescript-factories) independently of service construction. Keep the [installed command protocol](docs/measurements.md#recovery-across-callers) on the generated path. Withhold the installed call and require the ordinary read to fail. Edits: generator, command artifact, schema binding, submission and collection.

- [ ] **Read a catalog without a session.** Bind [command, decoder and release](docs/compatibility.md#binding-identity) to the accepting instance. On reopen or fallback, remap compatible codes and refuse incompatible versions before dispatch. An [early wake](docs/measurements.md#callback-delivery) must deliver once on acceptance and never trigger collection on refusal. Replacement must spare existing work. Identical bytes under different reply codes must distinguish failure from empty.

## Independent bindings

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

- [ ] **Generate [`await session.send(command)`](docs/compatibility.md#shared-types-in-installed-calls) in [session order](docs/boundary.md#ordered-operations).** A renamed input must reach Rust. Deliver [one unchanged command](docs/measurements.md#command-conversion) even after a pre-dispatch refusal. Return domain rejection. Never replay a command on a damaged reply. Interleave commands and cancellation through the terminal reply. Conversion failure must unblock the next turn. Delayed reads and terminal frames must preserve order while another session progresses.
- [ ] **Preserve progress across a lost [advancing poll](docs/measurements.md#when-a-poll-advances).** Drop delivery after Rust advances. Recover the exact event from retained history or report the gap without polling again. On uninterrupted delivery require each event in order. Separate stop request, acknowledgement and terminal outcome. Edits: session reader and frame delivery.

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

## Session collection after sync submission

- [ ] **Open a live session.** Extend [submission](#catalog-submission) with authority and [handle transfer](docs/boundary.md#who-cleans-up). Interrupt before and after acceptance. Release unclaimed handles. Keep delivered handles usable after reply release. Edits: collection and registration.
- [ ] **Stop pending cursor reads and session pulls.** Check [each recipient](docs/measurements.md#cancellation-across-the-boundary) with ordinary, obstructed, synthetic and late events. Fail one stop on shared cancellation. Others must still arrive. Edits: wait registration and cancellation.
- [ ] **Keep cursor failures through close.** Inject close failure after read failure and cancellation. Require both causes, one release attempt and no replay. With clean close preserve the original outcome. Edits: cursor delivery and cleanup.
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

## WebAssembly

Use the [same factory decisions](#typescript-factories) on Bun, Node.js and Deno. Bind [Wasm exports and imports](docs/compatibility.md#wasm-bindings) independently of a native port. A compiled module can be shared without sharing an instance, its authority or its state.

Reuse the [installed calls in both directions](docs/measurements.md#installed-binding-clients). Preserve [instance ownership](README.md#bind-a-wasm-module), independent withdrawal and [startup effect checks](docs/measurements.md#wasm-ownership-and-initialization) across native and Wasm alternatives.

**Proposals, not queued.** No permitted caller needs either yet. Both come from [wasmshake](https://github.com/sudo-kw/wasmshake), read at `4941b31`.

- **Callbacks where the host refuses to compile at run time.** Cloudflare Workers reject `new WebAssembly.Module(bytes)`, so a JS function cannot be turned into a table entry by generating a small module. The alternative reserves slots at the end of the function table at build time. Each slot calls one import with its slot number and JS maps the number to the callback ([mechanism](https://github.com/sudo-kw/wasmshake/blob/4941b31/guide.md#L211-L214)). Limits: a fixed number of slots per signature. When the host creates the table, it must also be told the larger size, or loading fails with `LinkError` ([finding](https://github.com/sudo-kw/wasmshake/blob/4941b31/benchmarks/big-name-targets.md)). Open here: who releases a slot, and what a late call through a reused slot reaches. Promote it when a client must pass callbacks into Wasm on such a host.
- **A module delivered in two files.** A first call to rarely used code can load a second module that shares the first one's memory, globals and table. A call into Wasm cannot wait, so on a browser's main thread the second file must be downloaded before a call can need it ([notes](https://github.com/sudo-kw/wasmshake/blob/4941b31/research/09_wasm_splitting_lazy_loading.md)). A binding must then treat both as one instance: one owner, one close, and a failed second load reported as a failed call that may already have had effects, never as a reason to replay it. Promote it when a client ships such a module.

## TypeScript adoption

In authorized installations [migrate connected retries together](docs/boundary.md#package-adoption). Rebuild embedded copies. [Prove each decision moved](docs/boundary.md#what-to-share), including when a fallback succeeds. Edits: migration tooling, manifests, builds and adopting clients.

### Independent async installation

- [ ] **Switch the bridge** to the [async factory](#typescript-factories). Remove local retry and rollback decisions. Label errors from actual attempts. Preserve [host preferences](docs/boundary.md#runtime-coverage), both methods through close, recovery after file restoration and a public client free of native dependencies. Repeat the ABI mismatch and close contrast through the installed bridge. Disabling only its packed open must block both methods. Edits: bridge loader and clients.

### Catalog and session installation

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

## Evaluate organization-specific license exclusions

- [ ] Compare retaining the current license with [MITNC](https://github.com/the-shop/mitnc) and [Apache 2.0-NC](https://github.com/try-works/apachenc) for this library. The proposed exclusions distinguish use for Anthropic from independent users choosing its tools; assess that boundary, contributor relicensing rights, downstream obligations, patent grants, package metadata and loss of OSI open-source status separately. Preserve reasons for and against each option and submit the license choice to the maintainer; this task authorizes evaluation only. Use [mitnc-radar](https://github.com/alesha-pro/mitnc-radar) as a candidate evidence aid, distinguishing released artifact terms from upstream HEAD changes rather than treating a repository hit as a legal conclusion.

## Evaluate Blood as a native producer

- [ ] **Decide whether bindings should accept a [Blood](https://github.com/anomalyco/blood/tree/f88be25) library beside a Rust one.** Agent proposal. The [HLD](HLD.md) names Rust and JavaScript, so admitting another producer needs the maintainer's ruling. Blood is a pre-alpha compiled language (MIT, read 2026-12-23, nothing run). It builds C dynamic and static libraries with a generated header, and WebAssembly. Its [boundary guide](https://github.com/anomalyco/blood/blob/f88be25/docs/guide/ffi.md) names no Node-API or Bun binding.
  - **Mechanism to handle.** An exported function cannot declare a typed failure. A trap inside a native library returns zero, and the caller must read `blood_last_trap_code()` "immediately on the same thread". A lost check turns a crash into the answer 0, the case [callbacks](docs/boundary.md#native-calls-to-js) already exclude because a fabricated zero can be a valid answer. Its [SQLite library](https://github.com/anomalyco/blood/blob/f88be25/pkg/bsqlite/README.md) shows a producer-side fix: success returns 1, errors are negative, zero always means a trap, and the caller must "never retry an uncertain write". On WebAssembly the same guide says to discard the instance after a trap.
  - **Other rules a binding would carry.** Each native thread enters and leaves through `blood_thread_enter()` and `blood_thread_leave()`. A null pointer with a nonzero length traps. Mutable buffers must not overlap. No slice can be returned, so results go into a caller's buffer. The library must stay loaded until its handles and threads finish.
  - **A shipped wrapper to compare with.** Blood's [Swift generator](https://github.com/anomalyco/blood/blob/f78482c/tools/blood-swift/README.md) reads the trap flag on the same thread after every call, "before any zero sentinel is decoded". A throwing function reports the trap. A function with no error channel stops the process "instead of returning the sentinel". It compares each declared symbol, field, enum value and size check with the header the compiler wrote, and refuses an unknown export. A JavaScript wrapper can always throw, so the stop is needed only where a caller was promised that a call cannot fail.
  - **Variants.** Accept any C header and treat the trap check as a producer fact, which serves every C producer. Add a Blood adapter that reads the code on the calling thread before the result is delivered. Stay with Rust and take only the convention that zero is never a success for exports returning a status.
  - **Objection.** The language breaks its own source before 1.0 and its security policy says its ownership checker "still accepts some unsafe programs". No current caller needs it.
  - **Proves it.** A trap planted after entry must reach the caller as an outcome-unknown error on Bun, Node and Deno, never as a value, with the next call on that thread unaffected. Closes on the ruling, or when a caller with a Blood library appears.
