# Roadmap

Deliver the [caller contract](HLD.md) through [installed packages](docs/boundary.md#package-adoption). Applications set permissions and domain effects. The library owns generation, selection, recovery and release. Take the first eligible delivery below. Keep final names, publication, deployment and held integrations out. Include [exposure and cost](docs/measurements.md#release-exposure) in each binding comparison.

## 1. Make binding recovery safe in the TypeScript package

Edits: `src/open.ts`, its tests, the file and process loaders, service factory and schema reader. Migrate both helpers and callers together to [explicit outcomes](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation). Convert the clean refusal controls to the new API.

- [ ] Stop on failed rollback or unknown outcome. Keep acquisition and close errors. Recover only after clean refusal. Preserve sibling factories and direct schema reads when eligible. Skip failed shared dependencies while the failure holds.
- [ ] Replace positional error labels with recorded attempts. Distinguish one rollback from two refusals even with identical or nested causes. Preserve recovered diagnostics without invoking user code.
- [ ] Reject pending synchronous results from JS and widened types. Keep synchronous use after async open. Release late bindings once.

Edits: manifest, build inputs, `scripts/pack-local.ts` and dependencies. Install `native-boundary/open` with transitive modules and declarations. On Bun and Node run conversion, metadata, service creation and schema reads through preferred, fallback and exhausted routes. Require zero forbidden opens, no resubmission and a working next call.

## 2. Deliver a complete reply through Rust and TypeScript

Replace the copy checks in batch completion, ticketed text and state updates, and receipt reads with [one exact copy](docs/boundary.md#validate-the-final-write). Preserve wire formats. The same length check serves all three. Consumption and release differ.

- [ ] Edits: `rust/crates/native-boundary` and the producer exports. Ship allocation-free `no_std` copying in the packaged crate. A wrong second span must leave the first untouched. Preserve pending bytes on refusal, empty success and legacy prefix behavior.
- [ ] Edits: TypeScript reply handling, package exports and caller adapters. Replace duplicated delivery and cleanup branches. Interrupt allocation, copy, decode and [handle handoff](docs/boundary.md#who-cleans-up). Require one execution, exact bytes, all owed releases and both causes on cleanup failure. Check reuse, competing opens and the next effect with both packages installed.

## 3. Generate callable bindings for existing users

Edits: `rust/crates/native-boundary/examples/ffi.rs`, the packaged generator, batch and frame bindings and the schema reader. Use [one signature](docs/compatibility.md#foreign-calls) for host tables, TS calls and Rust checks.

- [ ] Run batch and frame calls from the installed generator's output. Preserve every selected key including `__proto__`. Map arguments and results separately, including Deno opaque pointers. Reject unsupported returns before writing files.
- [ ] Bind target-selected exports from a validated schema. Replace handwritten length conversions. Check sliced views and independent sizes at the callee. Reject mismatched counts and missing roles before dispatch.

## 4. Generate values that callers can use

- [ ] Edits: Rust derive and export support, the enum of file carriers and the catalog decoder. Derive Rust membership, wire values and the TS union from that enum. Delete the decoder's handwritten list. Accept every serialized member, reject an unknown one and keep type-only builds free of runtime imports.
- [ ] Edits: declaration graph, protocol exports and consumer freshness checks. Generate command and frame types from the packaged crate. Replace the old generator's banner check with a clean output comparison and required client imports. Catch stale files and missing roots. Send real commands and read replies with matching wire behavior in isolated and combined builds.

## Independent coverage

Extend each delivery once its installed call works. No track gates another. Apply the [coverage checks](docs/compatibility.md#proof-of-coverage) to each increment.

### Optional reduction in exposure

- [ ] Edits: release generator, adapters and binding benchmarks. Offer a narrower native interface for the batch call. Test both builds against [paired disclosures](docs/boundary.md#release-exposure) including fallback. Preserve the typed call and report the trade-off.

### Foreign calls in [runtime order](HLD.md)

- [ ] Edits: signature generation, runtime descriptors and host adapters. Call the same native operation from a compiled declaration and a runtime definition without Rust source. Exercise both one-shot and prepared calls, missing symbols, bad arguments and unavailable dependencies.
- [ ] Edits: target layouts, marshalling and memory owners. Deliver aggregates, out parameters and borrowed storage. Require matching layout, live mutations and exactly one release under reentry and close.
- [ ] Edits: callbacks, worker dispatch and completion. Deliver notifications and synchronous callback results where required. Bound queues, interrupt in flight and drain safely on owner death. Verify error state on both execution paths.
- [ ] Edits: package targets, loaders and fallback adapters. Run installed artifacts on each claimed platform, including Windows and Linux x64. Exercise Deno with FFI and addons independently allowed and denied. Verify Wasm operations through their actual imports and exports. Require a working alternate for each promised recovery.

### Replace ts-rs

- [ ] Edits: Rust traits, derives, integrations, export settings and migration tooling. Cover the [published and source clients](docs/compatibility.md#rust-to-typescript) separately. Compile manual implementations and generated clients with each supported feature. Require correct values in both directions and deterministic exports across crates and packages.
- [ ] Edits: consumer dependencies, imports, generated trees and build checks. Migrate each permitted client with its checks. Report first-party adoption separately. Require a resolved graph free of both ts-rs and its macros for full replacement.
