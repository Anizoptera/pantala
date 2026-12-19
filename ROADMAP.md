# Roadmap

Define each [typed operation](HLD.md) once. Applications set permissions and allowed effects. Move [shared decisions](docs/boundary.md#state-and-lifetime) into the [installed packages](docs/boundary.md#package-adoption) and delete each caller's copy. Verify the normal call uses the package. Fallback can hide a bypass.

**Proposed order.** Start with safe opens in TypeScript and exact copies in Rust. Each removes duplicate checks from live calls. Continue each package as soon as its caller can use it.

- Replace `ts-rs` one connected set of declarations at a time. Type-only clients need no loader.
- Generate batch and frame calls with private reply collection. Session ownership and adaptive dispatch can follow separately. Foreign calls need only the signature model to start.

Skip only integrations on hold. Follow [runtime priorities and approval limits](HLD.md). Check each package outside the checkout, including migration and both upgrade orders. Require a [coverage result](docs/compatibility.md#proof-of-coverage) for each promised capability even if generation emits nothing. Compare [exposure and cost](docs/measurements.md#release-exposure) from the first binding. Ship no unused host code.

## TypeScript — open a usable binding or explain the failure

Edits: `src/open.ts`, tests, file and process loaders, factories, schema reader, manifest, build inputs, `scripts/pack-local.ts` and consumer dependencies.

Deliver these changes together. An [old helper can accept a refusal as success](docs/measurements.md#construction-and-generated-bindings).

- [ ] Give both helpers distinct new exports and [one result per attempt](docs/boundary.md#opening-a-binding). Reject accessor routes without reading them. Retry only on clean refusal. Stop on uncertain acquisition or failed cleanup, even after a successful schema read. Preserve both causes.
- [ ] Keep ownership through handoff. Reject bare bindings in typed loaders and pending returns from synchronous JS or broadly typed loaders. Verify readiness in the adapter. Deliver an async binding without reading its throwing `then` getter. Close during open and release a late binding once.
- [ ] Label blocked routes, failed checks and loader entries separately, even with identical or nested causes. Preserve independent factories and direct schema access after bridge refusal. [Make a warning throw](docs/boundary.md#verification) after recovery. Deliver and reuse the binding without inspecting thrown values or reopening it.
- [ ] Automate migration of imports, callbacks and refusal tests. Flag unproven cleanup. Retire the old exports. Install the archive in both consumers. Verify `native-boundary/open`, its imports and types. Incompatible pairs must fail before loader entry.

Run conversion, metadata, factories and schema reads on Bun, then Node.js. Preserve direct factory calls and synchronous calls after async open. Disable the preferred route, then all routes. Require recovery when permitted, failure on exhaustion, zero forbidden opens and a working next call after restoration.

## Rust — copy a complete reply or write nothing

- [ ] Use the installed crate's [allocation-free exact copy](docs/boundary.md#validate-the-final-write) in batch, ticket and receipt writers. Validate all spans before any write. An invalid cursor must leave both destinations and the claim intact. Preserve empty successes, legacy prefix writes and each producer's release rules. Run crate tests with default features disabled and build under `no_std`. Edits: crate, tests, producer manifests and writers.

## Rust — generate TypeScript from wire types

- [ ] Replace the decoder's list with ordered Rust members and their wire values. Check the values against the current union until [its writer changes](docs/compatibility.md#rust-to-typescript), then derive the union from them. Accept every serialized member. Reject unknowns and invalid fields. Type-only imports must load no runtime code. Edits: Rust derive, file carrier enum and catalog decoder.
- [ ] Generate commands and frames. Compare shipped files with a clean build instead of checking banners. Compile required imports separately because both builds can omit the same export. Exchange real messages in isolated and combined builds. Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), protocol exports and freshness checks.

### Replace ts-rs

- [ ] Expose the trait and derive through one dependency. Compile [published and source clients](docs/compatibility.md#rust-to-typescript) separately. Mix manual and derived types, check each feature and verify both wire directions. Edits: Rust traits, derives and integrations.
- [ ] Reproduce package imports, recursive roots and deterministic shared files. Reject conflicting writers without partial output. Edits: export settings and migration tooling.
- [ ] Migrate each permitted client. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: client dependencies, imports, generated files and build checks.

## Both packages — generate batch and frame calls

Use shared opening where the caller selects a route. Keep fixed bindings direct. Use exact copy and shared collection for retained replies.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, TS reply handling, adapters and bindings.

- [ ] Build the [operation model](docs/compatibility.md#proposed-operation-model) for batch and frame calls. Generate host tables and Rust checks from [target signatures](docs/compatibility.md#foreign-calls). Generate typed calls from argument mappings and the producer protocol.
- [ ] Generate valid symbol keys and map arguments and results separately, including Deno pointers. Reject unsupported results before writing files. Import the module and check each factory's returned table for own keys, including raw Rust identifiers and `__proto__`.
- [ ] Replace handwritten length conversions. Check sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles.
- [ ] Replace both local collectors with [private collection and cleanup](docs/boundary.md#validate-the-final-write). Preserve both discard conventions. Interrupt allocation, copy and decoding. Require one execution, exact bytes on success and all releases. Keep both causes if cleanup also fails. Verify buffer reuse, competing opens and the next operation.
- [ ] Replace handwritten batch and frame calls. Run a generated batch through both installed packages. Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). Collect the original bytes once without replay. Read a frame without repainting.

## Session calls — keep accepted work with its owner

- [ ] Bind the schema reader to the actual instance. Include exports generated by target-specific macros. Replace the binary at the same path between discovery and binding. Reject stale descriptors before dispatch. Edits: schema producer, reader and dynamic binding.
- [ ] Replace the local [submission loop](docs/boundary.md#when-another-attempt-is-safe). Recover from explicit refusal even after a successful schema read. Never retry if the call was cancelled, invocation threw or the receipt was invalid. Collect and release through the accepting owner. Deliver the last pending read before worker exit. Edits: TS selection and session adapter.
- [ ] Apply shared collection to receipts. Interrupt copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Release the reply and any unclaimed handle once. Preserve cleanup failures alongside the original error. Use a delivered handle after reply release. Edits: session adapter and handle registration.

## Batch calls — adapt within the release limits

- [ ] Generate [automatic selection](docs/boundary.md#how-a-call-chooses-its-path) for batch calls. Omit unused routes from single-path builds. Test [adaptation with both paths available](docs/boundary.md#verification), then remove a prerequisite. Compare dispatch, recovery and [total work](docs/measurements.md#avoidable-work) with forced calls. Edits: generator and binding adapters.
- [ ] Offer a narrower native interface for the same typed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on. Reject builds where another operation or fallback exposes a withheld detail. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Foreign calls in [runtime order](HLD.md)

- [ ] Read a directory without Rust source using both compiled and runtime declarations. Exercise one-shot and prepared calls, invalidated entries, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
- [ ] Support aggregates, out parameters and borrowed storage. Verify layout, visible mutations and exactly one release under reentry and close. Edits: target layouts, marshalling and memory owners.
- [ ] Support notifications, callbacks with synchronous results and [asynchronous Rust requests to JS](docs/boundary.md#execution-and-lifetime). Bound queues. Test reentry, interruption, late replies and owner death. Check native error state on the calling thread for direct and worker calls. Edits: callbacks, worker dispatch and completion.
- [ ] Deliver the first usable result before completion where promised. Pause the reader at capacity. Require bounded queues, cancellation while full and [cleanup on owner death](docs/boundary.md#who-cleans-up). Edits: stream producer, wake and drain adapters.
- [ ] Package and load the matching binary per target ABI, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Run actual Wasm imports and exports. Require every promised recovery. Edits: package targets and loaders.
