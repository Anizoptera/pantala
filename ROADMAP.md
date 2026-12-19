# Roadmap

Define the boundary once. Deliver each [typed operation](HLD.md) through [installed artifacts](docs/boundary.md#package-adoption). Applications set permissions and domain effects. The library [owns reusable decisions](docs/boundary.md#what-survives-a-decision). Compare [exposure and cost](docs/measurements.md#release-exposure) together.

Take the first eligible delivery. A hold blocks only that integration. Exclude final names, publishing and deployment.

## 1. Open a usable binding or explain why it failed

Edits: `src/open.ts`, tests, file and process loaders, factories and schema reader. Migrate both helpers, callers and clean refusal controls to [explicit outcomes](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation).

- [ ] Stop after failed rollback or uncertain acquisition. Keep both errors. Recover only after clean refusal. Preserve eligible sibling factories and direct reads.
- [ ] Replace positional labels with actual attempts. Distinguish blocked dependencies, failed checks and entered loaders even with identical or nested causes. Report recovery without invoking error accessors.
- [ ] Reject pending synchronous results from JS and widened types. Keep synchronous use after async open. Release late bindings once.
- [ ] Edits: manifest, build inputs, `scripts/pack-local.ts` and dependencies. Install `native-boundary/open` with transitive modules and types. Run conversion, metadata, factories and schema reads on Bun and Node. Disable preferred, then all routes. Require zero forbidden opens and a working next call after recovery.

## 2. Accept work once and deliver the complete answer

Deliver submission and copying independently.

- [ ] Edits: TS selection and session adapter. Replace the local [submission loop](docs/boundary.md#when-another-attempt-is-safe). After schema success, recover from explicit refusal. Require zero retries on cancellation or malformed receipt. Collect and release through the accepting owner.
- [ ] Edits: Rust crate and producer exports. Replace batch, ticket and receipt write checks with [allocation-free exact copy](docs/boundary.md#validate-the-final-write) under `no_std`. Reject a bad cursor before either write. Preserve pending bytes, empty success and legacy prefixes.
- [ ] Edits: TS reply handling, exports and adapters. Share collection and cleanup. Interrupt allocation, copy, decode and [handoff](docs/boundary.md#who-cleans-up). Require one execution, exact bytes, all releases and both causes on cleanup failure. Check reuse, competing opens and the next effect.

## 3. Generate callable bindings for existing users

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, batch and frame bindings and schema reader. Derive host tables, TS calls and Rust checks from [one signature](docs/compatibility.md#foreign-calls).

- [ ] Run generated batch and frame calls. Import raw identifier and `__proto__` cases and check actual keys. Map arguments and returns separately, including Deno pointers. Reject unsupported results before writing.
- [ ] Replace handwritten length conversions. Check sliced views and scalar sizes at the callee. Reject wrong counts, missing roles and a stale schema after same-path replacement before dispatch.
- [ ] Edits: generator and binding adapters. Specialize [automatic selection](docs/boundary.md#how-a-call-chooses-its-path) for the batch call. Remove unused routes from single-path builds. Change one prerequisite and verify actual dispatch, [total work](docs/measurements.md#avoidable-work) and recovery against fixed routes.

## 4. Generate TypeScript from Rust wire types

- [ ] Edits: Rust derive, file carrier enum and catalog decoder. Generate membership, wire values and the TS union. Delete the decoder's list. Accept every serialized member, reject unknowns and emit no runtime imports for type-only clients.
- [ ] Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), protocol exports and freshness checks. Generate commands and frames. Replace banner checks with clean output comparison and required imports. Exchange real messages in isolated and combined builds.

## Independent coverage

Extend each delivery once its installed call works. No track gates another. Apply the [coverage checks](docs/compatibility.md#proof-of-coverage) to each increment.

### Foreign calls in [runtime order](HLD.md)

- [ ] Edits: signature generation, runtime descriptors and adapters. Read a directory through compiled and runtime declarations without Rust source. Exercise one-shot and prepared calls, invalidated entries, early close, missing symbols and bad arguments.
- [ ] Edits: target layouts, marshalling and memory owners. Deliver aggregates, out parameters and borrowed storage. Require matching layout, live mutations and exactly one release under reentry and close.
- [ ] Edits: callbacks, worker dispatch and completion. Deliver notifications and synchronous callback results where required. Bound queues, interrupt in flight and drain safely on owner death. Verify error state on both execution paths.
- [ ] Edits: package targets and loaders. Exercise each claimed platform including Windows and Linux x64, Deno permissions for FFI and addons independently, and actual Wasm imports and exports. Require every promised recovery.

### Replace ts-rs

- [ ] Edits: Rust traits, derives and integrations. Compile [published and source clients](docs/compatibility.md#rust-to-typescript) separately. Mix manual and derived types, check each feature and verify both wire directions.
- [ ] Edits: export settings and migration tooling. Reproduce package imports, recursive roots and deterministic shared files. Reject conflicting writers without partial output.
- [ ] Edits: client dependencies, imports, generated files and build checks. Migrate each permitted client. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately.

### Optional reduction in exposure

- [ ] Edits: release generator, adapters and binding benchmarks. Offer a narrower native interface for the batch call. Test both builds against [paired disclosures](docs/boundary.md#release-exposure) including fallback. Preserve the typed call and report the trade-off.
