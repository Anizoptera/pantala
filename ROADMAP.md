# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. Each application keeps its engine policy. Improve each consumer independently and maintain reusable fallback decisions here. Keep parked and legacy paths on hold.

## Next — decide when a call may try another route

Start at the first operation after binding. Reuse [known loader outcomes](docs/measurements.md#shared-dependencies). An available alternative matters only if the caller can still use it safely.

- [ ] **Separate refusal from lost delivery.** Edits: affected consumer call owners and adapters. Compare a refused submission, an accepted call with interrupted delivery and an unknown outcome. Check input consumption, settlement, cleanup and the next effect. Fix any replay or lost recovery at its owner.
- [ ] **Share the decision callers can remove.** Edits: boundary implementation, exports and adopting callers where justified. Find where [safe recovery](docs/boundary.md#when-another-attempt-is-safe) repeats. Keep eligibility local where it differs. Before exporting, require three live uses across two independent consumers and verify [packed adoption](docs/boundary.md#what-to-share). If reuse falls short, name the missing use or conflicting promise and keep any unmet need visible.

## Remaining capabilities

Apply the [adoption criteria](docs/boundary.md#what-to-share) to each capability. Existing binding and lifetime guarantees apply to every call.

- [ ] **Binding compatibility.** Edits: Rust declarations, generated bindings and host adapters. Derive bindings from Rust and reject ABI drift and stubs before dispatch. Distinguish denial, absence and stale files.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
