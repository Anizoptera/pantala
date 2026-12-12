# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. The [design](docs/boundary.md) proposes mechanisms within them. Each application keeps its engine policy.

## Improve consumers and share the work

For each capability below, fix the affected calls and move reusable behavior into this package or crate. Replace duplicate implementations in consumers and verify their ordinary calls, failures and cleanup against the packed artifacts. Keep improvements that benefit just one consumer even when no extraction pays off.

Add only the capability the caller needs. Keep parked and legacy paths on hold. Existing binding and lifetime guarantees still apply to every call.

- [ ] **Binding and recovery.** Edits: host adapters and diagnostics. Derive bindings from Rust and reject ABI drift before dispatch. Distinguish [denial, absence and stale files](docs/measurements.md#runtime-permissions). Exercise recovery, restored access, shared opens, stub refusal and close during open. Reject forbidden probes and repeated checks of stable facts.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
