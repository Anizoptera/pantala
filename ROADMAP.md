# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. The [design](docs/boundary.md) proposes mechanisms within them. Each application keeps its engine policy.

## Protect the caller's answer

Losing a [committed batch](docs/measurements.md#complete-replies) can invite a second mutation. Apply the [delivery contract](docs/boundary.md#synchronous-utf-8-replies) through each development entry point. Preserve synchronous behavior, wire compatibility and transport policy. These calls justify no production dependency or matching Rust export.

- [ ] **Protect the committed batch.** Edits: development bridge and [reply owner](docs/boundary.md#who-owns-a-pending-reply). Require every ID and the correct next create on direct and short returns. Interrupt growth with allocation failure, close or reentry through either open. Preserve promised recovery. On terminal failure report effects and the safe next action. Reject replay, substitution and abandoned storage.
- [ ] **Collect the state update once.** Edits: headless adapter and result storage. Match the JS result and updated arguments in place. Fail a request after success and interrupt collection with an equal-length replacement. Reject stale or changed replies before modifying any argument.
- [ ] **Keep the selected text stable.** Edits: selection producer and existing text reader. Avoid assembling the same selection twice on overflow. Change it between reads. Reject a clipped or substituted answer. Preserve empty success, frame reads, bounded error reporting and cleanup on abandonment.

## Extract only what both readers can remove

Enforce [final write checks](docs/boundary.md#validate-the-final-write) in each call above. If only a platform decode remains common, stop without a new export. Otherwise apply the [extraction rule](AGENTS.md) to the shared checks alone.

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
