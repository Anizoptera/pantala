# Roadmap

Deliver the [caller contract](HLD.md) through [installed packages](docs/boundary.md#package-adoption). Applications set permissions and domain effects. The library owns generation, selection, recovery and release. Deliver each usable part independently. Keep final names, publication, deployment and held integrations out of these changes.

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

## 3. Generate values that callers can use

- [ ] Edits: Rust derive and export support, the enum of file carriers and the catalog decoder. Derive Rust membership, wire values and the TS union from that enum. Delete the decoder's handwritten list. Accept every serialized member, reject an unknown one and keep type-only builds free of runtime imports.
- [ ] Edits: declaration graph, protocol exports and consumer freshness checks. Generate command and frame types from the packaged crate. Replace the old generator's banner check with a clean output comparison and required client imports. Catch stale files and missing roots. Send real commands and read replies with matching wire behavior in isolated and combined builds.

## 4. Keep generated bindings callable

Edits: `rust/crates/native-boundary/examples/ffi.rs`, the packaged generator and the batch and frame bindings. Existing selections avoid the [broken cases](docs/measurements.md#construction-and-generated-bindings). Move a fix ahead of a delivery only if its signatures need it. Execute both consumer calls through the installed generator's output.

- [ ] Derive host tables and Rust checks from one selection. Emit every selected symbol as an own key, including `__proto__`.
- [ ] Map arguments and results separately per host. Preserve buffer inputs and opaque handles, including Deno's `pointer`. Reject unsupported returns before emitting any output.

## 5. Replace ts-rs

- [ ] Edits: Rust traits, derives, integrations, export settings and migration tooling. Cover the [published and source clients](docs/compatibility.md#rust-to-typescript) separately. Compile manual implementations and generated clients with each supported feature. Require correct values in both directions and deterministic exports across crates and packages.
- [ ] Edits: consumer dependencies, imports, generated trees and build checks. Migrate each permitted client with its checks. Report first-party adoption separately. Require a resolved graph free of both ts-rs and its macros for full replacement.

## 6. Cover foreign calls on each runtime

Extend the callable bindings from step 4 independently of type export coverage. Deliver each [call family](docs/compatibility.md#foreign-calls) in [runtime order](HLD.md). Apply the [coverage checks](docs/compatibility.md#proof-of-coverage) to each increment.

- [ ] Edits: signature generation, runtime descriptors and host adapters. Call the same native operation from a compiled declaration and a runtime definition without Rust source. Exercise both one-shot and prepared calls, missing symbols, bad arguments and unavailable dependencies.
- [ ] Edits: target layouts, marshalling and memory owners. Deliver aggregates, out parameters and borrowed storage. Require matching layout, live mutations and exactly one release under reentry and close.
- [ ] Edits: callbacks, worker dispatch and completion. Deliver notifications and synchronous callback results where required. Bound queues, interrupt in flight and drain safely on owner death. Verify error state on both execution paths.
- [ ] Edits: package targets, loaders and fallback adapters. Run installed artifacts on each claimed platform, including Windows and Linux x64. Exercise Deno with FFI and addons independently allowed and denied. Verify Wasm operations through their actual imports and exports. Require a working alternate for each promised recovery.

## Conditional scope

Extend a delivery when a permitted caller needs the capability. Keep parked and legacy integrations on hold. These needs alone do not justify a new export.

- **Streaming and Rust requests to JS.** Bound bytes and items. Preserve progress and [settle once](docs/boundary.md#who-cleans-up) through pause, abort, reentry, listener registration, wake disarm, iterator return and late replies.
- **Structured values.** Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including direct writers and JS → Rust tape. Reject loss against originals and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- **[Private releases](docs/boundary.md#optional-release-privacy).** Detect a planted disclosure and preserve actionable failures on every eligible route.
