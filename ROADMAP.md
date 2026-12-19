# Roadmap

Define each [typed operation](HLD.md) once. Applications set permissions and allowed effects. Move [shared decisions](docs/boundary.md#state-and-lifetime) into the [installed packages](docs/boundary.md#package-adoption). Delete the caller's copy. Detect a bypass on the ordinary call even when fallback gives the right answer.

**Proposed order.** Take the first eligible delivery per package. A hold blocks only that integration. Follow [runtime priority](HLD.md) and compare [exposure and cost](docs/measurements.md#release-exposure) from the first binding. Final names, publication and deployment require separate approval.

## TypeScript first delivery — open a usable binding or explain the failure

Edits: `src/open.ts`, tests, file and process loaders, factories, schema reader, manifest, build inputs, `scripts/pack-local.ts` and consumer dependencies.

Install the local archive in each caller. Require `native-boundary/open` to resolve with all imported modules and types. Exercise conversion, metadata, factories and schema reads on Bun and Node.js. Disable the preferred route, then all routes. Check recovery, exhaustion, zero forbidden opens and the next call.

- [ ] Migrate both helpers, loaders and refusal tests to [explicit outcomes](docs/boundary.md#opening-a-binding). Stop on uncertain acquisition or failed cleanup, even after a successful schema read. Preserve both causes. Recover only from clean refusal. Keep independent factories and direct reads usable.
- [ ] Derive caller diagnostics from recorded checks and loader entries. Distinguish blocked routes, failed checks and failed opens with identical or nested causes. [Interrupt warnings](docs/boundary.md#verification) after recovery. Deliver the binding without reopening it or inspecting thrown values.
- [ ] Reject bare returns in typed loaders and pending promises at synchronous entry from JS or broad types. Close during opening. Require the acquiring adapter to release a late binding once. Keep direct factory calls and synchronous calls after asynchronous open usable.

## Rust first delivery — copy a complete reply or write nothing

- [ ] Edits: crate and batch, ticket and receipt writers. Replace duplicate checks with the installed [allocation-free exact copy](docs/boundary.md#validate-the-final-write) under `no_std`. Reject an invalid cursor before either write. Keep the reply available. Preserve empty successes, legacy prefix writes and each producer's release rules.

## TypeScript — accept work once and deliver the complete answer

- [ ] Edits: TS selection and session adapter. Replace the local [submission loop](docs/boundary.md#when-another-attempt-is-safe). After a successful schema read, recover from explicit refusal. Never retry after cancellation, a throwing invocation or an invalid receipt. Collect and release through the accepting owner. Deliver the last pending read, then let the worker exit.
- [ ] Edits: TS reply handling, exports and adapters. Share collection and cleanup. Interrupt allocation, copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Check for one execution, exact bytes on success and all required releases. Preserve both causes if cleanup also fails. Verify buffer reuse, competing opens and the next operation.

## Rust — generate TypeScript from wire types

- [ ] Edits: Rust derive, file carrier enum and catalog decoder. Derive ordered Rust members and wire values. Replace the decoder's list. Verify the values against the existing union until [its writer changes](docs/compatibility.md#rust-to-typescript), then derive the union from them. Accept every serialized member. Reject unknowns and invalid fields. Type-only imports must load no runtime code.
- [ ] Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), protocol exports and freshness checks. Generate commands and frames. Replace banner checks with a clean file comparison. Compile required imports separately so matching trees cannot hide missing exports. Exchange real messages in isolated and combined builds.

## Both packages — generate callable bindings for existing users

Use the shared open, copy and collection rules. A batch or frame needs no session submission loop or full `ts-rs` replacement.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, batch and frame bindings and schema reader. Generate host tables and Rust checks from [target signatures](docs/compatibility.md#foreign-calls). Generate typed calls from the [operation and its protocol](docs/compatibility.md#one-owner-per-fact).

- [ ] Generate valid symbol keys and map arguments and results separately, including Deno pointers. Reject unsupported results before writing files. Import the module and check each factory's returned table for own keys, including raw Rust identifiers and `__proto__`.
- [ ] Replace handwritten length conversions. Check sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles. Replace the binary at the same path and require rejection of stale descriptors.
- [ ] Replace handwritten batch and frame calls. Run a generated batch through both installed packages. Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). Collect the original bytes once without replay. Read a frame without repainting.
- [ ] Edits: generator and binding adapters. Generate [automatic selection](docs/boundary.md#how-a-call-chooses-its-path) for batch calls. Omit unused routes from single-path builds. Test [adaptation with both paths available](docs/boundary.md#verification), then lose a prerequisite. Compare dispatch, recovery and [total work](docs/measurements.md#avoidable-work) with forced calls.
- [ ] Edits: release generator, adapters and binding benchmarks. Offer a narrower native interface for the same typed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on, including fallback. Report the cost and any lost routes.

## Independent coverage

Extend each working installed call independently. Require a [coverage result](docs/compatibility.md#proof-of-coverage) for each promised capability, even when the generator emits nothing.

### Foreign calls in [runtime order](HLD.md)

- [ ] Edits: signature generation, runtime descriptors and adapters. Read a directory through compiled and runtime declarations without Rust source. Exercise one-shot and prepared calls, invalidated entries, early close, missing symbols and bad arguments.
- [ ] Edits: target layouts, marshalling and memory owners. Deliver aggregates, out parameters and borrowed storage. Require matching layout, live mutations and exactly one release under reentry and close.
- [ ] Edits: callbacks, worker dispatch and completion. Support notifications, callbacks with synchronous results and [asynchronous Rust requests to JS](docs/boundary.md#execution-and-lifetime). Bound queues. Test reentry, interruption, late replies and owner death. Check native error state on the calling thread for direct and worker calls.
- [ ] Edits: stream producer, wake and drain adapters. Deliver the first usable result before completion where promised. Pause the reader at capacity. Require bounded queues, cancellation while full and [cleanup on owner death](docs/boundary.md#who-cleans-up).
- [ ] Edits: package targets and loaders. Exercise each claimed platform including Windows and Linux x64, Deno permissions for FFI and addons independently, and actual Wasm imports and exports. Require every promised recovery.

### Replace ts-rs

- [ ] Edits: Rust traits, derives and integrations. Compile [published and source clients](docs/compatibility.md#rust-to-typescript) separately. Mix manual and derived types, check each feature and verify both wire directions.
- [ ] Edits: export settings and migration tooling. Reproduce package imports, recursive roots and deterministic shared files. Reject conflicting writers without partial output.
- [ ] Edits: client dependencies, imports, generated files and build checks. Migrate each permitted client. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately.
