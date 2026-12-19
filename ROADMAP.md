# Roadmap

Define each [typed operation](HLD.md) once. Applications set permissions and allowed effects. Move [shared decisions](docs/boundary.md#state-and-lifetime) into the [installed packages](docs/boundary.md#package-adoption) and delete each caller's copy. Verify the normal call uses the package. Fallback can hide a bypass.

**Proposed order.** Start TypeScript and Rust independently. Take the first eligible task for each package. A hold blocks only that integration. Follow the [runtime priorities and approval limits](HLD.md). Compare [exposure and cost](docs/measurements.md#release-exposure) from the first binding.

## TypeScript — open a usable binding or explain the failure

Edits: `src/open.ts`, tests, file and process loaders, factories, schema reader, manifest, build inputs, `scripts/pack-local.ts` and consumer dependencies.

Install the local archive in each caller. Resolve `native-boundary/open` and all its imports and types. Run conversion, metadata, factories and schema reads on Bun and Node.js. Disable the preferred route, then all routes. Verify recovery, failure when no route works, zero forbidden opens and the next call.

- [ ] Migrate both helpers, loaders and refusal tests to [explicit outcomes](docs/boundary.md#opening-a-binding). Retry only after clean refusal. Stop if acquisition is uncertain or cleanup fails, even after a successful schema read. Keep both causes. Preserve independent factories and direct reads.
- [ ] Reject typed loaders that return a binding directly. Reject promises at synchronous open even from JS or broad types. Close during open and verify the adapter releases a late binding once. Preserve direct factory calls and synchronous calls after async open.
- [ ] Report checks and loader entries separately. Distinguish blocked routes, failed checks and failed opens even with identical or nested causes. [Make a warning throw](docs/boundary.md#verification) after recovery. Deliver the binding without inspecting thrown values or reopening it.

## Rust — copy a complete reply or write nothing

- [ ] Replace duplicate checks with the installed crate's [allocation-free exact copy](docs/boundary.md#validate-the-final-write) under `no_std`. Reject an invalid cursor before writing either cursor or reply. Keep the reply available on failure. Preserve empty successes, legacy prefix writes and each producer's release rules. Edits: crate and batch, ticket and receipt writers.

## TypeScript — accept work once and deliver the complete answer

- [ ] Replace the local [submission loop](docs/boundary.md#when-another-attempt-is-safe). Recover from explicit refusal even after a successful schema read. Never retry if the call was cancelled, invocation threw or the receipt was invalid. Collect and release through the accepting owner. Deliver the last pending read before worker exit. Edits: TS selection and session adapter.
- [ ] Share collection and cleanup. Interrupt allocation, copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Require one execution, exact bytes on success and all releases. Keep both causes if cleanup also fails. Verify buffer reuse, competing opens and the next operation. Edits: TS reply handling, exports and adapters.

## Rust — generate TypeScript from wire types

- [ ] Replace the decoder's list with ordered Rust members and their wire values. Check the values against the current union until [its writer changes](docs/compatibility.md#rust-to-typescript), then derive the union from them. Accept every serialized member. Reject unknowns and invalid fields. Type-only imports must load no runtime code. Edits: Rust derive, file carrier enum and catalog decoder.
- [ ] Generate commands and frames. Compare shipped files with a clean build instead of checking banners. Compile required imports separately because both builds can omit the same export. Exchange real messages in isolated and combined builds. Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), protocol exports and freshness checks.

## Both packages — generate callable bindings for existing users

Batch and frame calls require shared opening, copying and collection. Do not wait for session submission or full `ts-rs` replacement.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, batch and frame bindings and schema reader. Generate host tables and Rust checks from [target signatures](docs/compatibility.md#foreign-calls). Generate typed calls from the [operation and its protocol](docs/compatibility.md#one-owner-per-fact).

- [ ] Generate valid symbol keys and map arguments and results separately, including Deno pointers. Reject unsupported results before writing files. Import the module and check each factory's returned table for own keys, including raw Rust identifiers and `__proto__`.
- [ ] Replace handwritten length conversions. Check sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles. Replace the binary at the same path and require rejection of stale descriptors.
- [ ] Replace handwritten batch and frame calls. Run a generated batch through both installed packages. Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). Collect the original bytes once without replay. Read a frame without repainting.
- [ ] Generate [automatic selection](docs/boundary.md#how-a-call-chooses-its-path) for batch calls. Omit unused routes from single-path builds. Test [adaptation with both paths available](docs/boundary.md#verification), then remove a prerequisite. Compare dispatch, recovery and [total work](docs/measurements.md#avoidable-work) with forced calls. Edits: generator and binding adapters.
- [ ] Offer a narrower native interface for the same typed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on, including fallback. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Independent coverage

Extend each call as soon as it works from the installed package. Require a [coverage result](docs/compatibility.md#proof-of-coverage) for each promised capability, even when the generator emits nothing.

### Foreign calls in [runtime order](HLD.md)

- [ ] Read a directory without Rust source using both compiled and runtime declarations. Exercise one-shot and prepared calls, invalidated entries, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
- [ ] Support aggregates, out parameters and borrowed storage. Verify layout, visible mutations and exactly one release under reentry and close. Edits: target layouts, marshalling and memory owners.
- [ ] Support notifications, callbacks with synchronous results and [asynchronous Rust requests to JS](docs/boundary.md#execution-and-lifetime). Bound queues. Test reentry, interruption, late replies and owner death. Check native error state on the calling thread for direct and worker calls. Edits: callbacks, worker dispatch and completion.
- [ ] Deliver the first usable result before completion where promised. Pause the reader at capacity. Require bounded queues, cancellation while full and [cleanup on owner death](docs/boundary.md#who-cleans-up). Edits: stream producer, wake and drain adapters.
- [ ] Exercise each claimed platform, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Run actual Wasm imports and exports. Require every promised recovery. Edits: package targets and loaders.

### Replace ts-rs

- [ ] Compile [published and source clients](docs/compatibility.md#rust-to-typescript) separately. Mix manual and derived types, check each feature and verify both wire directions. Edits: Rust traits, derives and integrations.
- [ ] Reproduce package imports, recursive roots and deterministic shared files. Reject conflicting writers without partial output. Edits: export settings and migration tooling.
- [ ] Migrate each permitted client. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: client dependencies, imports, generated files and build checks.
