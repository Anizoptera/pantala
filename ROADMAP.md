# Roadmap

Define each [typed operation](HLD.md) once. Applications set permissions and allowed effects. Move [shared decisions](docs/boundary.md#state-and-lifetime) into the [installed packages](docs/boundary.md#package-adoption). Start with an ordinary call. If its checks pass with the package bypassed, they cannot prove adoption. Compare [exposure and cost](docs/measurements.md#release-exposure) together.

Take the first eligible item. A hold blocks only that integration. Rust and TypeScript can deliver independently. Final names, publication and deployment require separate approval.

## 1. Open a usable binding or explain why it failed

Edits: `src/open.ts`, tests, file and process loaders, factories and schema reader. Use [explicit outcomes](docs/boundary.md#opening-a-binding) in both helpers, their callers and the tests for clean refusal.

- [ ] Stop if acquisition is uncertain or rollback fails. Preserve both causes. Only a clean refusal permits fallback. Keep other factories and direct schema reads eligible when their dependencies still work.
- [ ] Record attempts at loader entry. Replace labels inferred from error order. Distinguish a blocked route, a failed check and a failed open even with identical or nested causes. Report recovery without invoking error accessors.
- [ ] Reject promises returned to the synchronous helper from JS or broadly typed loaders. Release each late binding once. Keep synchronous calls usable after an asynchronous open.
- [ ] Edits: manifest, build inputs, `scripts/pack-local.ts` and dependencies. Install `native-boundary/open` with all imported modules and types. Run conversion, metadata, factories and schema reads on Bun and Node.js. Disable the preferred route, then all routes. Check recovery, exhaustion, zero forbidden opens and the next call.

## 2. Accept work once and deliver the complete answer

Submission and copying can ship independently.

- [ ] Edits: TS selection and session adapter. Replace the local [submission loop](docs/boundary.md#when-another-attempt-is-safe). After a successful schema read, recover from explicit refusal. Never retry after cancellation or an invalid receipt. Collect and release through the binding that accepted the work.
- [ ] Edits: Rust crate and producer exports. Share [allocation-free exact copy](docs/boundary.md#validate-the-final-write) under `no_std` across batch, ticket and receipt writers. An invalid cursor must leave both destinations unchanged and the reply available. Preserve empty successes and legacy prefix writes.
- [ ] Edits: TS reply handling, exports and adapters. Share collection and cleanup. Interrupt allocation, copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Check for one execution, exact bytes on success and all required releases. Preserve both causes if cleanup also fails. Verify buffer reuse, competing opens and the next operation.

## 3. Generate callable bindings for existing users

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, batch and frame bindings and schema reader. Derive host tables, TS calls and Rust checks from [one signature](docs/compatibility.md#foreign-calls).

- [ ] Run generated batch and frame calls. Import the module and check the returned symbol table's own keys for Rust raw identifiers and `__proto__`. Map arguments and results separately, including Deno pointers. Reject unsupported results before writing files.
- [ ] Replace handwritten length conversions. Check sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles. Replace the binary at the same path and require rejection of stale descriptors.
- [ ] Edits: generator and binding adapters. Generate [automatic selection](docs/boundary.md#how-a-call-chooses-its-path) for batch calls. Omit unused routes from single-path builds. Change one prerequisite. Compare the chosen route, [total work](docs/measurements.md#avoidable-work) and recovery with forced calls.

## 4. Generate TypeScript from Rust wire types

- [ ] Edits: Rust derive, file carrier enum and catalog decoder. Derive Rust membership, wire values and the TS union from the enum. Delete the decoder's list. Accept every serialized member, reject unknowns and emit no runtime imports for type-only clients.
- [ ] Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), protocol exports and freshness checks. Generate commands and frames. Replace banner checks with a clean file comparison. Compile required imports separately so matching trees cannot hide missing exports. Exchange real messages in isolated and combined builds.

## Independent coverage

Extend each working installed call independently. Apply the [coverage checks](docs/compatibility.md#proof-of-coverage) to each increment.

### Foreign calls in [runtime order](HLD.md)

- [ ] Edits: signature generation, runtime descriptors and adapters. Read a directory through compiled and runtime declarations without Rust source. Exercise one-shot and prepared calls, invalidated entries, early close, missing symbols and bad arguments.
- [ ] Edits: target layouts, marshalling and memory owners. Deliver aggregates, out parameters and borrowed storage. Require matching layout, live mutations and exactly one release under reentry and close.
- [ ] Edits: callbacks, worker dispatch and completion. Support notifications and callbacks that must return a result synchronously. Bound queues, interrupt active calls and drain safely on owner death. Check native error state on the calling thread for direct and worker calls.
- [ ] Edits: package targets and loaders. Exercise each claimed platform including Windows and Linux x64, Deno permissions for FFI and addons independently, and actual Wasm imports and exports. Require every promised recovery.

### Replace ts-rs

- [ ] Edits: Rust traits, derives and integrations. Compile [published and source clients](docs/compatibility.md#rust-to-typescript) separately. Mix manual and derived types, check each feature and verify both wire directions.
- [ ] Edits: export settings and migration tooling. Reproduce package imports, recursive roots and deterministic shared files. Reject conflicting writers without partial output.
- [ ] Edits: client dependencies, imports, generated files and build checks. Migrate each permitted client. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately.

### Optional reduction in exposure

- [ ] Edits: release generator, adapters and binding benchmarks. Offer a narrower native interface for the same typed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on, including fallback. Report the cost and any lost routes.
