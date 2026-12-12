# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. The [design](docs/boundary.md) proposes mechanisms within them. Each application keeps its engine policy.

## Next — choose a usable binding without repeating work

Start with [existing recovery evidence](docs/measurements.md#runtime-permissions). A fallback can depend on the very addon that failed. A standalone route can still work. Reuse matching results and run only missing or changed cases.

- [ ] **Trace automatic selection through the first operation.** Compare synchronous binding, schema initialization and asynchronous open. Break a shared dependency, an independent one and both routes. Observe which opens actually ran, cleanup and the next effect. Use forced routes only as controls. Check whether nested selection duplicates work or just delegates it.
- [ ] **Fix reachable failures at their owner.** Edits: consumer loaders and diagnostics. Exclude forbidden probes and repeated checks of stable facts. Preserve independent alternatives, both causes on exhaustion and each caller's retry policy. Exercise restored access, shared opens and close during open where supported. Never retry an operation whose acceptance is uncertain.
- [ ] **Share only the decision callers can remove.** Edits: TypeScript selection logic, package exports and consumer adapters if justified. Compare the simplest local calls with one decision over permitted routes, dependencies and observed failures. If the [extraction criteria](AGENTS.md) fail, keep local improvements and move to the next shared need. Otherwise replace the copies and verify [packed adoption](docs/boundary.md#what-to-share) on Bun and Node.

Challenge the design without reopening parked integrations. For configurable loaders, try supported → unsupported → supported across instances. Require the original route again under unchanged conditions, since fallback can hide wrongful exclusion. Fail cleanup after rejection and check both causes. For prospective server reads, distinguish request cancellation from worker shutdown before assuming binding reuse.

## Remaining capabilities

Apply the same [adoption criteria](docs/boundary.md#what-to-share) to each capability. Add only what the caller needs. Keep parked and legacy paths on hold. Existing binding and lifetime guarantees still apply to every call.

- [ ] **Binding compatibility.** Edits: Rust declarations, generated bindings and host adapters. Derive bindings from Rust and reject ABI drift and stubs before dispatch. Distinguish denial, absence and stale files.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
