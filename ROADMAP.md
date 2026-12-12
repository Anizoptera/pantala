# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. The [design](docs/boundary.md) proposes mechanisms within them. Each application keeps its engine policy.

## Next — open a usable binding

Start with [existing recovery evidence](docs/measurements.md#runtime-permissions). A fallback can depend on the very addon that failed. A standalone route can still work.

- [ ] **Separate shared decisions from local fixes.** Edits: consumer loaders and diagnostics. Compare ordinary opens, forced routes and retries. Identify which dependency decisions callers can delete. Fix reachable defects without waiting for extraction. Reuse earlier runs where inputs and promises match.
- [ ] **Deliver the common decision here.** Edits: TypeScript selection logic, package exports and consumer adapters. Use ordered permitted routes, their dependencies and observed failures. Break one dependency and then both routes. Preserve independent alternatives, both causes on exhaustion and each caller's retry policy. Verify [adoption](docs/boundary.md#what-to-share) on Bun and Node. If callers retain the same decisions, drop the wrapper and evaluate the next shared need.

Try supported → unsupported → supported settings across instances sharing a loader. Check that the original route runs again under unchanged conditions. A fallback can hide wrongful exclusion. Fail cleanup after rejection and check both causes. Include restored access, shared opens and close during open. Reject forbidden probes and repeated checks of stable facts.

## Remaining capabilities

Apply the same [adoption criteria](docs/boundary.md#what-to-share) to each capability. Add only what the caller needs. Keep parked and legacy paths on hold. Existing binding and lifetime guarantees still apply to every call.

- [ ] **Binding compatibility.** Edits: Rust declarations, generated bindings and host adapters. Derive bindings from Rust and reject ABI drift and stubs before dispatch. Distinguish denial, absence and stale files.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
