# Roadmap

Define each [typed operation](HLD.md) once. Applications set permissions, allowed effects and acceptable losses. Producers define what each result means. Move [selection, retry and cleanup](docs/boundary.md#state-and-lifetime) into the [installed packages](docs/boundary.md#package-adoption). Delete each caller's copy. Verify which code ran. A fallback can hide a missing package.

**Proposed order.** Start the TypeScript and Rust packages independently. When work competes, take the first ready task below. A hold blocks only that integration.

- **TypeScript** — stop fallback after failed cleanup at startup and first use. A second open can hide a live resource. Bind each session operation to the right instance before sharing submission retries.
- **Rust** — share exact copy across reply writers. Replace `ts-rs` one connected set of declarations at a time. Type generation needs neither a loader nor copy support.
- **Both packages** — generate batch and frame calls first so both callers can delete their collectors. Reuse that collector for session replies. Automatic batch selection needs working alternatives.
- **Foreign calls** — reuse the signature model without Rust source. Cover [`ffi-rs` and each host's full interface](docs/compatibility.md#foreign-calls), starting with Bun, then Node.js. Bindings need no `ts-rs` removal.

**For each package**, follow [runtime priorities and approval limits](HLD.md). Test migration and both upgrade orders outside the checkout. Require a [working client for each promised capability](docs/compatibility.md#proof-of-coverage). Missing output or safe refusal cannot count as support. Check that errors identify effects, uncertainty and the safe next action. Compare [exposure and cost](docs/measurements.md#release-exposure) from the first binding. Omit unused host code.

## TypeScript — open a usable binding or explain the failure

Edits: `src/open.ts`, tests, file and process loaders, factories, schema reader, first-use setup, caches, manifest, build inputs, `scripts/pack-local.ts` and consumer dependencies.

Migrate both helpers and their callers together. Replace local retry decisions in file opens, process bindings, factories and schema reads. An [old helper can accept a refusal as success](docs/measurements.md#construction-and-generated-bindings).

- [ ] Implement the [new opening contract](docs/boundary.md#opening-a-binding). Capture routes without calling getters. Accept one result per attempt. Retry only on clean refusal. Preserve acquisition and cleanup failures together.
- [ ] Carry outcomes through nested loaders and caches. Fail close after a successful or failed schema read and after [first-use setup fails](docs/measurements.md#construction-and-generated-bindings). Require zero alternate opens or submissions, even on a cache hit.
- [ ] Replace the dependency callback with shared observations. Reject malformed checks. Keep independent factories and direct schema access after clean bridge refusal. Block both FFI paths after runtime denial.
- [ ] Reject bare returns in typed loaders and promises in sync JS loaders. Deliver an async binding without reading its `then` getter. Close during open. Release each unclaimed binding once and keep delivered bindings usable.
- [ ] Report actual attempts even with identical or nested causes. Publish before warning. [Reentry or a throwing reporter](docs/boundary.md#verification) must preserve delivery and reuse without inspecting causes.
- [ ] Automate migration of imports, callbacks and refusal tests. Flag uncertain cleanup. Retire the old exports. Install the archive in each consumer. Verify `native-boundary/open`, its imports and types. Incompatible pairs must fail before loader entry.

Run conversion, metadata, factory calls, schema reads and the first catalog request on Bun, then Node.js. Preserve direct factory calls and synchronous calls after async open. Disable the preferred route, then all routes. Require recovery when permitted, failure on exhaustion and zero forbidden opens. Restore access and check the next call after the refusal expires.

## Session calls — keep accepted work with its owner

- [ ] Bind the [schema to each instance](docs/compatibility.md#foreign-calls), including target-specific macro exports. Reject stale descriptors before dispatch after same-path replacement or a switch in either direction. Edits: schema producer, reader and dynamic binding.
- [ ] Use the installed opening contract and replace the local [submission loop](docs/boundary.md#when-another-attempt-is-safe). Recover on explicit refusal after discovery. Stop on cancellation, thrown invocation or invalid receipt. Collect and release through the accepting owner. Deliver the last pending read before worker exit. Edits: TS selection and session adapter.

## Rust — copy a complete reply or write nothing

- [ ] Replace the batch, ticket and receipt writers' exact-copy checks with the installed crate's [allocation-free copy](docs/boundary.md#validate-the-final-write). Check all spans together. Reject a bad cursor without changing either destination. Then copy the same reply successfully. Preserve empty successes, legacy prefix writes and each producer's release rules. Test without default features and build under `no_std`. Edits: crate, tests, producer manifests and writers.

## Both packages — generate batch and frame calls

Use shared opening where the caller selects a route. Keep fixed bindings direct. Use exact copy and shared collection for retained replies.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, TS reply handling, adapters and bindings.

- [ ] Build the [operation model](docs/compatibility.md#proposed-operation-model) for batch and frame calls. Generate host tables and Rust checks from [target signatures](docs/compatibility.md#foreign-calls). Generate typed calls from argument mappings and the producer protocol.
- [ ] Generate valid symbol keys and map arguments and results separately, including Deno pointers. Reject unsupported results before writing files. Import the module and check each factory's returned table for own keys, including raw Rust identifiers and `__proto__`.
- [ ] Replace handwritten length conversions. Check sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles.
- [ ] Replace both local collectors with [one private collector](docs/boundary.md#validate-the-final-write). Preserve both discard conventions. Interrupt allocation, copy and decoding. Require one execution, exact bytes on success and all releases. Keep both causes if cleanup also fails. Verify buffer reuse, competing opens and the next operation.
- [ ] Replace handwritten batch and frame calls. Run a generated batch through both installed packages. Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). Collect the original bytes once without replay. Read a frame without repainting.

### Reuse the collector for session receipts

- [ ] Replace receipt collection on the accepting binding. Interrupt copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Release the reply and any unclaimed handle once. Preserve cleanup failures alongside the original error. Use a delivered handle after reply release. Edits: session adapter and handle registration.

## Rust — generate TypeScript from wire types

- [ ] Generate the catalog decoder's file carrier values in Rust declaration order. Check them against the TypeScript union until [the same generator owns both](docs/compatibility.md#rust-to-typescript). Then derive the union from the values. Accept every serialized member. Reject unknowns and invalid fields. Type-only imports must load no runtime code. Edits: Rust derive, file carrier enum and catalog decoder.
- [ ] Generate commands and frames. Compare shipped files with a clean build instead of checking banners. Compile required imports separately because both builds can omit the same export. Exchange real messages in isolated and combined builds. Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), protocol exports and freshness checks.

### Replace ts-rs

- [ ] Expose the trait and derive through one dependency. Compile [published and source clients](docs/compatibility.md#rust-to-typescript) separately. Mix manual and derived types, check each feature and verify both wire directions. Edits: Rust traits, derives and integrations.
- [ ] Reproduce package imports, recursive roots and deterministic shared files. Reject conflicting writers without partial output. Edits: export settings and migration tooling.
- [ ] Migrate each permitted client. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: client dependencies, imports, generated files and build checks.

## Batch calls — adapt within the release limits

- [ ] Generate [automatic selection](docs/boundary.md#how-a-call-chooses-its-path) for batch calls. Omit unused routes from single-path builds. Test [adaptation with both paths available](docs/boundary.md#verification), then remove a prerequisite. Compare dispatch, recovery and [total work](docs/measurements.md#avoidable-work) with forced calls. Edits: generator and binding adapters.
- [ ] Offer a narrower native interface for the same typed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on. Reject builds where another operation or fallback exposes a withheld detail. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Foreign calls in [runtime order](HLD.md)

- [ ] Read a directory without Rust source using both compiled and runtime declarations. Exercise one-shot and prepared calls, invalidated entries, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
- [ ] Support aggregates, out parameters and borrowed storage. Verify layout, visible mutations and exactly one release under reentry and close. Edits: target layouts, marshalling and memory owners.
- [ ] Support notifications, callbacks with synchronous results and [asynchronous Rust requests to JS](docs/boundary.md#execution-and-lifetime). Bound queues. Test reentry, interruption, late replies and owner death. Check native error state on the calling thread for direct and worker calls. Edits: callbacks, worker dispatch and completion.
- [ ] Deliver the first usable result before completion where promised. Pause the reader at capacity. Require bounded queues, cancellation while full and [cleanup on owner death](docs/boundary.md#who-cleans-up). Edits: stream producer, wake and drain adapters.
- [ ] Package and load the matching binary per target ABI, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Run actual Wasm imports and exports. Require every promised recovery. Edits: package targets and loaders.
