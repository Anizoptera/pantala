# Roadmap

[Define each operation once](HLD.md). Generate typed calls from JavaScript to native code and back, including libraries without Rust source. Independently replace `ts-rs` with standalone TypeScript declarations from the same Rust types. Type-only clients need no runtime dependency.

Applications set permissions, allowed effects and acceptable losses. Producers define what happened and who owns each resource. Bind each [generated call](docs/compatibility.md#proposed-operation-model) to its loaded instance. Keep accepted work there through release. Replace local [selection, retry and cleanup](docs/boundary.md#state-and-lifetime) with [installed package calls](docs/boundary.md#package-adoption). Publication and deployment need [separate approval](HLD.md).

**Proposed order.** Take the first ready delivery in each package. A hold blocks only the affected integration.

- **TypeScript.** Stop fallback after [failed cleanup or uncertain effects](docs/measurements.md#construction-and-generated-bindings). A second open can leak a resource or repeat a write. Upgrade the sync loader and session schema together, then session submission and collection. The async bridge upgrades independently.
- **Rust.** Start with exact copy. One check protects both receipt outputs. Wire type generation can proceed without loader or binding changes.
- **Both.** Generate batch and frame calls before expanding host coverage. They replace handwritten conversions and collection in two callers. Reuse compatible writers. Batch selection and release options depend only on the installed batch call.

**For each delivery**, test installed artifacts outside the checkout. Verify which code ran. A fallback can hide a missing package. Test migration and both upgrade orders for API changes. Run [required clients](docs/compatibility.md#proof-of-coverage) in [host priority order](HLD.md). Missing output or safe refusal cannot count as support. Check errors for effects, uncertainty and safe next steps.

**From the first binding**, omit unused host code. Compare [exposure and cost](docs/measurements.md#release-exposure) for the same answer. Target 10× to 100× by [removing work](docs/measurements.md#avoidable-work). Count crossings, conversions and copies through delivery and cleanup. Include startup, stalls and retained memory.

## TypeScript — open a usable binding or explain the failure

Use one [selector](docs/boundary.md#opening-a-binding) for both loaders. Reuse route validation. Record each step before calling out. With the same error, recover after explicit clean refusal and stop on a throw. Reject a promise from a sync loader. Interrupt each step through handoff. Require one release per unclaimed acquisition. Stop on failed release and report uncertain cleanup.

Automate migration of imports, callbacks, derived types and refusal tests. Retire only the replaced export. Rebuild embedded clients. Incompatible pairs must fail before loader entry.

Exercise each installed loader with [a write followed by a startup trap](docs/measurements.md#wasm-ownership-and-initialization). Require the changed byte, the original failure and zero alternate opens. This tests recovery without committing to [Wasm generation](docs/compatibility.md#wasm-bindings).

- [ ] Migrate metadata, service factories and schema reads to installed `acquireBinding`. Let the library decide whether a failed open permits fallback. After failed cleanup at startup or first use, require **zero alternate opens or submissions**, including on cache hits. Keep both causes through nested opens.
  - [Refuse synchronous reentry](docs/boundary.md#verification) into the same pending open. Publish before warning so reentry from the reporter gets the binding. Neither case may start another open.
  - Replace the dependency callback with shared observations. Reject malformed checks. Preserve independent factories and direct schema access after clean bridge refusal. Block both FFI paths after runtime denial.
  - Edits: `src/open.ts`, tests, manifest, build inputs, `scripts/pack-local.ts`, consumer dependencies, loaders, factories, caches, schema reader and first-use setup.
- [ ] Ship the session schema change with `acquireBinding`. Replace detached lookup with preparation by name on the [binding that runs the operation](docs/compatibility.md#foreign-calls). Include target-specific macro exports. Keep each receipt with its decoder across replacement. A stale decoder can turn failure into an empty catalog.
  - On reopen and fallback in both directions, vary version, command and [reply codes](docs/measurements.md#construction-and-generated-bindings) separately. Require zero incompatible submissions. Check the command received. Distinguish an empty catalog from failure with identical bytes.
  - Verify attempt history and delivery through the first catalog request. With clean refusal and an eligible alternate, require recovery in that call.
  - Edits: schema producer, reader, dynamic binding and session adapter.

- [ ] Migrate the development bridge to installed `acquireBindingAsync`. Keep the application's transport preference and synchronous conversion and batch calls. Use the library's retry decision and route history instead of labeling errors by position.
  - Fail ABI validation and close together. Require both causes under one route and no second open. Verify [handoff](docs/boundary.md#package-adoption). A forced route must never fall back.
  - After clean refusal, convert through the alternate. Restore access and require the [preferred route](docs/measurements.md#binding-identity) on the next open.
  - Edits: `src/open.ts`, tests, package files, bridge dependency and loader.

## Rust — copy a complete reply or write nothing

Ship [allocation-free exact copy](docs/boundary.md#validate-the-final-write) with the first ready writer. Prefer receipts because they exercise two outputs. Test without default features and build under `no_std`. Preserve legacy prefix writes.

- [ ] Replace the receipt writer's local validation and copies with one installed crate call for payload and cursor. Reject either bad length without changing either buffer. Copy the same receipt successfully. Verify empty success and separate release.
- [ ] Replace the batch writer's length check and copy with the installed crate. Refuse spare capacity without consuming the reply. Verify exact collection and discard from the issuing thread.
- [ ] Replace the exact-length check and copy in the ticket writer shared by text and logic with the installed crate. Refuse a stale ticket and a wrong length. Copy or discard the current reply without disturbing the other slot.

Edits: Rust crate, tests, each adopting writer and its manifest.

## Session calls — use the right object and never replay accepted work

- [ ] After safe sync opens and schema verification, replace the session adapter's retry loop with [installed submission policy](docs/boundary.md#when-another-attempt-is-safe).
  - Keep the owner with [every handle argument](docs/boundary.md#handle-arguments) from creation through shutdown. With identical schemas and keys, recover after explicit refusal on shared state. Require zero submissions to unrelated tables. Include a stream and its previous entry.
  - Stop on cancellation, thrown invocation or invalid receipt. Collect and release through the accepting owner. Deliver the last pending read before worker exit. Verify shutdown and reference release separately.
  - Edits: TS selection, session adapter, handle creation and native table registration.
- [ ] Once submission identifies the accepting binding, replace the session adapter's receipt loop with the [installed collector](docs/boundary.md#validate-the-final-write). Interrupt copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Release the reply and any unclaimed handle once. Preserve both failures if cleanup fails. Use a delivered handle after reply release. Edits: TS collector, session adapter and handle registration.

## Both packages — generate batch and frame calls

Generate host tables, Rust checks and typed calls from the [operation model](docs/compatibility.md#proposed-operation-model). Check [keys and mappings](docs/compatibility.md#foreign-calls). Verify sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles.

Use [one private collector](docs/boundary.md#validate-the-final-write) with each producer's exact-copy protocol. Existing compatible writers need no ABI change. Interrupt allocation, copy and decoding. For each caller verify its discard result, release, both causes on cleanup failure, buffer reuse, competing opens and the next operation.

- [ ] Replace the handwritten batch call, length conversions and collection through both installed packages. Share opening across selectable routes. Keep [one state owner across batches](docs/boundary.md#handle-arguments). Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). Deliver the original bytes without replay.
- [ ] Replace handwritten frame calls, length conversions and collection through both installed packages. Keep fixed calls direct. Change the frame during overflow. Deliver the original bytes without repainting.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, TS reply handling, adapters and bindings.

## Rust — generate TypeScript from wire types

- [ ] Generate the Rust file carrier list in declaration order and the catalog decoder's membership check from the same enum. Use the installed derive. Match the [existing union](docs/compatibility.md#rust-to-typescript) until its dependency graph moves. Accept every serialized member. Reject unknowns and invalid fields. Edits: derive, file carrier enum and decoder.
- [ ] Replace `ts-rs` for commands and frames with the installed trait and derive from one dependency. Exchange real messages in isolated and combined builds. Type-only imports must load no runtime code.
  - Generate package imports, recursive declarations and deterministic shared files. Reject conflicting writers before writing. Compare shipped files with a clean build and compile independently required imports.
  - Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), export settings, protocol exports, migration tooling and freshness checks.
- [ ] Cover the [published and source clients](docs/compatibility.md#rust-to-typescript) separately without `ts-rs`. Mix manual and derived types. Check each integration and both wire directions. Edits: Rust traits, derives and feature integrations.
- [ ] Replace each permitted client's `ts-rs` exports with the installed generator one connected set at a time. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: client dependencies, imports, generated files and build checks.

## Batch calls — adapt within the release limits

- [ ] Move [selection](docs/boundary.md#how-a-call-chooses-its-path) into the installed batch call. With two eligible routes to the same table, reverse and restore the application's required priority. Respect it in both orders.
  - [Rank only delegated choices](docs/boundary.md#verification). Switch where measured input or resource costs reverse the ranking. Keep a consistent winner. Test loss of a prerequisite separately.
  - With separate tables, require [one sequence across calls](docs/measurements.md#binding-identity) even without handle arguments. Stop if neither route reaches the original state.
  - Compare dispatch, recovery and [total work](docs/measurements.md#avoidable-work) with forced calls. Omit unused routes from single-path builds. Edits: generator and binding adapters.
- [ ] Offer a narrower native interface for the same installed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on. Reject builds where another operation or fallback exposes a withheld detail. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Foreign calls and callbacks

Reuse target signatures without requiring Rust source. Start with Bun, then Node.js, then other runtimes. For each host, run [the required calls](docs/compatibility.md#proof-of-coverage) through installed bindings. Report missing or refused cases separately. The examples below cannot establish full coverage of [`ffi-rs` and host APIs](docs/compatibility.md#foreign-calls).

- [ ] Read a directory through installed bindings from header, compiled and runtime declarations. Exercise one-shot and prepared calls, invalidated entries, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
- [ ] Support aggregates, out parameters and borrowed storage. Verify layout, visible mutations and exactly one release under reentry and close. Edits: target layouts, marshalling and memory owners.
- [ ] Support notifications, callbacks with synchronous results and [asynchronous Rust requests to JS](docs/boundary.md#execution-and-lifetime). Bound queued bytes and items. Match each reply to its live request under reentry, interruption, late replies and owner death. Check native error state on the calling thread for direct and worker calls. Edits: callbacks, worker dispatch and completion.
- [ ] Deliver the first usable result before completion where promised. Pause the reader at capacity. Require bounded queues, cancellation while full and [cleanup on owner death](docs/boundary.md#who-cleans-up). Edits: stream producer, wake and drain adapters.
- [ ] Package and load the matching binary per target ABI, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Require every promised recovery. Edits: package targets and loaders.
