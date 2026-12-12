# Roadmap

Build the smallest shared operation that lets two consumers delete their copies without changing what callers get.

[`HLD.md`](HLD.md) owns the proposed design and the split between application and library. Keep the work here and results in [measurements](docs/measurements.md). Open work only. Publishing, naming and enabling a new engine in a consumer remain separate decisions.

## 0. Next decision

- [ ] **I1 Confirm the first pair.** Edits: `.private/consumers.md`. Start with caller-owned byte output. Check the codec and generator against their current callers, including development-only and legacy restrictions. For each, identify a maintained call, its reference output, side effects, permitted hosts, evidence of continuing need and the exact code it would retire. If either drops out, check the lab and parser against the same criteria. If no pair qualifies, keep the operation local and apply P3 to the next candidate.
- [ ] **I2 Write the distinguishing tests.** Edits: consumer fixtures and tests. Turn the selected callers' existing success, error and cleanup paths into independent expectations. Start from the source choices in the private inventory. Preserve a red control for a repeated mutation, a wrong length and an unreleased reply. Exclude private data from fixtures.

Use the private inventory where available. On a public checkout, trace two actual callers from their JS entry points to the Rust exports and record the same evidence locally. Apply I1–I2 to each independently useful feature. A held idea stays out of the build until it qualifies.

Work in dependency order for the selected operation only. Start with its failing cases. Build only the parts of C1 through L2 those cases need and land them with G1. Only the relevant B1 studies precede B2. If the first pair needs a different operation, substitute its tests and contract for M1.

## 1. First operation through the public package

- [ ] **G1 Gate.** Edits: `package.json`, scripts and consumer fixtures. Require nonempty JS and Rust tests in `bun run check`. Test no features, each feature alone and supported combinations. For each import verify retained and absent symbols, initialization and bundled size on both sides. A planted defect must fail each lane.
- [ ] **C1 Generate the contract.** Edits: Rust declarations, generator and generated TS per feature. Start with the selected operation's descriptor from the HLD. Check deterministic regeneration and type checking. Change an offset without changing a TS type, swap in an incompatible binary and omit a symbol. Detect each before dispatch.
- [ ] **M1 Checked byte output.** Edits: Rust crate, TS subpath and contract tests. Implement typed statuses and the HLD short-output protocol. Test empty, exact, short by one, oversized, repeated growth, allocation failure, reentry and interleaving. Count native executions and releases. Reject stale tokens, partial publication and invalid lengths. Test detached, empty, offset, aliased, resizable, shared and plain buffers, returned pointer errors, GC, transfer and the address changes in “Counterexamples”.
- [ ] **E1 Failure containment.** Edits: audited Rust module, JS adapters and subprocess tests. Exercise unwind inside an export, thrown callback, unknown status, cleanup failure and calls after close. Require one typed outcome, no reuse of poisoned state and a usable independent operation. Check the actual release panic strategy.
- [ ] **L1 Bind the operation.** Edits: loader, per-capability modules and host fixtures. Force each eligible Bun and Node route, including experimental Node FFI where available. Check both load orders, multiple workers, disabled addons, absent shims, denied flags, corrupt binaries and mismatched versions. Report each rejection and final selection. Prove a failed initialization releases resources and an accepted mutation never falls through.
- [ ] **L2 Refuse unsafe host dependencies.** Edits: build scripts and isolated loader fixtures. Reuse `bench/exports/gen.ts` where applicable. Match final imports and runtime lookups to each target. On the recorded Bun host admit `uv_hrtime` and reject the exported `uv_loop_alive` stub. Never run crash controls in the parent.

## 2. Decide whether to migrate

