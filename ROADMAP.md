# Roadmap

Make one real operation choose and recover automatically on Bun and Node, preserving the caller's answer, effects and cleanup at minimum total cost.

[HLD](HLD.md) defines the contract. The library chooses among paths the application permits. Changing a consumer's engine policy, publishing and final package names remain separate decisions. Keep implementation work here and results in [measurements](docs/measurements.md).

## First working call

- [ ] **Bind one operation end to end.** Edits: Rust crate, generated TS subpath, caller fixtures and package checks. Start with checked byte output if two current callers meet P3. Contrast a pure conversion with a generator whose state advances. Verify continuing need, reference answers and removable code at both call sites. Respect development-only and legacy restrictions. If the pair fails, use the next shared need. Generate the contract with its first use. Reject offset-only drift, missing symbols and mismatched binaries before dispatch. Require real JS and Rust tests in `bun run check` with that export.
- [ ] **Make the ordinary call adapt.** Edits: per-feature bindings, selector and host tests. Exercise FFI and Node-API where eligible. Change input form or capacity, deny an addon or flag, break a shared dependency, then restore availability. Observe actual dispatch, result and reason without forcing a route. A fixed selector, a retry loop and silent capability loss must fail. Test exhaustion, worker isolation, both load orders and stub refusal in child processes.
- [ ] **Prove recovery and release on that call.** Edits: operation owner, adapters and failure tests. Count executions, publications and releases across failed setup, empty, exact and short output, repeated growth, allocation failure, reentry, lost replies, panic, callback throws, cancel and repeated close. Reject invalid lengths, stale tokens and unsafe spans, including the [pointer counterexample](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark). Check graceful drain and forced worker or process death separately. Where resources survive, interrupt recovery, reopen twice and protect live owners.

## Choose defaults and prove adoption

- [ ] **Measure the delivered result.** Edits: caller comparisons and `docs/measurements.md`. Compare the best incumbent, no crossing where feasible, forced candidates and automatic dispatch from identical producer state. Include cold, reused, overflow, failure and retained results. Charge both sides, selection and cleanup. Interleave fresh process pairs with an identical-build control. Record distributions, JS stalls, throughput, copies, memory, CPU work, size and uncertainty. Require independent answers and complete cells. Rerun only studies that can change the choice.
- [ ] **Limit exposure when requested.** Edits: generated exports, packaging and diagnostics. Inspect the packed JS and native binaries, maps, logs and errors including fallback. A planted internal name or payload must be detectable. Preserve actionable failure codes and compare cost with the ordinary build.
- [ ] **Replace duplicate mechanics.** Edits: manifests, release checks and consumer adapters. Verify no features, individual features and supported combinations for size, unused symbols and initialization. Fuzz malformed inputs and lifecycle sequences, run Miri where applicable and test foreign calls with release panic settings. Install exact artifacts from isolated local registries in both callers. Prove parity, recovery and cost with native available and unavailable before deleting copies. Keep domain adapters local.

## Extend only for a shared need

Apply the same call, recovery and adoption checks to each extension. Include any prerequisite with its first caller.

- [ ] **State and storage.** Edits: handles and ownership adapters. Exercise forged, stale and foreign IDs, exhaustion, generation wrap, close during use, failed transfer and unload. Check the last access and matching deallocator.
- [ ] **Values and text.** Edits: scalar, layout and string adapters. Compare existing arrays and packed or direct values in both directions. Check numeric limits, padding, lone surrogates, NUL, U+FEFF, split sequences, offsets and retention.
- [ ] **Records and trees.** Edits: shape adapters and differential tests. Compare columns, objects, text and existing trees. Check sparse and nested values, malformed tapes and the original document set plus the counterexamples. Inspect own keys, prototype, order, identity and signed zero independently of stringification.
- [ ] **Async delivery.** Edits: jobs, wakes, range readers and cancellation. Race pre-abort, registration, completion and iterator return. Stall readers and saturate both byte and item limits. Check ordered progress, no lost wakes, listener removal, storage reuse after acknowledgement and exit after the final delivery.
- [ ] **Additional routes and targets.** Edits: applicable adapters, builds and comparisons. Evaluate JS → Rust tape, direct writers, Wasm, Windows and Linux x64 against concrete caller needs. Deno last, comparing allowed and denied FFI and addon paths.
