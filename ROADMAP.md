# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node. Prove what two callers can share before building a primitive.

[HLD](HLD.md) defines the contract. The library chooses among paths the application permits. Changing a consumer's engine policy, publishing and final package names remain separate decisions. Keep implementation work here and results in [measurements](docs/measurements.md).

## Research first — can two callers share reply handling?

- [ ] **Find the work each caller can delete.** Trace a generator batch and a headless state update. Both test Rust behavior, so a JS substitute cannot establish parity. Compare direct host values, preallocated output and [collecting a completed reply](HLD.md#deliver-a-complete-byte-reply). One producer saves only overflow and leaves short output untouched. The other saves every reply and can copy a prefix. If either caller gains nothing under the shared contract, keep its adapter local and reassess the candidates below.
- [ ] **Establish independent answers before extraction.** Use existing development and debug launchers. Check the next generator ID and updated arguments as well as the immediate answers. Require one execution even when the destination is short. Count executions independently of copy attempts. A correct final string alone cannot settle this.

## Implement only the proven contract

Before each change, name the observable work it should remove or the promise it should restore. Test the contrary case alongside the result. Apply checks to reachable paths, including failure. Pull prerequisites into their first use.

- [ ] **Bind to the existing contract.** Edits: adapters and ABI tests. Reuse the caller's declaration. Derive missing layout and symbol facts from Rust. Reject offset-only drift, missing symbols and mismatched binaries before dispatch. Keep binding-only helpers private.
- [ ] **Byte output.** Edits: checked spans and reply adapters. Contrast pure recomputation with copying a committed generator reply. Respect development-only and legacy restrictions. Test empty, exact and short output, repeated growth, allocation failure and reentry before copy. Reject invalid lengths, stale tokens and unsafe spans including the [pointer counterexample](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Decide without host effects.** Edits: selection and decision tests. Hold size fixed and vary whether execution already committed. Then vary capacity, input, available paths, policy and budget separately. Reject unsafe replay, cycles, unreachable recovery and silent losses.
- [ ] **Prove ownership before enabling each path.** Edits: call owner and failure tests. Count reads, executions, publications and releases across failed setup, reentry, throws, panic, lost replies and cancellation. Race late or conflicting results against settlement. Check [colliding IDs](docs/measurements.md#binding-identity), both load orders and worker isolation where state survives. Contrast graceful drain with forced death. Interrupt reclamation, reopen twice and protect live writers for resources that survive exit.
- [ ] **Run that decision through both ordinary calls.** Edits: adapters, diagnostics and host tests. Observe attempts, answer, reason and next state without overrides. Preserve synchronous invocation. Cross a real capacity limit with larger input. Catch a repeated effect, swapped reply, truncated multibyte character or fixed selector. Check discard on failed delivery.
- [ ] **Package the proven primitive.** Edits: Rust feature, generated TS subpath and package checks. Check inferred types, invalid JS input and misuse from another realm. Require real JS and Rust tests in `bun run check` with the export. Verify tree-shaking, size, unused symbols and initialization with no features, individual features and supported combinations. Fuzz malformed inputs and lifecycle sequences, run Miri where applicable and test foreign calls with release panic settings.

## Choose defaults and prove adoption

- [ ] **Limit exposure when requested.** Edits: generated exports, packaging and diagnostics. Inspect the packed JS and native binaries, maps, logs and errors including fallback. A planted internal name or payload must be detectable. Preserve actionable failure codes and compare cost with the ordinary build.
- [ ] **Measure the delivered result.** Edits: caller comparisons and `docs/measurements.md`. Reject planted missing, duplicate and wrong results against independent expectations in the final report. Compare incumbent, forced and automatic paths from identical producer state. Include local answers and source reduction where equivalent. Count avoidable passes and calls before tuning. Cover cold, reused, overflow, failure and retained results. Charge both sides, selection and cleanup. Interleave fresh process pairs with an identical-build control. Record first and final latency distributions, JS stalls, throughput, copies, memory, CPU work, size and uncertainty. Check rankings on fresh inputs. Rerun only decision-changing studies.
- [ ] **Replace duplicate mechanics.** Edits: manifests, release checks and consumer adapters. Install exact artifacts from isolated local registries in both callers. Prove parity, recovery and cost with native available and unavailable before deleting copies. Keep domain adapters local.

## Extend only for a shared need

Each candidate needs two callers and the same proof as the first primitive.

- [ ] **Automatic binding.** Edits: host adapters, diagnostics and fixtures. Keep discovery, cache, warnings and production limits local. Through each launcher check known and unknown metadata after synchronous open and valid and invalid conversion after asynchronous open. Separate [denial, missing modules and stale shared files](docs/measurements.md#runtime-permissions) from independent file loss and ABI mismatch. Check safe next actions, restored access, shared open, close during open, repeated close and stub refusal in a child. Reject forbidden probes and repeated checks of stable facts.
- [ ] **State and storage.** Edits: handles and ownership adapters. Exercise forged, stale and foreign IDs, exhaustion, generation wrap, close during use, failed transfer and unload. Check the last access and matching deallocator.
- [ ] **Values and text.** Edits: scalar, layout and string adapters. Compare existing arrays and packed or direct values in both directions. Check numeric limits, padding, lone surrogates, NUL, U+FEFF, split sequences, offsets and retention.
- [ ] **Records and trees.** Edits: shape adapters and differential tests. Compare columns, objects, text and existing trees. Check sparse and nested values, malformed tapes and the original document set plus the counterexamples. Inspect own keys, prototype, order, identity and signed zero independently of stringification.
- [ ] **Async delivery and Rust requests to JS.** Edits: jobs, replies, wakes, range readers and cancellation. Race pre-abort, registration, reentrant replies, pause, completion and iterator return. Stall readers and saturate both byte and item limits. Publish while disarming a wake. Check ordered progress, child cancellation, listener removal, storage reuse after acknowledgement and exit after final delivery.
- [ ] **Additional routes and targets.** Edits: applicable adapters, builds and comparisons. Evaluate JS → Rust tape, direct writers, Wasm, Windows and Linux x64 against concrete caller needs. Deno last, comparing allowed and denied FFI and addon paths.
