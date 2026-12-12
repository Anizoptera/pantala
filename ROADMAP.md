# Roadmap

Deliver the library through real Bun and Node callers. Preserve their answers, effects and cleanup at minimum total cost.

The [caller contract](HLD.md) sets the limits. Improve each consumer independently. Generalize its policies wherever possible and leave only unique choices in the application. Keep parked and legacy paths on hold.

## First batch — put reusable fallback policy in the library

- [ ] **Adopt a typed fallback operation.** Edits: library, exports and independent callers. Vary route permissions, preference and failure lifetime separately. Replace the decisions those inputs control in [qualifying callers](docs/boundary.md#what-to-share) with the packed implementation. Through each ordinary call, disable the preferred route, then all routes. Require the best permitted answer or accurate failure causes, correct cleanup and the expected next effect.

  At the [independent file loader, process binding and schema reader](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation), try replacing the decision to continue or stop after a failed open. Reuse the [observed failures](docs/measurements.md#shared-dependencies). Reject a wrapper that only iterates or duplicates dependency state. Compare [safe retry](docs/boundary.md#when-another-attempt-is-safe) and [cleanup](docs/boundary.md#who-cleans-up) independently. Local fixes alone leave adoption open.

  Close these gaps in every affected consumer with the same delivery, even where ownership stays local.

  - [ ] **Binding compatibility.** Edits: Rust declarations, generated bindings and host adapters. Derive bindings from Rust and reject ABI drift and stubs before dispatch. Distinguish denial, absence and stale files. Keep permitted paths that still work.
  - [ ] **Acceptance and handoff.** Edits: submission, delivery and cancellation. Refuse before acceptance, cancel between attempts and interrupt delivery after acceptance. Recover only when permitted. Never replay an uncertain effect. Release each reply and any unclaimed handle through its owner.
  - [ ] **Handle lifetime.** Edits: handles and storage. Trace reachable owner changes before adding guards. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Close during use and again after release. Stop new calls, drain or cancel accepted work and preserve cleanup failures. Reopen twice after forced death where resources survive.

## Other capabilities

Apply the same adoption, binding and lifetime requirements to each capability.

- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
