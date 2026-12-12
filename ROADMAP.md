# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. Each application keeps its engine policy. Improve each consumer independently and maintain reusable fallback decisions here. Keep parked and legacy paths on hold.

## Remaining capabilities

Apply the [adoption criteria](docs/boundary.md#what-to-share) to each capability. Existing binding and lifetime guarantees apply to every call.

- [ ] **Binding compatibility.** Edits: Rust declarations, generated bindings and host adapters. Derive bindings from Rust and reject ABI drift and stubs before dispatch. Distinguish denial, absence and stale files.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.

## Shared recovery

- [ ] **Replace repeated decisions when independent callers qualify.** Edits: shared implementation, exports and adopting callers. The [session handoff](docs/measurements.md#session-handoff) has one submission owner. [Collecting retained bytes](docs/boundary.md#synchronous-utf-8-replies) cannot authorize another submission. Reopen when callers can remove the same decision about [eligible routes](docs/measurements.md#shared-dependencies), [retry](docs/boundary.md#when-another-attempt-is-safe) or [cleanup](docs/boundary.md#who-cleans-up). Require [packed adoption](docs/boundary.md#what-to-share) with each caller's promises intact.
