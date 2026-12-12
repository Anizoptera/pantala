# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. The [design](docs/boundary.md) proposes mechanisms within them. Each application keeps its engine policy.

## Implementation

The [development calls](docs/measurements.md#complete-replies) justify one [TypeScript reader](docs/boundary.md#synchronous-utf-8-replies). Keep existing wire formats, synchronous calls and transport selection. No Rust counterpart, new transport default or production dependency follows from these cases.

- [ ] **Decode the final write.** Edits: TS reader and host tests. On Bun and Node distinguish empty from detached, a valid subview from an overrun into adjacent bytes and malformed UTF-8 from intact BOM, NUL and non-BMP text. Reject invalid counts even if slicing would succeed.
- [ ] **Protect the committed batch.** Edits: development bridge and native reply owner. Exclude competing executions across opens until copy or discard. Interrupt growth, reenter and close. Check every ID and the next create. Fail on replay, substitution or retained output after disposal.
- [ ] **Collect the state update once.** Edits: headless adapter and result storage. Match the JS result and updated arguments in place. A failed operation must never read a previous reply. Reject changed size or owner before publishing changes.
- [ ] **Keep the selected text stable.** Edits: selection producer and shared text reader. Assemble once on overflow. Interrupt with a different selection. Reject a second short write, preserve empty success and release on abandonment. Keep frame and error reads working without recursive error handling.
- [ ] **Integrate the local pack.** Edits: TS subpath, development manifests and package checks. Install the exact artifact in both consumers. Verify packed types, invalid JS calls, import isolation, size and ordinary dispatch with native available and unavailable. Replace duplicate final reads only after equivalent complete calls pass the [verification rules](docs/boundary.md#verification). Keep native code out of JS-only clients.

## Only when a caller needs more

These are separate implementation scopes. None blocks a synchronous byte reply. Apply the [extraction rule](AGENTS.md) independently. Keep parked and legacy paths on hold.

- [ ] **Binding and recovery.** Edits: host adapters and diagnostics. Derive bindings from Rust and reject ABI drift before dispatch. Distinguish [denial, absence and stale files](docs/measurements.md#runtime-permissions). Exercise recovery, restored access, shared opens, stub refusal and close during open. Reject forbidden probes and repeated checks of stable facts.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets or private releases.** Edits: adapters, features and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied. For [private builds](docs/boundary.md#optional-release-privacy), catch a planted disclosure and check failure messages on every eligible route.
