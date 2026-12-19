# Roadmap

Deliver the [caller contract](HLD.md) through [installed packages](docs/boundary.md#package-adoption). Applications set permissions and domain effects. The library owns reusable selection, recovery and release. Keep publication, deployment and held integrations out of these changes.

## 1. Make binding recovery safe in the TypeScript package

Edits: `src/open.ts`, its tests, the file and process loaders, service factory and schema reader. Migrate both open helpers and their callers together to [explicit outcomes](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation).

- [ ] Stop after failed rollback. Preserve acquisition and close errors. After clean refusal, recover through an eligible alternate while active. A failed factory leaves its siblings usable. A failed shim can leave direct schema reads usable. Never retry a failed shared dependency while its failure holds.
- [ ] Replace both loaders’ positional error labels with the selector's actual attempts. Require correct labels for one failed route with multiple causes and for two independent failures. Preserve recovered diagnostics without running error accessors.
- [ ] Reject pending synchronous results from JavaScript and widened types. Keep asynchronous open followed by synchronous use. Release late bindings once.

Deliver together through `native-boundary/open`. Edits: manifest, build inputs, `scripts/pack-local.ts` and consuming dependencies. Include transitive modules and declarations. On Bun and Node exercise conversion, metadata, service creation and schema reads with preferred, fallback and exhausted routes. Require zero forbidden opens, no resubmission and a working next call after recovery.

## 2. Deliver a complete reply through Rust and TypeScript

Replace the copy checks in batch completion, ticketed text and state updates, and receipt reads with [one exact copy](docs/boundary.md#validate-the-final-write). Preserve wire formats. The same length check serves all three. Consumption and release differ.

- [ ] Edits: `rust/crates/native-boundary` and the producer exports. Ship allocation-free `no_std` copying in the packaged crate. A wrong second span must leave the first untouched. Preserve pending bytes on refusal, empty success and legacy prefix behavior.
- [ ] Edits: TypeScript reply handling, package exports and caller adapters. Replace duplicated delivery and cleanup branches. Interrupt allocation, copy, decode and [handle handoff](docs/boundary.md#who-cleans-up). Require one execution, exact bytes, all owed releases and both causes on cleanup failure. Check reuse, competing opens and the next effect with both packages installed.

## 3. Keep generated bindings callable

Edits: `rust/crates/native-boundary/examples/ffi.rs` and the batch and frame bindings. Existing selections avoid the [broken cases](docs/measurements.md#construction-and-generated-bindings). Move a fix ahead of a delivery only if its signatures need it. Execute both consumer calls through the generated bindings.

- [ ] Derive host tables and Rust checks from one selection. Emit every selected symbol as an own key, including `__proto__`.
- [ ] Map arguments and results separately per host. Preserve buffer inputs and opaque handles, including Deno's `pointer`. Reject unsupported returns before emitting any output.

## Conditional scope

Extend a delivery when a permitted caller needs the capability. Keep parked and legacy integrations on hold. These needs alone do not justify a new export.

- **Async calls and Rust requests to JS.** Bound bytes and items. Preserve progress and [settle once](docs/boundary.md#who-cleans-up) through pause, abort, reentry, listener registration, wake disarm, iterator return and late replies.
- **Structured values.** Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including direct writers and JS → Rust tape. Reject loss against originals and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- **Additional targets.** Run required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- **[Private releases](docs/boundary.md#optional-release-privacy).** Detect a planted disclosure and preserve actionable failures on every eligible route.
