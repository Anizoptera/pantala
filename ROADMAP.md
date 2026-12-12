# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. The [design](docs/boundary.md) proposes mechanisms within them. Each application keeps its engine policy.

## One batch — retire the retrying text reader

Use one native build for frame, selection and diagnostic reads. Start with [ordinary reads and resize](docs/measurements.md#complete-replies), then interrupt delivery. Require the original bytes without repeating the operation. Reject corrupt replies and check the next call after each failure.

Keep development calls synchronous and wire compatible. Preserve transport policy and legacy prefixes. No production dependency or public Rust export.

### One frame per presentation

The view owns the last successful capture. An unfinished read owns its reply.

- [ ] **Stop reads from painting.** Edits: native frame producer and driver. Keep the capture returned on open and each successful render. With a key or press pending, require the old rows and colors, then the new values after render. Count one paint per presentation and none per read.
- [ ] **Preserve cells across resize.** Edits: both drivers. Read before and after rendering each resize, shrinking and growing. Require the previous cells and dimensions until presentation succeeds, then the new ones. Reject missing cells even when the row count matches.
- [ ] **Finish the original frame.** Edits: frame delivery and driver. Force growth and present shorter and longer views during collection. Require the original rows without repainting. Discard an interrupted reply and read the next frame. Try combining text at ordinary capacity separately.

### Complete text or an explicit failure

- [ ] **Keep the original selection.** Edits: selection producer and driver. Start with the [observed overflow](docs/measurements.md#complete-replies). Assemble once. Keep the bytes with the [call owner](docs/boundary.md#who-owns-a-pending-reply) until copy or discard. Clear, expand and substitute equal-length text during collection. Require the original bytes, including empty success. Abandon collection and prove the next selection works.
- [ ] **Reject incomplete reads.** Edits: local text reader. Check [final counts and encoding](docs/boundary.md#validate-the-final-write) before slicing. Force a second short write with a valid prefix, then corrupt a complete payload. Neither may reach the caller as text.
- [ ] **Preserve the initial failure.** Edits: diagnostics and open failure path. Fail diagnostic collection both on open and after a call. Require the original operation and failure, no recursive lookup and an independent next error.

## Share only a check that survives the local fixes

Compare batch, state, selection and frame at their final writes. Count a shared reader once. Exclude operation-specific status, ownership and recovery. Apply the [extraction rule](AGENTS.md) before either task. Stop if only platform decoding remains or sharing adds work to private exact buffers.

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
