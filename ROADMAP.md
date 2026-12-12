# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. The [design](docs/boundary.md) proposes mechanisms within them. Each application keeps its engine policy.

## Verify shared dispatch

- [ ] **Exercise the competing transport.** Edits: development loader and host probe. During FFI growth, call Node-API on the same library and on an independent copy. Require refusal before dispatch only for the shared owner. Check the original IDs and each owner's next ID. A generic delivery failure must fail this check.

## Protect the caller's answer

Fix the state update first because it writes back to caller objects. Both [readers](docs/measurements.md#complete-replies) must enforce [ownership](docs/boundary.md#who-owns-a-pending-reply) and [final write checks](docs/boundary.md#validate-the-final-write) at the development entry point. Preserve synchronous behavior, wire compatibility and transport policy. These calls justify no production dependency or matching Rust export.

- [ ] **Collect the state update once.** Edits: headless adapter and result storage. Match the JS result and update the original arguments in place from one execution. Fail after a success, replace the reply with one of equal length through another open and abandon a read. Reject stale or changed replies before any write. Check unchanged arguments on failure and the next update.
- [ ] **Keep the selected text stable.** Edits: selection producer and existing text reader. Assemble once on overflow. Clear, expand or replace the selection between reads. Require the original text. Reject a clipped or substituted answer. Preserve empty success, frame reads, bounded error reporting and cleanup on abandonment.

## Extract only what both readers can remove

Apply the [extraction rule](AGENTS.md) to the finished readers. Skip both tasks unless the same check can be removed from independent consumers. A shared platform decode alone is insufficient.

- [ ] **Decode the final write.** Edits: TS reader and host tests. On Bun and Node distinguish empty from detached, a valid subview from an overrun into adjacent bytes and malformed UTF-8 from intact BOM, NUL and non-BMP text. Reject invalid counts even if slicing would succeed.
- [ ] **Integrate the local pack.** Edits: TS subpath, development manifests and package checks. Install the exact artifact in both consumers. Verify packed types, invalid JS calls, import isolation, size and ordinary dispatch with native available and unavailable. Replace duplicate final reads only after equivalent complete calls pass the [verification rules](docs/boundary.md#verification). Keep native code out of JS-only clients.

## Only when a caller needs more

Add only the capability the caller needs. Keep parked and legacy paths on hold. Existing binding and lifetime guarantees still apply to every call.

- [ ] **Binding and recovery.** Edits: host adapters and diagnostics. Derive bindings from Rust and reject ABI drift before dispatch. Distinguish [denial, absence and stale files](docs/measurements.md#runtime-permissions). Exercise recovery, restored access, shared opens, stub refusal and close during open. Reject forbidden probes and repeated checks of stable facts.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
