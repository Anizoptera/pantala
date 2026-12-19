# Roadmap

Deliver one [typed call](HLD.md) at a time through the [packed library](docs/boundary.md#package-adoption). Applications own permissions and domain effects. The library owns reusable selection, recovery and release. Keep private callers and paths in the local consumer guide. No publication, deployment or integration into held projects.

## 1. Make binding recovery safe in the TypeScript package

The file loader, process loader, service factory and schema reader already use `native-boundary/open`. Replace their assumptions about thrown errors with one [construction decision](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation). Edits: `src/open.ts`, its tests and the consuming adapters.

- [ ] Reject pending synchronous results from JavaScript and widened types. Keep asynchronous open followed by synchronous use. A late binding has one disposer.
- [ ] Advance only on clean refusal. Break acquisition and close together. Require both causes and no alternate. With clean rollback, require recovery on an eligible alternate while the call remains active. Count zero forbidden attempts.
- [ ] Preserve route order and nested causes without trusting aggregate membership. Skip a failed prerequisite for the lifetime of that observation. Keep sibling factories and direct schema reads usable after independent failures. Never resubmit the operation.
- [ ] Deliver through the archive on Bun and Node. Edits: package manifest, build inputs, `scripts/pack-local.ts` and consuming dependencies. Include transitive imports and declarations. Run conversion, metadata, service creation and schema reads from that archive with preferred, fallback and exhausted routes. Check the next call after each failure.

## 2. Deliver a complete reply through Rust and TypeScript

Replace the copy checks in batch completion, ticketed text and state updates, and receipt reads with [one exact copy](docs/boundary.md#validate-the-final-write). Preserve the wire format and each owner's release rules.

- [ ] Edits: `rust/crates/native-boundary` and the producer exports. Ship allocation-free `no_std` copying in the packaged crate. A wrong second span must leave the first untouched. Preserve pending bytes on refusal, empty success and legacy prefix behavior.
- [ ] Edits: TypeScript reply handling, package exports and caller adapters. Replace duplicated delivery and cleanup branches. Interrupt allocation, copy, decode and [handle handoff](docs/boundary.md#who-cleans-up). Require one execution, exact bytes, all owed releases and both causes on cleanup failure. Check reuse, competing opens and the next effect with both packages installed.

## 3. Keep generated bindings callable

Edits: `rust/crates/native-boundary/examples/ffi.rs` and the batch and frame bindings. Apply these fixes before either delivery needs a new signature. Load the generated bindings and execute both consumer calls.

- [ ] Derive host tables and Rust checks from one selection. Emit every selected symbol as an own key, including `__proto__`.
- [ ] Map arguments and results separately per host. Preserve buffer inputs and opaque handles, including Deno's `pointer`. Reject [unsupported returns](docs/measurements.md#construction-and-generated-bindings) before emitting any output.

## Conditional scope

Extend a delivery when a permitted caller needs the capability. Keep parked and legacy integrations on hold. These needs alone do not justify a new export.

- **Async calls and Rust requests to JS.** Bound bytes and items. Preserve progress and [settle once](docs/boundary.md#who-cleans-up) through pause, abort, reentry, listener registration, wake disarm, iterator return and late replies.
- **Structured values.** Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including direct writers and JS → Rust tape. Reject loss against originals and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- **Additional targets.** Run required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- **[Private releases](docs/boundary.md#optional-release-privacy).** Detect a planted disclosure and preserve actionable failures on every eligible route.
