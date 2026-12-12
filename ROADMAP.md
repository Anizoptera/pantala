# Roadmap

Deliver the library through real Bun and Node callers. Preserve their answers, effects and cleanup at minimum total cost.

The [caller contract](HLD.md) sets the limits. Improve each consumer independently. Generalize its policies wherever possible and leave only unique choices in the application. Keep parked and legacy paths on hold.

## First batch — recover through the next usable binding and keep the accepting owner

Start with real calls. Interrupt argument preparation, acceptance and release. A successful answer can hide a second submission or use of the wrong owner. Count native entries and releases, then check the next call. Fix reachable ownership failures alongside adoption.

- [ ] **Adopt one typed operation for opening a permitted binding.** Edits: library, exports and [independent file loader, process binding and schema reader](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation). Replace their decisions to continue or stop after a failed open with the [packed implementation](docs/boundary.md#what-to-share). Preserve synchronous and asynchronous opens. Reject a wrapper that only iterates or duplicates dependency state.

  Trace actual attempts through ordinary calls. Vary preference and permissions separately. Require the best permitted answer without trying a forbidden route. Remove the preferred file, recover through its peer, restore the file and require it on the next open. For a process binding, share a common dependency failure across factories but keep other factories usable after one factory fails.

  Replay the [schema failures](docs/measurements.md#shared-dependencies) with addons disabled. Require direct FFI when only the value bridge is missing and no direct open when the shared runtime denies access. Exhaust each caller's permitted routes. Preserve each route's cause without counting a shared failure twice. Check cleanup and the next effect on every path.

  Verify the following in every affected consumer, including local owners. Judge [safe retry](docs/boundary.md#when-another-attempt-is-safe) and [cleanup](docs/boundary.md#who-cleans-up) separately. Local fixes alone leave adoption open.

  - [ ] **Binding compatibility.** Edits: Rust declarations, generated bindings and host adapters. Derive bindings from Rust and reject ABI drift and stubs before dispatch. Distinguish denial, absence and stale files. Keep permitted paths that still work.
  - [ ] **Acceptance and handoff.** Edits: submission, delivery and cancellation. Refuse before acceptance, cancel between attempts and interrupt delivery after acceptance. Recover only when permitted. Never replay an uncertain effect. Release each reply and any unclaimed handle through its owner.
  - [ ] **Handle lifetime.** Edits: handles and storage. Trace reachable owner changes before adding guards. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Close during use and again after release. Stop new calls, drain or cancel accepted work and preserve cleanup failures.
  - [ ] **Worker death.** Edits: process-wide native slots and teardown diagnostic. Two successive workers left readable sessions. Bind each slot to the admitting host. Kill and reopen twice. Require stale keys, rejected late results and an unaffected sibling.
  - [ ] **Last native read.** Edits: Bun wakeup and pending calls. Run direct FFI alone in a worker. Require delivery while a read is outstanding and natural exit after the final wake.

## Other capabilities

Apply the same adoption, binding and lifetime requirements to each capability.

- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
