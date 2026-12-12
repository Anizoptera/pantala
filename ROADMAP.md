# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. Each application keeps its engine policy. Improve each consumer independently and maintain reusable fallback decisions here. Keep parked and legacy paths on hold.

## Next — carry one call from submission to handoff

Compare what each caller can delegate before building. Reuse [loader](docs/measurements.md#shared-dependencies) and [retained reply](docs/measurements.md#complete-replies) evidence. Several operations using one transfer count once.

- [ ] **Break delivery after acceptance.** Edits: affected consumer call owners and adapters. Start with a call returning a resource. Interrupt [handoff](docs/boundary.md#who-cleans-up) between native retention and caller ownership. Compare refusal, uncertain acceptance and cancellation. Verify input consumption, permitted fallback, one settlement, separate result and resource cleanup, both errors on cleanup failure and the next effect. Fix replay, leaks or lost recovery at their owner.
- [ ] **Share the decision callers can remove.** Edits: boundary implementation, exports and adopting callers where justified. Find where [safe recovery](docs/boundary.md#when-another-attempt-is-safe) repeats. Keep eligibility local where it differs. Before exporting, require three live uses across two independent consumers and verify [packed adoption](docs/boundary.md#what-to-share). If reuse falls short, name the missing use or conflicting promise and keep any unmet need visible.

## Remaining capabilities

Apply the [adoption criteria](docs/boundary.md#what-to-share) to each capability. Existing binding and lifetime guarantees apply to every call.

- [ ] **Binding compatibility.** Edits: Rust declarations, generated bindings and host adapters. Derive bindings from Rust and reject ABI drift and stubs before dispatch. Distinguish denial, absence and stale files.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
