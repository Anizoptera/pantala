# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. The [design](docs/boundary.md) proposes mechanisms within them. Each application keeps its engine policy.

## Protect selected text and the reads that share its adapter

Keep the development calls synchronous and wire compatible. Preserve transport policy and legacy prefix behavior. No production dependency or public Rust export. Use one native build for both tasks.

- [ ] **Keep the original selection.** Edits: selection producer and driver. Start with the [observed overflow](docs/measurements.md#complete-replies). Assemble once. Keep the bytes with the [call owner](docs/boundary.md#who-owns-a-pending-reply) until copy or discard. Clear, expand and substitute equal-length text during collection. Require the original bytes, including empty success. Abandon collection and prove the next selection works.
- [ ] **Reject incomplete reads without losing the original error.** Edits: shared text reader and diagnostics. Check [final counts and encoding](docs/boundary.md#validate-the-final-write) before slicing. Force a second short write and a failed diagnostic. Reject the valid-looking prefix, report the original failure without requesting another diagnostic and verify the next frame and error independently.

## Share only a check that survives the local fixes

Compare batch, state and selection at their actual final writes. Exclude operation-specific status, ownership and recovery. Apply the [extraction rule](AGENTS.md) before either task. Stop if only platform decoding remains or if the proposed check adds work to private exact buffers.

- [ ] **Decode the final write.** Edits: TS reader and host tests. On Bun and Node distinguish empty from detached, a valid subview from an overrun into adjacent bytes and malformed UTF-8 from intact BOM, NUL and non-BMP text. Reject invalid counts even if slicing would succeed.
- [ ] **Integrate the local pack.** Edits: TS subpath, development manifests and package checks. Install the exact artifact in each qualifying consumer. Verify packed types, invalid JS calls, import isolation, size and ordinary dispatch with native available and unavailable. Replace duplicate final reads only after equivalent complete calls pass the [verification rules](docs/boundary.md#verification). Keep native code out of JS-only clients.

## Only when a caller needs more

Add only the capability the caller needs. Keep parked and legacy paths on hold. Existing binding and lifetime guarantees still apply to every call.

- [ ] **Binding and recovery.** Edits: host adapters and diagnostics. Derive bindings from Rust and reject ABI drift before dispatch. Distinguish [denial, absence and stale files](docs/measurements.md#runtime-permissions). Exercise recovery, restored access, shared opens, stub refusal and close during open. Reject forbidden probes and repeated checks of stable facts.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Structured values.** Edits: representation adapters. Preserve [fidelity](docs/boundary.md#preserve-the-answer) in each required direction, including for direct writers and JS → Rust tape. Reject loss against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Additional targets.** Edits: adapters and builds. Exercise required Windows, Linux x64 or Wasm artifacts on target. Deno last, with FFI and addon access allowed and denied.
- [ ] **[Private releases](docs/boundary.md#optional-release-privacy).** Edits: exports, diagnostics and packaging. Catch a planted disclosure and preserve actionable failures on every eligible route.
