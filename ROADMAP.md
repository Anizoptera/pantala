# Roadmap

[Define each operation once](HLD.md). Generate one typed call per job, from JavaScript to native code or back, including libraries without Rust source. Independently replace `ts-rs` with standalone TypeScript declarations from the same Rust types. Type-only clients need no runtime dependency.

Applications set permissions, allowed effects and acceptable losses. Producers define outcomes and ownership. The library [chooses a permitted path](docs/boundary.md#how-a-call-chooses-its-path), binds the operation to its instance and [keeps accepted work there through release](docs/boundary.md#state-and-lifetime). Final package names, publication and deployment need [separate approval](HLD.md#who-decides).

**Proposed order.** Take the first ready delivery per package. A hold blocks only the affected integration.

- **TypeScript.** Stop [unsafe retries](docs/measurements.md#construction-and-generated-bindings) through first use. Upgrade the sync callers together. The async bridge can ship independently.
- **Rust.** Generate file carrier values first to remove manual lists in both languages. Share the writers' existing copy checks independently. Neither needs a JS loader.
- **Both.** Replace handwritten batch and frame calls before expanding host coverage. Batch needs the async bridge. Frame needs neither loader migration. Both can reuse existing writers.

**For each delivery**, run the [required clients](docs/compatibility.md#proof-of-coverage) against [installed packages](docs/boundary.md#package-adoption) outside the checkout in [host priority order](HLD.md). Verify what ran and remove the caller's duplicate decisions. Preserve wire behavior. Test automated migration and both upgrade orders for API changes. Check permitted losses, effects, uncertainty and safe next steps.

**From the first binding**, omit unused host code. Compare [exposure](docs/measurements.md#release-exposure) and [work through cleanup](docs/measurements.md#avoidable-work) for the same answer and effects. Check [responsiveness](docs/boundary.md#execution-and-lifetime), cancellation and release separately.

## TypeScript — open a usable binding or explain the failure

Ship one [selector](docs/boundary.md#opening-a-binding) with the first adopting installation. Reuse route validation. Automate migration of imports, callbacks, derived types and refusal tests. Retire only the replaced export. Rebuild embedded clients. Incompatible pairs must fail before loader entry.

For both loaders, [verify recovery and attempt history](docs/boundary.md#verification). Use the same error for a clean refusal and an uncertain failure. Only the refusal permits fallback. A [nested startup write](docs/measurements.md#wasm-ownership-and-initialization) must stop the outer retry. Interrupt [handoff](docs/boundary.md#package-adoption) at each step. Release each unclaimed binding once and stop on failed cleanup.

- [ ] **Sync installation.** Migrate all these calls together to installed `acquireBinding` and shared submission policy. Startup alone misses retries during callback setup.
  - **Metadata.** Cache the pending open before loading. Reject promises and sync reentry. Publish before warning. A throwing or reentrant reporter must preserve the [answer](docs/measurements.md#runtime-permissions) without another open.
  - **Service factories.** Replace dependency callbacks with [shared observations](docs/boundary.md#opening-a-binding). Reject malformed checks. Keep direct calls working and other factories usable after a clean factory refusal.
  - **Schema.** Keep direct FFI after clean bridge refusal. Block both FFI paths after runtime denial. Fail cleanup after successful and failed reads and on first use. Preserve every cause. Require zero alternate opens or submissions, even on cache hits.
  - **Prepare by name on the [dispatch binding](docs/compatibility.md#foreign-calls).** Include target-specific macro exports. On reopen and fallback both ways, vary version, command and [reply codes](docs/measurements.md#construction-and-generated-bindings) separately. Require zero incompatible submissions. Verify the command received and distinguish failure from an empty catalog with identical bytes.
  - **Submission.** Replace the session retry loop with [installed policy](docs/boundary.md#when-another-attempt-is-safe). Trace the first catalog request. Recover in that call after clean refusal with an eligible alternate.
  - Keep [every handle owner](docs/boundary.md#handle-arguments) through shutdown. With identical schemas and keys, change only the owner of a stream's previous entry. Require recovery on shared state after refusal and zero submissions to unrelated tables.
  - **Admission.** Keep the pending call visible [through acceptance or rollback](docs/boundary.md#closing-with-work-in-flight). Close between submission and receipt. Require zero replacement attempts and no early release. Never retry cancellation, thrown invocation or invalid receipt.
  - **Cancellation.** Cancel before the receipt arrives. If accepted, require the [stop to reach the original work](docs/measurements.md#lifecycle-sources) while the read is still pending. Deliver a late stop after replacement and verify the replacement still works.
  - **Settlement.** Replace the binding mid-call. Decode, cancel and release on the accepting owner. Deliver the last pending read before worker exit. Reenter close and finish shutdown and the last use in both orders. Require one safe release, including on shutdown failure.
  - Edits: `src/open.ts`, selection, tests, manifest, build inputs, `scripts/pack-local.ts`, consumer dependencies, loaders, factories, caches, schema producer and reader, dynamic binding, first-use setup, session adapter, handle creation and native table registration.

- [ ] Migrate the development bridge to installed `acquireBindingAsync`. Keep the application's transport preference and synchronous conversion and batch calls. Use the library's retry decision and route history instead of labeling errors by position.
  - Fail ABI validation and close together. Require both causes under one route and no second open. A forced route must never fall back.
  - After clean refusal, convert through the alternate. Restore access and require the [preferred route](docs/measurements.md#binding-identity) on the next open.
  - Edits: `src/open.ts`, tests, package files, bridge dependency and loader.

## TypeScript — collect session replies on the accepting binding

- [ ] Once submission identifies the accepting binding, replace the session adapter's receipt loop with the [installed collector](docs/boundary.md#validate-the-final-write). Interrupt copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Release the reply and any unclaimed handle once. Preserve both failures if cleanup fails. Use a delivered handle after reply release. Edits: TS collector, session adapter and handle registration.
  - Lose an event after releasing the temporary reply. Inspect it separately. Require the [same event](docs/boundary.md#delivery-and-observation) on the next pull until acknowledged. Reject a different stream's cursor without advancing either reader.

## Rust — derive file carrier values once

- [ ] From the file carrier enum, generate the Rust list in declaration order and the TypeScript membership check with the installed derive. Match the [existing union](docs/compatibility.md#rust-to-typescript) without taking over its output file. Accept every serialized member in the catalog and payload decoders. Reject unknowns and invalid fields. Edits: derive, file carrier enum and decoders.

## Rust — copy a complete reply or write nothing

Ship [allocation-free exact copy](docs/boundary.md#validate-the-final-write) with the first ready writer. Prefer receipts because they exercise two outputs. Test without default features and build under `no_std`. Preserve legacy prefix writes.

- [ ] Replace the receipt writer's local validation and copies with one installed crate call for payload and cursor. Reject either bad length without changing either buffer. Copy the same receipt successfully. Verify empty success and separate release.
- [ ] Replace the batch writer's length check and copy with the installed crate. Refuse spare capacity without consuming the reply. Verify exact collection and discard from the issuing thread.
- [ ] Replace the exact-length check and copy in the ticket writer shared by text and logic with the installed crate. Refuse a stale ticket and a wrong length. Copy or discard the current reply without disturbing the other slot.

Edits: Rust crate, tests, each adopting writer and its manifest.

## Rust — replace `ts-rs` without changing the wire

- [ ] Replace `ts-rs` for commands and frames with the installed trait and derive from one dependency. Exchange real messages in isolated and combined builds. Type-only imports must load no runtime code.
  - Generate package imports, recursive declarations and deterministic shared files. Reject conflicting writers before writing. Replace generator banner checks with a clean build comparison and compile independently required imports.
  - Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), export settings, protocol exports, migration tooling and freshness checks.
- [ ] Cover the [published and source clients](docs/compatibility.md#rust-to-typescript) separately without `ts-rs`. Mix manual and derived types. Check each integration and both wire directions. Edits: Rust traits, derives and feature integrations.
- [ ] Replace each permitted client's `ts-rs` exports with the installed generator one connected set at a time. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: client dependencies, imports, generated files and build checks.

## Both packages — generate batch and frame calls

Generate host tables, Rust checks and typed calls from the [operation model](docs/compatibility.md#proposed-operation-model). Check [keys and mappings](docs/compatibility.md#foreign-calls). Verify sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles.

Use [one private collector](docs/boundary.md#validate-the-final-write) with each producer's exact-copy protocol. Existing compatible writers need no ABI change. Interrupt allocation, copy and decoding. For each caller verify its discard result, release, both causes on cleanup failure, buffer reuse, competing opens and the next operation.

- [ ] Replace the handwritten batch call, length conversions and collection through both installed packages. Share opening across selectable routes. Keep [one state owner across batches](docs/boundary.md#handle-arguments). Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). Deliver the original bytes without replay.
- [ ] Replace handwritten frame calls, length conversions and collection through both installed packages. Keep fixed calls direct. Change the frame during overflow. Deliver the original bytes without repainting.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, TS reply handling, adapters and bindings.

## Batch calls — adapt within the release limits

Both changes require only the installed batch call. Neither depends on frame generation.

- [ ] Move [selection](docs/boundary.md#how-a-call-chooses-its-path) into the installed batch call. With two eligible routes to the same table, reverse and restore the application's required priority. Respect it in both orders.
  - [Rank only delegated choices](docs/boundary.md#verification). Switch where measured input or resource costs reverse the ranking. Keep a consistent winner. Test loss of a prerequisite separately.
  - With separate tables, require [one sequence across calls](docs/measurements.md#binding-identity) even without handle arguments. Stop if neither route reaches the original state.
  - Compare dispatch, recovery and [total work](docs/measurements.md#avoidable-work) with forced calls. Omit unused routes from single-path builds. Edits: generator and binding adapters.
- [ ] Offer a narrower native interface for the same installed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on. Reject builds where another operation or fallback exposes a withheld detail. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Foreign calls and callbacks

Cover each [`ffi-rs` operation](docs/compatibility.md#foreign-calls) and [host-specific capability](docs/compatibility.md#proof-of-coverage) without requiring Rust source. Start with Bun, then Node.js, then other runtimes. Count only direct success or equivalent recovery. Report missing and refused calls separately.

- [ ] Package and load the matching binary with the first installed call per target ABI, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Exercise Node's executable-memory restrictions. Require every promised recovery. Edits: package targets and loaders.
- [ ] Bind libraries and the current process from headers, compiled exports and runtime declarations. Include linked symbols, function pointers and runtime C compilation on Bun. Read a directory with one-shot and prepared calls. Check invalidation, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
- [ ] Implement all [value conversions and memory operations](docs/compatibility.md#foreign-calls). Check exact integers, wide text, aggregate layout, slice bounds, out parameters and live mutations at the callee. Verify allocator pairing and one release under reentry and close. Edits: layouts, marshalling and memory owners.
- [ ] Support direct and worker calls, notifications and returning callbacks. Capture native errors on the calling thread. Require a live return path under reentry. Hold a callback past cancellation and require its last access before unload. Edits: callbacks, worker dispatch and completion.
- [ ] Match [asynchronous Rust requests to JS](docs/boundary.md#execution-and-lifetime) with their replies. Share byte and item limits across requests. At capacity, cancel one and deliver its late reply. Require cleanup without waiting for queue space, no early capacity reuse and delivery to the other request. Check owner death separately. Edits: request ownership, dispatch and completion.
- [ ] Deliver the first usable result before completion where promised. Pause the reader at capacity. Require bounded queues, cancellation while full and [cleanup on owner death](docs/boundary.md#who-cleans-up). For subscriptions, [publish during registration and interrupt one reader](docs/boundary.md#verification). Verify ordered delivery or explicit gaps independently of latest-state reads. Edits: stream producer, wake and drain adapters.
