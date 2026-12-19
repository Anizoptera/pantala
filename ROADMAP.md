# Roadmap

[Replace `ts-rs`](HLD.md) with a Rust generator for standalone TypeScript declarations. Type-only clients need no runtime dependency. Support typed calls from JavaScript to native code and back, including libraries without Rust source.

Generate each call from [one operation definition](docs/compatibility.md#proposed-operation-model). Applications set permissions, allowed effects and acceptable losses. Producers define what each result means. Move [selection, retry and cleanup](docs/boundary.md#state-and-lifetime) into the [installed packages](docs/boundary.md#package-adoption). Delete each caller's copy. Verify which code ran. A fallback can hide a missing package.

**Proposed order.** Take the first ready delivery in each package. A hold blocks only the affected integration.

- **TypeScript.** Stop retries after [failed cleanup](docs/measurements.md#construction-and-generated-bindings) or uncertain effects first. A second open can hide a live resource or repeat a write. Migrate the shared sync installation together. The async bridge upgrades independently. Bind session commands and replies to the accepting instance before sharing retries. A stale decoder can turn failure into an empty catalog.
- **Rust.** Start with exact copy. One check protects both receipt outputs from partial writes. Type generation is independent. Neither requires a loader upgrade.
- **Both.** Generate native calls without waiting for a `ts-rs` migration. Reuse compatible writers. Batch selection and release options depend on the installed batch call alone. Check [Wasm bindings](docs/compatibility.md#wasm-bindings) alongside that call. Native delivery stays independent of Wasm.

**For each delivery**, test installed artifacts outside the checkout. For API changes, test migration and both upgrade orders. Run [required clients](docs/compatibility.md#proof-of-coverage) in [host priority order](HLD.md). Missing output or safe refusal cannot count as support. Check errors for effects, uncertainty and safe next steps. Respect [approval limits](HLD.md).

**From the first binding**, omit unused host code. Compare [exposure and cost](docs/measurements.md#release-exposure) for the same answer. Target 10× to 100× by [removing work](docs/measurements.md#avoidable-work). Count crossings, conversions and copies through delivery and cleanup. Include startup, stalls and retained memory.

## TypeScript — open a usable binding or explain the failure

For each [loader](docs/boundary.md#opening-a-binding), capture routes without getters, record outcomes in order and retry only after clean refusal. Automate migration of imports, callbacks, derived types and refusal tests. Flag uncertain cleanup. Retire only the replaced export. Rebuild embedded clients. Incompatible pairs must fail before loader entry.

Exercise each installed loader with [a write followed by a startup trap](docs/measurements.md#wasm-ownership-and-initialization). Require the changed byte, the original failure and zero alternate opens. This needs no generated Wasm binding.

- [ ] Migrate metadata, service factories and schema reads to installed `acquireBinding`. Let the library decide whether a failed open permits fallback. After failed cleanup at startup or first use, require **zero alternate opens or submissions**, including on cache hits. Keep both causes through nested opens.
  - [Refuse synchronous reentry](docs/boundary.md#verification) into the same pending open. Publish before warning so reentry from the reporter gets the binding. Neither case may start another open.
  - Verify attempt history and delivery through the first catalog request. With clean refusal and an eligible alternate, require recovery in that call.
  - Replace the dependency callback with shared observations. Reject malformed checks. Preserve independent factories and direct schema access after clean bridge refusal. Block both FFI paths after runtime denial.
  - Edits: `src/open.ts`, tests, manifest, build inputs, `scripts/pack-local.ts`, consumer dependencies, loaders, factories, caches, schema reader and first-use setup.

- [ ] Migrate the development bridge to installed `acquireBindingAsync`. Keep conversion and batch calls synchronous. Use its retry decision and route history instead of labeling errors by position.
  - Fail ABI validation and close together. Require both causes under one route and no second open. Verify [handoff](docs/boundary.md#package-adoption). A forced route must never fall back.
  - After clean refusal, convert through the alternate. Restore access and require the [preferred route](docs/measurements.md#binding-identity) on the next open.
  - Edits: `src/open.ts`, tests, package files, bridge dependency and loader.

## Session calls — use the right object and never replay accepted work

- [ ] Resolve the catalog operation by name on the installed binding that will run it. Use [its command number and reply decoder](docs/compatibility.md#foreign-calls) instead of reusing the schema from discovery. Include target-specific macro exports.
  - On reopen and fallback in both directions, vary command numbers and [reply codes](docs/measurements.md#construction-and-generated-bindings) separately. Reject incompatible bindings before dispatch. With compatible bindings, distinguish an empty catalog from a failure carrying the same bytes.
  - Edits: schema producer, reader, dynamic binding and session adapter.
- [ ] After safe sync opens and schema verification, replace the session adapter's retry loop with [installed submission policy](docs/boundary.md#when-another-attempt-is-safe).
  - Keep the owner with [every handle argument](docs/boundary.md#handle-arguments) from creation through shutdown. With identical schemas and keys, recover after explicit refusal on shared state. Require zero submissions to unrelated tables. Include a stream and its previous entry.
  - Stop on cancellation, thrown invocation or invalid receipt. Collect and release through the accepting owner. Deliver the last pending read before worker exit. Verify shutdown and reference release separately.
  - Edits: TS selection, session adapter, handle creation and native table registration.
- [ ] Once submission identifies the accepting binding, replace the session adapter's receipt loop with the [installed collector](docs/boundary.md#validate-the-final-write). Interrupt copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Release the reply and any unclaimed handle once. Preserve both failures if cleanup fails. Use a delivered handle after reply release. Edits: TS collector, session adapter and handle registration.

## Rust — copy a complete reply or write nothing

Ship [allocation-free exact copy](docs/boundary.md#validate-the-final-write) with the first ready writer. Prefer receipts because they exercise two outputs. Test without default features and build under `no_std`. Preserve legacy prefix writes.

- [ ] Replace the receipt writer's local validation and copies with one installed crate call for payload and cursor. Reject either bad length without changing either buffer. Copy the same receipt successfully. Verify empty success and separate release.
- [ ] Replace the batch writer's length check and copy with the installed crate. Refuse spare capacity without consuming the reply. Verify exact collection and discard from the issuing thread.
- [ ] Replace the exact-length check and copy in the ticket writer shared by text and logic with the installed crate. Refuse a stale ticket and a wrong length. Copy or discard the current reply without disturbing the other slot.

Edits: Rust crate, tests, each adopting writer and its manifest.

## Rust — generate TypeScript from wire types

- [ ] Replace the catalog decoder's file carrier list with values from the installed Rust derive, in declaration order. Check against the [existing union](docs/compatibility.md#rust-to-typescript) until its whole dependency graph moves. Accept every serialized member. Reject unknowns and invalid fields. Edits: derive, file carrier enum and decoder.
- [ ] Replace `ts-rs` for commands and frames with the installed trait and derive from one dependency. Exchange real messages in isolated and combined builds. Type-only imports must load no runtime code.
  - Generate package imports, recursive declarations and deterministic shared files. Reject conflicting writers before writing. Compare shipped files with a clean build and compile independently required imports.
  - Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), export settings, protocol exports, migration tooling and freshness checks.
- [ ] Cover the [published and source clients](docs/compatibility.md#rust-to-typescript) separately without `ts-rs`. Mix manual and derived types. Check each integration and both wire directions. Edits: Rust traits, derives and feature integrations.
- [ ] Replace each permitted client's `ts-rs` exports with the installed generator one connected set at a time. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: client dependencies, imports, generated files and build checks.

## Both packages — generate batch and frame calls

Generate host tables, Rust checks and typed calls from the [operation model](docs/compatibility.md#proposed-operation-model). Check [keys and mappings](docs/compatibility.md#foreign-calls). Verify sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles.

Use [one private collector](docs/boundary.md#validate-the-final-write) with each producer's exact-copy protocol. Existing compatible writers need no ABI change. Interrupt allocation, copy and decoding. For each caller verify its discard result, release, both causes on cleanup failure, buffer reuse, competing opens and the next operation.

- [ ] Replace the handwritten batch call, length conversions and collection through both installed packages. Share opening across selectable routes. Keep [one state owner across batches](docs/boundary.md#handle-arguments). Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). Deliver the original bytes without replay.
- [ ] Generate native and Wasm bindings from one typed batch operation in an installed test client. Use the [create sequence](docs/measurements.md#binding-identity). Call a real Wasm export and have it notify a host import. Verify [ownership, growth and recovery](docs/boundary.md#verification) and the next ID. Require no Wasm code in the native-only build.
  - This proves generation. Count adoption only when a permitted caller uses it to remove local code or enable a previously unavailable call. Edits: generator, target adapters and installed client fixture.
- [ ] Replace handwritten frame calls, length conversions and collection through both installed packages. Keep fixed calls direct. Change the frame during overflow. Deliver the original bytes without repainting.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, TS reply handling, adapters and bindings.

## Batch calls — adapt within the release limits

- [ ] Replace fixed preference with [automatic selection](docs/boundary.md#how-a-call-chooses-its-path) in the installed batch call. With two eligible routes to the same table, reverse and restore caller priority. Verify [automatic ranking](docs/boundary.md#verification) separately from recovery when a prerequisite fails.
  - With separate tables, require [one sequence across calls](docs/measurements.md#binding-identity) even without handle arguments. Stop if neither route reaches the original state.
  - Compare dispatch, recovery and [total work](docs/measurements.md#avoidable-work) with forced calls. Omit unused routes from single-path builds. Edits: generator and binding adapters.
- [ ] Offer a narrower native interface for the same installed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on. Reject builds where another operation or fallback exposes a withheld detail. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Foreign calls and callbacks

Reuse the target signature model without requiring Rust source. Cover [`ffi-rs` and each host's full interface](docs/compatibility.md#foreign-calls) through installed calls. Start with Bun, then Node.js.

- [ ] Read a directory through installed bindings from header, compiled and runtime declarations. Exercise one-shot and prepared calls, invalidated entries, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
- [ ] Support aggregates, out parameters and borrowed storage. Verify layout, visible mutations and exactly one release under reentry and close. Edits: target layouts, marshalling and memory owners.
- [ ] Support notifications, callbacks with synchronous results and [asynchronous Rust requests to JS](docs/boundary.md#execution-and-lifetime). Bound queues. Test reentry, interruption, late replies and owner death. Check native error state on the calling thread for direct and worker calls. Edits: callbacks, worker dispatch and completion.
- [ ] Deliver the first usable result before completion where promised. Pause the reader at capacity. Require bounded queues, cancellation while full and [cleanup on owner death](docs/boundary.md#who-cleans-up). Edits: stream producer, wake and drain adapters.
- [ ] Package and load the matching binary per target ABI, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Require every promised recovery. Edits: package targets and loaders.
