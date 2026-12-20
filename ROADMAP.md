# Roadmap

## Maintainer requirements

Follow the [HLD](HLD.md). Bring reusable Rust ↔ JS behavior into one library. Fully replace `ts-rs` and cover each supported runtime's FFI, starting with Bun. Minimize what callers must install, write and expose while preserving automatic selection, recovery and cleanup.

The deliveries and order below are proposals. Only the maintainer can change [caller guarantees](HLD.md#what-callers-get), risk or cost, authorize [conditional work](#conditional-work), select final names or approve publication and deployment. No consumer edits are granted here.

## First usable results

Start with [metadata and the conversion and batch bridge](#typescript-factories) in TS. In Rust, [carrier values](#rust-carrier-values) and [command declarations](#rust--replace-ts-rs-without-changing-the-wire) share type mappings. [Exact writes](#rust--copy-a-complete-reply-or-write-nothing) need neither. Run independent work in parallel. Enable only the requested outputs.

For each result, use an outside client with [installed artifacts](docs/boundary.md#package-adoption) under working names. Preserve existing imports. Try crate-generated TS before requiring a separate package. Edits: manifests, guides and packaging.

For Rust, install dependencies first in an isolated registry. Alias the crate. Enable derive and export separately where used. Keep the default `no_std` core free of host, parser and macro dependencies. Edits: Rust workspace and manifests.

Start [TS](#typescript-adoption) or [Rust adoption](#rust-adoption) as soon as its installed result and permission allow. Neither adoption nor full parity blocks another delivery.

Apply [verification](docs/boundary.md#verification) to the promised behavior. For native calls check the [target and protocol](docs/compatibility.md#proposed-operation-model), [reads](docs/compatibility.md#which-values-can-be-read), [progress](docs/compatibility.md#ownership-and-progress) and [host restrictions](#host-parity) through cleanup and next use. Compare [exposure](docs/boundary.md#release-exposure) and [whole-call cost](docs/measurements.md#avoidable-work) against the incumbent and equivalent smaller answers.

### TypeScript factories

Wrap existing methods with the [installed factory](docs/boundary.md#opening-a-binding). Supply constructor facts and application constraints on paths, freshness, routes and lifetimes. Remove retry, caching and rollback decisions from client setup as well as calls. Preserve [compatible uses](README.md#when-fallback-is-safe) of both helpers. Edits: binding factories, installed clients and packaging.

Use the [same error](docs/measurements.md#construction-and-generated-bindings) after clean refusal and after a write. Only refusal allows fallback. Fail validation and release together. Require both causes and no retry through a parent or cache, even on a fixed route. Check [actual entries](docs/boundary.md#selection-and-recovery-checks) with a working alternate.

- [ ] **Read metadata through an installed sync factory.** Import without loading. In fixed Bun and selectable builds distinguish known, unknown and unavailable. Block reentrant acquisition. Reenter from a warning and reuse the published binding without closing it.
  - Withhold the single-key reader and the matrix reader in turn. Neither [incomplete binding](docs/measurements.md#construction-and-generated-bindings) may enter the cache as ready. An unrelated export must be dispensable.
  - Withhold the common file. Require zero loader entries. Restore it. The same process must retain the failure and a fresh process must succeed.
- [ ] **Convert an identifier and evaluate a batch synchronously after async open.** Use existing methods. Match both results to one transport label on preferred, recovered and forced opens. Force unavailable FFI without addon entry.
  - Keep conversion working but break the [batch protocol](docs/measurements.md#binding-identity). Reject that candidate before handoff. Carry a binding with a throwing `then` through construction and forwarding. Require zero getter reads and one transfer or release.
  - Close one bridge twice. Release only what it owns, once. Require no further entries through it and continued use of its sibling. Withhold both files before first use, then restore one. A new open in the same process must recover.

Apply [waiter and cycle checks](docs/boundary.md#selection-and-recovery-checks) only where async opens [share an acquisition](docs/boundary.md#execution-and-lifetime).

### Rust carrier values

- [ ] **Decode file carriers with the installed derive.** Generate Rust values in declaration order and TS membership without declaration export. Check [renames and skips](docs/compatibility.md#rust-to-typescript) against actual Rust reads and writes. Accept an input alias in Rust and reject that same spelling as Rust output. Reject ambiguous identity where required and unsupported payloads. Edits: derive, value export and clients.
  - Drop one variant from both generated lists. Serialize it directly and require the decoder comparison to fail. If the list is public, try to corrupt membership from JS.

### Rust — replace `ts-rs` without changing the wire

- [ ] **Exchange commands and frames with the installed trait and derive.** Generate only the requested [wire definitions](docs/compatibility.md#rust-to-typescript) and their dependencies in memory. Compile the declarations alone. Send [reversed then ordered ranges](docs/measurements.md#ordered-commands) over the existing wire. Consume the Rust rejection and completion in TS. Require unchanged declarations when a sibling enables Serde. Edits: Rust trait, derive, declaration graph and installed clients.

### Rust — copy a complete reply or write nothing

- [ ] **Write payload and cursor with one [installed exact copy](docs/boundary.md#validate-the-final-write).** Use unequal lengths. Reject short or excess space for either before changing either destination. Retry the same pair successfully. Repeat with one empty output. Build allocation-free under `no_std` without default features. Preserve legacy prefix writes. Edits: core crate and installed Rust clients.

## Send a command from JS

- [ ] **Send a typed command through the installed binding.** Reuse the [Rust wire definitions](docs/compatibility.md#shared-types-in-installed-calls) with an existing producer. Keep conversion out of the call site. Build with and without standalone declarations. Rename one input and check the nondefault value in Rust. Edits: operation mappings, generator and installed client.
  - [Separate rejection from delivery failure](docs/compatibility.md#who-rejects-a-call). Send a reversed range then an ordered one through the binding. Require the original error frame and the next completion. Damage a frame after execution. Require delivery failure without a second submission.
  - [Queue two commands, cancellation and a poll](docs/boundary.md#ordered-operations) on one session. Fail conversion of the first, change the second before its turn and hold its reply. Check the value read, entry order and terminal frame. A second session must progress independently.

## Rust declaration compatibility

Extend [standalone declarations](#rust--replace-ts-rs-without-changing-the-wire) without waiting for any callable binding.

- [ ] Give published and source clients the remaining [trait, attribute and integration mappings](docs/compatibility.md#rust-to-typescript) through the installed crate without `ts-rs`. Check each client separately. Mix manual and derived types in both directions. Distinguish omitted, null, invalid and present fields. Check integers beyond JS precision against original bytes. Require exact recovery where promised. Edits: Rust traits, derives and feature integrations.
  - Compile growing generics and distinct overrides. Import two same-named types with incompatible fields from different packages. Reverse root order. Both must still resolve and reject swapped values. A public name collision or requested inline cycle fails before writes. An unrelated cycle cannot block export.
- [ ] Extend the [declaration graph](docs/compatibility.md#rust-to-typescript) across in-memory, manual and test-driven exports. Vary environment and programmatic overrides independently. Compare declarations, paths, imports, formatting and failures with the corresponding original client. Edits: Rust export API, freshness checks and compatibility clients.
  - Export one root without deleting a sibling. Compare clean and incremental trees after rename and successive deletions. Detect a root missing from both via client imports. Reject competing writers and edits under an old banner without touching files.

## Generate calls that return bytes

Generate call, host tables and Rust checks from [one operation](docs/compatibility.md#proposed-operation-model) with the installed generator. Use [async open](#typescript-factories) for conversion and batches. Other calls can use existing writers independently.

Cross-build with a macro export toggled. Check loaded symbols and reject changed widths under unchanged names. Reject missing roles and invalid [buffer counts](docs/compatibility.md#buffer-arguments) before entry. Check keys and actual spans at the callee. Include [collection](#typescript--collect-held-replies) only where the producer holds replies.

- [ ] **Convert an identifier directly.** Send a short value after a long one. Require only the encoded prefix at entry. Match strings and invalid input across transports. Reject objects without length reads or coercion. An overrun must leave the batch slot untouched.
- [ ] **Evaluate a batch.** Force [overflow](docs/measurements.md#complete-replies) and compete from another build on the same thread and table, including legacy and alternate transports. Require no competing execution, copy or discard. Distinguish busy from uncertainty. Deliver once and check the next mutation.
- [ ] **Read the last presented frame.** Compare [local and bound snapshots](docs/boundary.md#how-a-call-chooses-its-path). Render, resize, overflow a read and render again. Collect the original cells and dimensions. A new read sees the new frame. Neither read paints.
- [ ] **Read selected text.** Reuse the frame ticket protocol without transferring or painting the frame. Substitute equally long text during overflow. Return the original once, then the replacement. Distinguish empty from failure even if diagnostics fail.
- [ ] **Update state.** Separate logic and text tickets. Preserve [references](docs/boundary.md#verification) and caller fields. Merge equal alias writes. Exclude [unsafe setters](docs/boundary.md#synchronous-utf-8-replies) before dispatch. Reject conflicts and invalid bytes without partial writes. Check the next update advances once.

Edits: producer exports, `rust/crates/native-boundary/examples/ffi.rs`, generator, Rust checks, installed bindings, TS collector and state writeback.

## Batch calls — adapt within the release limits

Start both changes once the [generated batch call](#generate-calls-that-return-bytes) works. Check combined methods when generated conversion is available.

- [ ] **Select per delegated batch.** Prepare [alternatives](docs/boundary.md#binding-and-execution) at async open. Force one without alternate setup. Keep a sufficient first route on second refusal. Unwind on failure. [Vary permission, priority and cost separately](docs/boundary.md#verification) without reopening. Require synchronous dispatch and [one sequence across calls](docs/measurements.md#binding-identity) even without handle arguments. Compare forced calls through close. Edits: generator, loader, installed adapters and close.
  - In a [delegating client](docs/boundary.md#selection-and-recovery-checks) with no fixed transport promise, offer conversion and batches on separate routes. Require both when independent. Reject incomplete coverage and incompatible state owners.
- [ ] **Offer a narrower batch interface.** Compare [combined disclosure](docs/boundary.md#release-exposure) with the option off and on. Reject leaks through other operations or fallback. Report cost and lost routes. Edits: release generator, adapters and benchmarks.

## Services on a shared host

- [ ] **Open two services through the installed sync factory.** Share the [host](docs/measurements.md#shared-dependencies). Refuse one constructor cleanly and use a sibling. Close a fresh service and reuse the borrowed one. Fail handoff after publication and forbid replacement. Check direct factory calls as well as selection. Edits: service construction, handoff and installed clients.

## TypeScript — collect held replies

Generate the [collector](docs/boundary.md#validate-the-final-write) with each protocol's first use. Preserve each ABI. Reject a mismatched collector. Fail allocation before copy and require cleanup. Separately lose the copy result, then test failed decoding after consumption and refill. Never discard the replacement. Isolate uncertain claims. Release nonconsuming receipts once, even on empty success.

Compare direct and retained writes on original storage before reuse. Fuse only if a bad final field still leaves destinations intact and cancellation, result and ownership match. Edits: TS reply handling, generator and installed clients.

### Catalog submission

- [ ] **Resolve the schema through the installed factory.** Share the file check across readers. Refuse the bridge and reach direct FFI. Deny the shared runtime and require zero dependent entries. Fail cleanup on a cache hit and block outer retry. Edits: schema reader, dependency checks and installed client.
- [ ] **Read a catalog through the installed sync factory without a session.** [Discover on A](docs/boundary.md#who-decides-what), refuse cleanly, accept on B and replace with C. Require B's command, decoder and release. Swap only B's [reply codes](docs/measurements.md#construction-and-generated-bindings) on identical `[]`. Failure must never become an empty catalog.
  - Throw from warnings after discovery and first-use setup separately. Require one acceptance, no repeated setup and C available only to new calls.

  Edits: operation generator, submission policy, call ownership and installed client.

### Session collection after sync submission

- [ ] **Open a live session through the installed binding.** Reuse [submission](#catalog-submission) with authority and cancellation. Interrupt [handle transfer](docs/boundary.md#who-cleans-up). Require release of unclaimed handles and use of delivered ones after reply release. Contrast an empty session payload with end of stream. Edits: collector, session binding and handle registration.
  - [Reuse a slot under stale wakes and fail status reads](docs/boundary.md#ownership-and-delivery-checks). Cancel or close during conversion, before receipt and after acceptance. Require zero early entries, stop on the accepting instance and [safe release](docs/boundary.md#closing-with-work-in-flight). A second call on the same executor must finish independently.
  - Exhaust shared bytes and items separately. Refuse known excess before conversion. Cancel while full. Recover capacity only when safe. Expire the deadline on either side of acceptance.
  - Change [argument form](docs/boundary.md#what-survives-a-refusal) after refusal and mutate the source. Require one read and the promised value on retry. Invalidate capture and require no second entry.
- [ ] **Recover an [acknowledged pull](docs/boundary.md#delivery-and-observation) through the installed adapter.** Lose delivery on either side of acknowledgement. Require the first event before acceptance, the second on repeat afterwards. Inspect history and reject a foreign cursor of matching width without advancing. Vary issuer width. Check end, failure and source reads separately. A [late stop](docs/measurements.md#lifecycle-sources) must spare the next read. Edits: cursor mapping, pull and cancellation.

## Stream delivery

Exercise each delivery mode with its first installed caller. Require cancellation under load. A single pull need not support subscriptions or shared completion.

- [ ] **Stream ordered progress through the installed binding.** Read the first published range while later work is held. A [notification alone](docs/measurements.md#async-results-and-cancellation) cannot pass. Drain on single and burst wakes. Wake during disarm without another event. Edits: producer, admission, wake and drain adapters.
  - Offer the last range first under [tight byte and item limits](docs/measurements.md#ordered-delivery). Require delivery in order without cancellation. With spare capacity complete ranges out of order.
  - Signal end before the middle arrives. Require success only after delivery. Lose the middle permanently and require an explicit gap or failure. At [capacity](docs/boundary.md#closing-with-work-in-flight) pause data but allow cancellation, terminal status and [owner death cleanup](docs/boundary.md#who-cleans-up).
- [ ] **Subscribe without a gap.** [Publish during registration](docs/boundary.md#verification). Require the initial revision and updates from one operation. Stall past retention. Allow snapshot recovery for one reader, deny it for another. Preserve ordered gaps and reject a replaced producer's cursor at the same position. Edits: producer, subscriptions and cursors.
- [ ] **Share completion.** Detach one waiter, deliver to the other and wait again. Require one execution and the same result. Use an exclusive handle after reply release. Withdraw its sole recipient before transfer and require one release instead. Edits: completion owner and installed client.

## Foreign calls and callbacks

- [ ] **Bind libraries and the current process** from headers, compiled exports and [runtime declarations](docs/compatibility.md#typed-and-dynamic-calls). On Bun call linked symbols, function pointers and runtime C. Swap tuples between symbols. Require compiler rejection and zero native entries from JS. Mutate the original descriptor after preparation. Require the original callee and result. Edits: signatures, resolution and adapters.
- [ ] **Convert [typed values](docs/compatibility.md#foreign-calls).** Reenter a prepared call. Check separate storage, exact integers, narrow returns, wide text and aggregates at the callee. Edits: target layouts and marshalling.
- [ ] **Bind memory to its allocation.** Check [borrow expiry and native errors](docs/compatibility.md#binding-identity), out parameters, copies and live views. Accept adjacent slices on direct and worker calls. Reject out-of-bounds ranges and forbidden overlap before entry. Require the matching allocator and one release under reentry and close. Edits: memory owners and host adapters.

### Callbacks

A foreign library or a Rust producer can introduce [native calls to JS](docs/boundary.md#native-calls-to-js) independently of full host coverage.

- [ ] **Deliver notifications and return answers to native code.** Check direct and worker callbacks under reentry. Reject waits that block their own reply. Distinguish zero from throws and invalid returns. Require a defined failure response or refuse before entry.
  - Close during registration and return. Fail registration after publication. Cancel during invocation. Keep unrelated registrations live. Exercise borrowed memory inside the callback. Unload only after native entry stops, invocations return and borrows end.

  Edits: callback registration, worker dispatch and completion.

## Call JS from Rust

- [ ] **Consume a typed JS answer in Rust.** Generate the [callback](#callbacks) and declarations from one Rust type, separately and together. Check argument inference against Rust writes and the returned value against Rust reads. Change the [same input field](docs/compatibility.md#shared-types-in-installed-calls) as in the forward call. Require its new name on the callback reply alone. Edits: generator, declarations, signatures, callback adapters and installed client.
- [ ] **Deliver concurrent requests.** Saturate bytes and items separately. Cancel one. Require cleanup without queue space, no premature reuse and delivery to the other. Recycle a slot before a stale reply. Check owner death. Edits: request ownership, dispatch and completion.

## Host parity

Load each target's packaged binary on its first call, including Windows and Linux x64. Check recovery with host permissions restricted. Edits: package targets and loaders.

Cover each supported runtime's full FFI. Use [`ffi-rs` examples](docs/compatibility.md#foreign-calls) to find missed cases. Check callbacks, direct and offloaded calls, effects, errors and cleanup. Count only [equivalent results](docs/compatibility.md#proof-of-coverage). Report losses and refusals separately. Edits: host adapters and installed clients.

- [ ] **Bun.** Extend the [installed calls](#foreign-calls-and-callbacks) across Bun's interface. Check view lengths at the callee. Exercise runtime C, then disable compilation and verify recovery or explicit refusal.
- [ ] **Node.js.** Check callback liveness, memory access and executable-memory restrictions.
- [ ] **Other runtimes.** Check each host separately. On Deno vary FFI and addon permissions independently and check structs and callbacks.

## TypeScript adoption

Only switch authorized installations. [Migrate](docs/boundary.md#package-adoption) connected imports, callbacks and refusal tests together. Stop on uncertain rollback before writing. Regenerate embedded copies and run rebuilt clients before switching. Edits: migration tooling and builds.

### Independent async installation

- [ ] **Switch the bridge to the installed async factory.** Replace retry and positional errors with route history. Repeat [both methods through close](#typescript-factories) on the ordinary bridge. Keep native dependencies out of the public client.
  - Prefer FFI on Bun and Node-API on Node and Deno. Remove the preferred file, then both. Require alternate delivery, then both causes. Restore in-process and check [fresh open](docs/measurements.md#binding-identity).
  - Fail ABI validation. Pending or failed cleanup blocks fallback. Keep both causes under one route.

  Edits: factory inputs, manifests, bridge loader and clients.

### Sync installation

Check outer retries through the schema reader and service factory even when only the loader changes. Switch affected callers together if a mixed client can retry after failed cleanup, misread a result or lose ownership.

- [ ] **Repair development export validation independently of migration.** Derive readiness from the required binding interface. Omit each required member, including inherited ones, from an otherwise valid export set. Require rejection before caching. Keep the intact case working and preserve freshness checks. Edits: development guard, binding contract and loader checks.
- [ ] **Switch the sync loader.** Delete local retries and positional route labels. Break reporting and check [all three metadata answers](docs/measurements.md#runtime-permissions). Repeat the missing file check with a stale binary. Edits: dependencies, loaders, caches and callers.

  - **Production.** Type-check and run fixed Bun FFI against the production binary. Exclude selector code, types and development loaders. Keep product decisions in Rust. Interrupt handoff and require one release.
  - **Development.** Load alternates lazily. Try Bun FFI then Node-API on Bun, Node-API then Node FFI on Node. Reenter from lookup and warnings. Reject async cleanup even [through widened types](docs/measurements.md#loader-type-checks) or JS. Preserve late rejection without retry.
- [ ] **Switch the service factories.** Replace local retry. Reject promises and repeat [shared and fresh ownership checks](#services-on-a-shared-host) through both direct and selected constructors. Edits: derived factory type, services and callers.
- [ ] **Switch the schema reader.** Replace the prerequisite callback. Repeat [schema recovery](#catalog-submission) through the consumer. Malformed checks and failed cleanup on reads or first use must stop selection. Edits: schema producer, reader and binding.
- [ ] **Switch the [session adapter](#session-collection-after-sync-submission).** Delete local retries, receipt loops and duplicate release decisions. Repeat [catalog](#catalog-submission), handoff and acknowledged pulls through ordinary calls.
  - **Dispatch.** Vary [receiver](docs/compatibility.md#binding-identity) version, command, status and cursor width separately on reopen and both switches. Include macro exports. Change only the previous entry's owner. Require zero unrelated table access through shutdown.
  - **Workers.** Require [delivery then natural exit](docs/measurements.md#session-handoff) for a lone pending direct read. Terminate another worker. Verify its key expires and a sibling stays usable.

  Edits: binding, session adapter, native registration and tests.

### Generated operations

- [ ] Switch command dispatch to the [installed typed call](#send-a-command-from-js). Remove local wire conversion. Repeat ordering, rejection and damaged replies across old and new endpoints. Preserve the public result. Edits: command adapter, generated client and callers.
- [ ] Replace conversion and batch wrappers as their [installed calls](#generate-calls-that-return-bytes) work. Remove local status, length and cleanup rules. Reject an injected conversion overrun. Collect a real batch overflow once and check the next batch. Edits: bridge adapters and clients.
- [ ] Switch frame, selection and update independently where they can share the same owner safely. Remove local ticket handling. Repeat snapshot, selection and alias checks through the ordinary calls. Edits: adapters, generated bindings and writeback.

## Rust adoption

Switch authorized consumers independently as each installed crate feature works.

### Carrier values

- [ ] Replace the handwritten Rust list and both TS membership checks with the installed derive outside the [old union tree](docs/compatibility.md#rust-to-typescript). Preserve selector order. Check both inclusions against the existing union. Exercise catalog and payload decoders with serialized variants, unknowns and invalid fields. Edits: enum, decoders, types and clients.

### Exact writers

Edits: adopting writers, manifests and caller tests.

- [ ] **Use the installed exact writer for receipts.** Refuse atomically, retry on the same receipt and release separately even on empty success.
- [ ] **Replace the batch writer's length check and copy.** Refuse spare capacity without consumption. Collect exactly or discard on the issuing thread.
- [ ] **Replace the copy shared by text and logic.** Reject stale tickets and wrong lengths. Copy or discard without disturbing the other slot.

### Declarations

- [ ] Replace each authorized client's `ts-rs` exports one connected set at a time, including commands and frames. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: dependencies, imports, generated files and build checks.

## Final package names

- [ ] **Prepare names for the artifacts that need publication.** Check the relevant registries before name selection. Only after approval rebuild and repeat the installed calls under final names, including macros and generated imports. Edits: package names and references.

## Conditional work

Neither proposal blocks installed calls. Only an explicit maintainer ruling activates its work.

- **Handwritten loaders.** Expose [distinct sync and async callbacks](docs/boundary.md#handwritten-loader-callbacks). Reject bare, duplicate and foreign outcomes. Compare with generated factories. Require zero loader entries on missing exports. Edits: `src/open.ts`, declarations, installed clients and guide.
- **Wasm.** Generate [batch calls in both directions](docs/compatibility.md#wasm-bindings). Exercise native alone, Wasm alone and both. Grow memory during reentry. Deny imports before instantiation and trap after a write. Require correct ownership, no replay and no Wasm code in native-only builds. Edits: generator, adapter and installed client.
