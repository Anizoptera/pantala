# Roadmap

Deliver the library through real Bun and Node callers. Preserve their answers, effects and cleanup at minimum total cost.

The [caller contract](HLD.md) sets the limits. Improve each consumer independently. Generalize its policies wherever possible and leave only unique choices in the application. Keep parked and legacy paths on hold.

## Choose the next delivery

Resolve caller failures before expanding capabilities. Keep application-only defects with their owner and separate their verdict from the library’s. Rank the work below by what live callers can delete. Name those calls before changing a tool or adapter.

For each, start with ordinary calls through the [packed library](docs/boundary.md#what-to-share). Vary [binding availability](docs/measurements.md#shared-dependencies) and permission independently. Interrupt preparation, [acceptance](docs/boundary.md#when-another-attempt-is-safe) and [release](docs/boundary.md#who-cleans-up). Count native entries, releases and the next effect. A correct answer can hide replay or a leaked handle.

- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