- [ ] **B1 Reproduce the studies.** Edits: runner outside `bench/` and `docs/measurements.md`. Provide one command with study selection. Keep the original programs byte-identical. Require every expected cell, a reference answer and a planted failure per study. Reject printed failures even on exit 0. Reproduce relevant studies before relying on them. Close B1 when all studies reproduce or each difference is recorded by host and version.
- [ ] **B2 Measure the complete call.** Edits: comparison fixtures and `docs/measurements.md`. Compare the best existing implementation, each eligible forced route and automatic selection on the same producer state and consumer outputs. Include no crossing where feasible. Separate fresh and reused inputs, cold load, steady calls, growth and retention. Measure latency distribution, JS stalls, throughput, copies, peak and live memory, instructions, cycles and shipped size. Interleave fresh process pairs with an identical-build control. Record uncertainty, regressions and unmeasured classes. Select only where the result supports a choice.
- [ ] **X1 Prove adoption per operation.** Edits: packaging, consumer bindings and tests. Install exact npm and crate artifacts from isolated local registries. Run both real callers on supported hosts with native enabled, unavailable and deliberately disabled where allowed. Check public results, failure behavior, cleanup, cost and dependency footprint. Delete superseded mechanics only after parity. Keep domain adapters. If the copies must remain, revisit the interface before expanding.

## 3. Conditional work by caller need

Each item repeats the gate, measurement and migration above. Bundle any required lifecycle protections with the first feature that needs them.

- [ ] **H1 Handles.** Edits: handle feature, subpath and lifecycle tests. Reject unallocated, fractional, nonfinite, out-of-range, stale, closed, wrong-kind and foreign IDs. Reproduce saturation and guessed generations from “Counterexamples”. Force wrap, double close and close during use without invalidating unrelated live objects.
- [ ] **P1 Synchronous payloads.** Edits: scalar and layout adapters and fixtures. Verify integer limits, signed zero, nonfinite numbers, optional fields, padding, alignment and mixed arguments. Compare producer-native numeric arrays, packed options and direct JS values through wrappers.
- [ ] **S1 Text.** Edits: string feature, subpath and retention tests. Vary direction, size, content and reuse. Round-trip 2-, 3- and 4-byte UTF-8, NUL, leading U+FEFF, empty fields and split boundaries. Check surrogate policy, UTF-16 offsets and memory retained by a single field.
- [ ] **R1 Records.** Edits: record feature, subpath and shape fixtures. Compare columns, materialized objects and direct host values on empty, repeated, sparse, mixed and nested records. Verify field presence, order, identity where required and retention after dropping the batch.
- [ ] **T1 Trees.** Edits: tree feature, subpath and differential tests. Compare text, existing tree and both available separately. Replay every simdjson example and “Tree fidelity”. Check own keys, integer-like names, prototype, signed zero and deep nesting independently of stringification. Reject malformed tapes, unknown tags, truncation and offset overflow.
- [ ] **M2 Borrowed and transferred output.** Edits: ownership adapters and lifetime tests. Force reentry, early close, GC, transfer failure and library unload. Verify no escaping borrow and exactly one release under the right allocator.
- [ ] **A1 Async completion.** Edits: worker, cancellation, delivery and queue tests. Race pre-abort, registration, execution, panic, completion and iterator return. Check finished ranges, one terminal outcome, listener removal and safe buffer reuse. Saturate byte and item limits with a stalled reader. Verify bounded waiting, cancellation and recovery even with a full notification queue.
- [ ] **K1 Shutdown with A1.** Edits: host adapters and child-process tests. Hold the process open through delivery. Exercise SIGTERM, SIGINT, SIGHUP, repeated shutdown, uncaught errors, exit, worker stop and forced termination. Check graceful drain separately from synchronous cleanup. Detect writes after release and cross-environment callbacks.

## Release prerequisites and other targets

- [ ] **V1 Before release.** Edits: Rust tests, fuzz targets, package manifests and release checks. Run Miri on supported Rust-side paths, fuzz malformed input and lifecycle sequences, and run native integration tests for foreign calls. Verify feature isolation and clean installations for every supported target and consumer. Resolve package names before publication.
- [ ] **F1 Held alternatives.** Edits: applicable adapters, build matrix and measurements. Revisit JS → Rust tape, a zero-copy writer, WASM and Windows or Linux x64 builds when callers justify them. Require the same correctness and cost evidence. Deno comes last. Compare its FFI and addon paths with permissions enabled and denied.
