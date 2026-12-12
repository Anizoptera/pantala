# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. Each application keeps its engine policy. Improve each consumer independently and maintain reusable fallback decisions here. Keep parked and legacy paths on hold.

## At each consumer change

Check [eligibility](docs/measurements.md#shared-dependencies), [retry](docs/boundary.md#when-another-attempt-is-safe) and [cleanup](docs/boundary.md#who-cleans-up) separately. When [independent callers qualify](docs/boundary.md#what-to-share), replace their matching branches with the packed implementation in the same batch. Edits: shared implementation, exports and adopting callers. Verify each caller's answer, effects and cleanup. Otherwise finish the local repair.

## First batch — keep a live handle with the right binding

Start with one ordinary stateful call. Separately break the preferred open, refuse submission and interrupt delivery after acceptance. Require recovery when permitted, no replay after acceptance and release through the owner. Check the next effect. The [binding switch](docs/measurements.md#binding-identity) was deliberate. Trace whether the caller can actually switch owners before adding a guard.

- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Binding compatibility.** Edits: Rust declarations, generated bindings and host adapters. Derive bindings from Rust and reject ABI drift and stubs before dispatch. Distinguish denial, absence and stale files.

## Other capabilities

Keep the same binding and lifetime guarantees on every call.

- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
