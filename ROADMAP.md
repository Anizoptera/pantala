# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. Each application keeps its engine policy. Improve each consumer independently and maintain reusable fallback decisions here. Keep parked and legacy paths on hold.

## Next — recover a call without repeating it or losing its handle

Compare the decisions each caller can delete under the [adoption criteria](docs/boundary.md#what-to-share). Contrast [opening another route](docs/measurements.md#shared-dependencies), [collecting retained bytes](docs/measurements.md#complete-replies) and taking ownership of a handle. Exercise the first two tasks together on a call that returns a handle.

- [ ] **Expose lost ownership.** Edits: consumer bindings and resource owners. Interrupt [handoff](docs/boundary.md#who-cleans-up) before wrapper registration. Verify both releases, both causes if cleanup fails and continued use after successful delivery. Separate injected faults from reachable failures. Fix leaks or premature release at the owner.
- [ ] **Prevent replay and lost recovery.** Edits: call owners and adapters. Vary refusal, acceptance, uncertainty and cancellation on the same operation. Check input consumption, [allowed retries](docs/boundary.md#when-another-attempt-is-safe), one settlement and the next effect.
- [ ] **Replace repeated decisions.** Edits: shared implementation, exports and adopting callers where justified. Keep differing eligibility rules local. Prove packed adoption removes branches without losing behavior. Otherwise identify the missing use or conflicting promise and retain the unmet need.

## Remaining capabilities

Apply the [adoption criteria](docs/boundary.md#what-to-share) to each capability. Existing binding and lifetime guarantees apply to every call.

- [ ] **Binding compatibility.** Edits: Rust declarations, generated bindings and host adapters. Derive bindings from Rust and reject ABI drift and stubs before dispatch. Distinguish denial, absence and stale files.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
