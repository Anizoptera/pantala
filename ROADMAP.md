# Roadmap

## Maintainer requirements

Follow the [HLD](HLD.md). Define each operation once. Generate standalone TypeScript declarations from Rust to replace `ts-rs`. Generate callable bindings independently, reusing the Rust types when present. Support calls in both directions and foreign libraries without Rust source. Share loading, recovery and release.

The order below is proposed. Only the maintainer can change [caller guarantees](HLD.md#what-callers-get), risk or cost, authorize [conditional work](#conditional-work), select final names or approve publication and deployment. No consumer edits are granted here.

## First usable packages

Start these in parallel. Arrows show dependencies within each group.

| Start | What it unlocks |
|---|---|
| [TS factories](#typescript-factories) around existing methods | Sync open → [catalog](#catalog-submission) → [session](#session-collection-after-sync-submission). Async open → [conversion and batch](#both-packages--generate-calls-that-return-bytes). Neither open waits for the other. Include [stream delivery](#stream-delivery) with the first streaming call. |
| [Rust crate](#crate-packaging) | Core → [exact writes](#rust--copy-a-complete-reply-or-write-nothing). Wire mappings → carrier values and [standalone declarations](#rust--replace-ts-rs-without-changing-the-wire) independently. With TS generation → [typed commands](#both-packages--send-a-command-from-js). |
| [Bun directory read](#bun-directory-read) | Exercise foreign signatures, borrowed memory and cleanup without Rust. Share TS packaging with factories. |

For each usable result, install its [distribution archive](docs/boundary.md#package-adoption) outside the checkout under the working name. Exercise the call without workspace paths or build tools at runtime. Edits: manifests, guides, migration and packaging.

Start [TS](#typescript-adoption) or [Rust adoption](#rust-adoption) as soon as its installed call and permission allow. Neither adoption nor full parity blocks another package.

For each delivery, use [required calls](docs/compatibility.md#proof-of-coverage) to select [operation facts](docs/compatibility.md#proposed-operation-model). Reject mixed targets, [unguarded reads](docs/compatibility.md#which-values-can-be-read) and [cycles that reset their budget](docs/compatibility.md#ownership-and-progress). Apply [shared checks](docs/boundary.md#verification) through cleanup and next use. Compare [exposure](docs/boundary.md#release-exposure) and [whole-call cost](docs/measurements.md#avoidable-work) against the incumbent and equivalent smaller answers.

With each target's first call load its packaged binary, including Windows and Linux x64. Check recovery under [host restrictions](#host-parity). Edits: package targets and loaders.

### TypeScript factories

Use the first installed factory to replace unsafe retry. Preserve [compatible uses](README.md#when-fallback-is-safe) of both helpers. Keep [injected failures](docs/measurements.md#construction-and-generated-bindings) separate from ordinary triggers.

#### Shared factory build

Generate [acquisition through release](docs/boundary.md#opening-a-binding) around existing methods. Use an outside client that supplies constructor facts and policy without a retry loop. Resolve fixed choices at build time. Acquire each shared prerequisite once across branches. Revoke one route during discovery. Require no entry there until restored and preserve independent eligible alternatives.

Exercise the [retry limits](README.md#when-fallback-is-safe) below in each affected factory. Keep a working alternate except when testing exhaustion. A fixed route must report the same outcome to its parent.

- **Initialization.** Use the same error after a clean refusal and after a write. Only refusal permits recovery.
- **Rollback.** Fail validation and then release. Keep both causes and forbid retry even through a parent or cache.
- **Prerequisite.** Hold both causes fixed. Block the alternate, then enter and fail it. Require one open, then two.
- **Async handoff.** Interrupt transfer of a binding with a throwing `then`. Require zero getter reads, one transfer or release and no retry during cleanup.

[Pack](docs/boundary.md#package-adoption) once per input set. Remove the selector from the archive, then separately from output. Selectable generation must fail without writes, then import must fail before entry. Fixed factories still work. Restore and check recovery.

Edits: generator, private selector, route validation in `src/open.ts`, package and build configuration, `scripts/pack-local.ts` and installed clients.

- [ ] **Read metadata through an installed sync factory.** In fixed Bun and selectable builds distinguish known, unknown and unavailable. Block reentrant acquisition. Reuse the published result from a warning. Close once.
- [ ] **Convert an identifier synchronously after installed async open.** Use preferred and recovered bindings. Reverse [waiter order](docs/boundary.md#verification). Check independent retry rights and one late release. Share one prerequisite between independent opens. Reject [self-waits and mutual waits](docs/boundary.md#execution-and-lifetime) without cancellation, another open or loss of unrelated waiters.

### Crate packaging

Install [dependencies first](docs/boundary.md#package-adoption) in an isolated registry. Alias the dependency in an outside client. Enable derive and export separately. Keep the default `no_std` core free of host, parser and macro dependencies. Edits: workspace, manifests and packaging.

- [ ] **Decode file carriers with the installed derive.** Generate ordered Rust values and TS membership from one enum without declaration export. Check [wire names](docs/compatibility.md#rust-to-typescript) against serialization and decoding after renames and skips. Accept aliases for one variant. Reject ambiguous identity where required and unsupported payloads. Edits: derive, value export and clients.

### Bun directory read

- [ ] **Read a directory through the installed [Bun binding](docs/compatibility.md#binding-identity).** Exercise one-shot and prepared calls without Rust source. Offload blocking reads. Capture the native error on that thread before conversion or close. Distinguish end and failure on identical nulls. Retain close errors. Verify owned names and inodes after advance and close. Close on early exit or cancellation. Reject expired borrows, missing symbols and bad arguments before native use. Edits: signatures, descriptors and adapters.

### Rust — copy a complete reply or write nothing

- [ ] **Write payload and cursor with one [installed exact copy](docs/boundary.md#validate-the-final-write).** Start with two outputs to expose partial writes. Reject either bad length before changing either destination. Retry successfully. Build allocation-free under `no_std` without default features. Preserve legacy prefix writes. Edits: core crate and installed Rust clients.

### Rust — replace `ts-rs` without changing the wire

- [ ] **Exchange commands and frames with the installed trait and derive.** Share [wire mappings](docs/compatibility.md#rust-to-typescript) with carrier values. Keep type-only imports runtime-free. Require identical declarations when a sibling enables Serde.
  - Compile growing generics and distinct overrides. An unrelated inline cycle fails only when requested, before writes.
  - Compare clean and incremental trees after rename and successive deletions. Detect a root missing from both. Reject competing writers and edits under an old banner without touching files.

  Edits: declaration graph, exporter, installed clients and freshness checks.

## Rust declaration compatibility

Extend [standalone declarations](#rust--replace-ts-rs-without-changing-the-wire) without waiting for any callable binding.

- [ ] Give published and source clients the remaining [trait, attribute and integration mappings](docs/compatibility.md#rust-to-typescript) through the installed crate without `ts-rs`. Check each client separately. Mix manual and derived types in both directions. Distinguish omitted, null, invalid and present fields. Check integers beyond JS precision against original bytes. Require exact recovery where promised. Edits: Rust traits, derives and feature integrations.
- [ ] Replace in-memory, manual and test-driven exports with the installed crate's [declaration graph](docs/compatibility.md#rust-to-typescript). Vary environment and programmatic overrides independently. Compare declarations, paths, imports, formatting and failures with the corresponding original client. Edits: Rust export API and compatibility clients.

## Both packages — send a command from JS

- [ ] **Send a typed command and receive frames through the installed binding.** Use the [Rust wire definitions](docs/compatibility.md#shared-types-in-installed-calls) and an existing producer. Keep JSON text and host conversions out of the call site. Build without standalone declarations, then with them. Change one input name and check the nondefault value in Rust. Reject a malformed frame after one execution. Edits: operation mappings, generator and installed client.

## TypeScript — collect held replies

Generate the [collector](docs/boundary.md#validate-the-final-write) with the first call needing each held-reply protocol. Preserve each ABI. Reject a mismatched collector. Interrupt allocation, copy and decoding. Refill a consumed slot before decoding fails. Require no discard of its replacement. Release nonconsuming receipts once, even on empty success. Isolate uncertain claims.

Compare direct and retained writes on original storage before reuse. Fuse only if a bad final field still leaves destinations intact and cancellation, result and ownership match. Edits: TS reply handling, generator and installed clients.

### Catalog submission

- [ ] **Read a catalog through the installed sync factory without a session.** [Discover on A](docs/boundary.md#who-decides-what), refuse cleanly, accept on B and replace with C. Require B's command, decoder and release. Swap only B's [reply codes](docs/measurements.md#construction-and-generated-bindings) on identical `[]`. Failure must never become an empty catalog.
  - Throw from warnings after discovery and first-use setup separately. Require one acceptance, no repeated setup and C available only to new calls.

  Edits: operation generator, submission policy, call ownership and installed client.

### Session collection after sync submission

- [ ] **Open a live session through the installed binding.** Add authority and cancellation to [submission](#catalog-submission). Interrupt [handle transfer](docs/boundary.md#who-cleans-up). Require release of unclaimed handles and use of delivered ones after reply release. Contrast an empty session payload with end of stream. Edits: collector, session binding and handle registration.
  - [Interrupt wakes](docs/boundary.md#verification), reuse the slot and repeat stale completions. Fail status reads. Check recipients and releases without replay.
  - Cancel or close during conversion, before receipt and after acceptance. Require zero early entries, stop on the accepting instance and [release after shutdown and last use](docs/boundary.md#closing-with-work-in-flight) in either order. Include failed shutdown and reentry.
  - [Stop one call on a shared executor](docs/boundary.md#verification). Start a second call on either side of the stop request. Require the promised stop, the second result in full and both releases.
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

## Both packages — generate calls that return bytes

Generate call, host tables and Rust checks from [one operation](docs/compatibility.md#proposed-operation-model) through both installed packages. Use [async open](#typescript-factories) for conversion and batches. Other calls can use existing writers independently.

Cross-build with a macro export toggled. Check loaded symbols and reject changed widths under unchanged names. Check [keys, views and sizes](docs/compatibility.md#foreign-calls) at the callee. Reject missing roles and wrong counts before entry. [Collect](#typescript--collect-held-replies) only held replies.

- [ ] **Convert an identifier directly.** Match strings and invalid input across transports. Reject objects without length reads or coercion. An overrun must leave the batch slot untouched.
- [ ] **Evaluate a batch.** Force [overflow](docs/measurements.md#complete-replies) and compete from another build on the same thread and table, including legacy and alternate transports. Require no competing execution, copy or discard. Distinguish busy from uncertainty. Deliver once and check the next mutation.
- [ ] **Read and render frames directly.** Compare [local and bound snapshots](docs/boundary.md#how-a-call-chooses-its-path). Resize, overflow and present again. Keep the original cells and dimensions through collection without repainting. A new read sees the new frame.
- [ ] **Read selected text.** Reuse the frame ticket protocol without transferring or painting the frame. Substitute equally long text during overflow. Return the original once, then the replacement. Distinguish empty from failure even if diagnostics fail.
- [ ] **Update state.** Separate logic and text tickets. Preserve [references](docs/boundary.md#verification) and caller fields. Merge equal alias writes. Exclude [unsafe setters](docs/boundary.md#synchronous-utf-8-replies) before dispatch. Reject conflicts and invalid bytes without partial writes. Check the next update advances once.

Edits: producer exports, `rust/crates/native-boundary/examples/ffi.rs`, generator, Rust checks, installed bindings, TS collector and state writeback.

## Batch calls — adapt within the release limits

Both changes depend only on the installed batch call.

- [ ] **Select per delegated batch.** Prepare [alternatives](docs/boundary.md#binding-and-execution) at async open. Force one without alternate setup. Keep a sufficient first route on second refusal. Unwind on failure. [Vary permission, priority and cost separately](docs/boundary.md#verification) without reopening. Require synchronous dispatch and [one sequence across calls](docs/measurements.md#binding-identity) even without handle arguments. Compare forced calls through close. Edits: generator, loader, installed adapters and close.
- [ ] **Offer a narrower batch interface.** Compare [combined disclosure](docs/boundary.md#release-exposure) with the option off and on. Reject leaks through other operations or fallback. Report cost and lost routes. Edits: release generator, adapters and benchmarks.

## Foreign calls and callbacks

- [ ] **Bind libraries and the current process** from headers, compiled exports and [runtime declarations](docs/compatibility.md#typed-and-dynamic-calls). On Bun call linked symbols, function pointers and runtime C. Swap tuples between symbols. Require compiler rejection and zero native entries from JS. Mutate the original descriptor after preparation. Require the original callee and result. Edits: signatures, resolution and adapters.
- [ ] **Convert [typed values](docs/compatibility.md#foreign-calls).** Reenter a prepared call. Check separate storage, exact integers, narrow returns, wide text and aggregates at the callee. Edits: target layouts and marshalling.
- [ ] **Bind memory to its allocation.** Extend the directory borrow to out parameters, copies and live views. Check bounds on direct and worker access. Require the matching allocator and one release under reentry and close. Edits: memory owners and host adapters.

### Callbacks

A foreign library or a Rust producer can introduce [native calls to JS](docs/boundary.md#native-calls-to-js) independently of full host coverage.

- [ ] **Deliver notifications and return answers to native code.** Check direct and worker callbacks under reentry. Reject waits that block their own reply. Distinguish zero from throws and invalid returns. Require a defined failure response or refuse before entry.
  - Close during registration and return. Fail registration after publication. Cancel during invocation. Keep unrelated registrations live. Exercise borrowed memory inside the callback. Unload only after native entry stops, invocations return and borrows end.

  Edits: callback registration, worker dispatch and completion.

## Both packages — call JS from Rust

- [ ] **Consume a typed JS answer in Rust.** Generate the [callback](#callbacks) and declarations from one Rust type, separately and together. Check argument inference against Rust writes and the returned value against Rust reads. Change the [same input field](docs/compatibility.md#shared-types-in-installed-calls) as in the forward call. Require its new name on the callback reply alone. Edits: generator, declarations, signatures, callback adapters and installed client.
- [ ] **Deliver concurrent requests.** Saturate bytes and items separately. Cancel one. Require cleanup without queue space, no premature reuse and delivery to the other. Recycle a slot before a stale reply. Check owner death. Edits: request ownership, dispatch and completion.

## Host parity

Extend the installed [foreign calls](docs/compatibility.md#foreign-calls) without Rust source. Include callbacks, direct and offloaded calls, effects, errors and cleanup. Count only [equivalent results](docs/compatibility.md#proof-of-coverage). Report losses and refusals separately. Edits: foreign adapters and installed clients.

- [ ] **Bun.** Complete the host and `ffi-rs` operations beyond the [installed examples](#foreign-calls-and-callbacks).
- [ ] **Node.js.** Cover Node's full interface and `ffi-rs` operations. Check callback liveness, memory access and executable-memory restrictions.
- [ ] **Other runtimes.** Deliver each host's full interface and `ffi-rs` operations separately. On Deno vary FFI and addon permissions independently and check structs and callbacks.

## TypeScript adoption

Only switch authorized installations. [Migrate](docs/boundary.md#package-adoption) connected imports, callbacks and refusal tests together. Stop on uncertain rollback before writing. Regenerate embedded copies and run rebuilt clients before switching. Edits: migration tooling and builds.

### Independent async installation

- [ ] **Switch the bridge to the installed async factory.** Replace retry and positional errors with route history. Keep conversion and batches synchronous and native dependencies out of the public client.
  - Prefer FFI on Bun and Node-API on Node and Deno. Remove the preferred file, then both. Require alternate delivery, then both causes. Restore in-process and check [fresh open](docs/measurements.md#binding-identity).
  - Match both methods to labels on automatic, recovered and forced opens. Force unavailable FFI without addon entry. Close and require zero entries.
  - Fail ABI validation. Pending or failed cleanup blocks fallback. Keep both causes under one route.

  Edits: factory inputs, manifests, bridge loader and clients.

### Sync installation

Switch both groups together if a mixed client can retry after failed cleanup or lose ownership. Check outer retries through the schema reader and the service factory even when only the loader changes.

- [ ] **Switch the sync loader and service factories to the installed factory.** Delete local retries and positional route labels. Preserve direct factory calls. Edits: dependencies, loaders, derived factory type, caches and callers.

  - **Production.** Type-check and run fixed Bun FFI against the production binary. Exclude selector code, types and development loaders. Keep product decisions in Rust. Interrupt handoff and require one release.
  - **Development.** Load alternates lazily. Try Bun FFI then Node-API on Bun, Node-API then Node FFI on Node. Reenter from lookup and warnings. Reject async cleanup even [through widened types](docs/measurements.md#loader-type-checks) or JS. Preserve late rejection without retry.
  - **Metadata and services.** Reject promises. Break reporting and check [all three answers](docs/measurements.md#runtime-permissions). A stale common file blocks both loaders until restored in a fresh process. [Share the host](docs/measurements.md#shared-dependencies), never fresh owners. Refuse one factory and try its sibling. Fail handoff after publication and forbid replacement.
- [ ] **Switch the schema reader and [session adapter](#session-collection-after-sync-submission) to installed calls.** Delete local retries, receipt loops and duplicate release decisions. Repeat [catalog](#catalog-submission), handoff and acknowledged pulls through ordinary calls.
  - **Schema.** Replace the prerequisite callback. Malformed checks stop. Bridge refusal preserves direct FFI. Runtime denial blocks both FFI paths. Fail cleanup on reads and first use, including cache hits.
  - **Dispatch.** Vary [receiver](docs/compatibility.md#binding-identity) version, command, status and cursor width separately on reopen and both switches. Include macro exports. Change only the previous entry's owner. Require zero unrelated table access through shutdown.
  - **Workers.** Require [delivery then natural exit](docs/measurements.md#session-handoff) for a lone pending direct read. Terminate another worker. Verify its key expires and a sibling stays usable.

  Edits: schema producer and reader, binding, session adapter, native registration and tests.

### Generated operations

- [ ] Switch command dispatch to the [installed typed call](#both-packages--send-a-command-from-js). Remove local wire conversion. Preserve queue order and the public result. Cross old and new endpoints. Edits: command adapter, generated client and callers.
- [ ] Replace conversion and batch wrappers as their [installed calls](#both-packages--generate-calls-that-return-bytes) work. Remove local status, length and cleanup rules. Reject an injected conversion overrun. Collect a real batch overflow once and check the next batch. Edits: bridge adapters and clients.
- [ ] Switch frame, selection and update independently where they can share the same owner safely. Remove local ticket handling. Repeat snapshot, selection and alias checks through the ordinary calls. Edits: adapters, generated bindings and writeback.

## Rust adoption

Switch authorized consumers independently as each installed crate feature works.

### Carrier values

- [ ] Replace catalog and payload membership checks with the installed derive outside the [old union tree](docs/compatibility.md#rust-to-typescript). Reject unknowns, invalid fields and input-only aliases. Check both inclusions. Omit a member from both TS outputs and require serialization to expose it. Edits: enum, decoders, types and clients.

### Exact writers

Edits: adopting writers, manifests and caller tests.

- [ ] **Use the installed exact writer for receipts.** Refuse atomically, retry on the same receipt and release separately even on empty success.
- [ ] **Replace the batch writer's length check and copy.** Refuse spare capacity without consumption. Collect exactly or discard on the issuing thread.
- [ ] **Replace the copy shared by text and logic.** Reject stale tickets and wrong lengths. Copy or discard without disturbing the other slot.

### Declarations

- [ ] Replace each authorized client's `ts-rs` exports one connected set at a time, including commands and frames. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: dependencies, imports, generated files and build checks.

## Final package names

- [ ] **Prepare final names separately.** Check both registries before name selection. Only after approval rebuild and repeat the installed calls under final names, including macros and generated imports. Edits: package names and references.

## Conditional work

Neither proposal blocks installed calls. Only an explicit maintainer ruling activates its work.

- **Handwritten loaders.** Expose [distinct sync and async callbacks](docs/boundary.md#handwritten-loader-callbacks). Reject bare, duplicate and foreign outcomes. Compare with generated factories. Require zero loader entries on missing exports. Edits: `src/open.ts`, declarations, installed clients and guide.
- **Wasm.** Generate [batch calls in both directions](docs/compatibility.md#wasm-bindings). Exercise native alone, Wasm alone and both. Grow memory during reentry. Deny imports before instantiation and trap after a write. Require correct ownership, no replay and no Wasm code in native-only builds. Edits: generator, adapter and installed client.
