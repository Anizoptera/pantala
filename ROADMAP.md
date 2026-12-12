# Roadmap

Deliver the same answer, effects and cleanup at minimum total cost on Bun and Node.

The [caller contract](HLD.md) sets the limits. The [design](docs/boundary.md) proposes mechanisms within them. Each application keeps its engine policy.

## Research first

- [ ] **Find the work to remove.** Compare a generator batch, a headless state update and selected text through their existing development APIs. Try direct host values, a known output bound and [collecting a reply](docs/boundary.md#deliver-a-complete-byte-reply). Count crossings, recomputations and copies. Keep native execution where it is the subject of the test.
- [ ] **Locate the shared obligation.** Check the next generator ID, changed arguments and empty or changing selections. Count executions separately from copies. Two of these calls already share a reader. Apply the [extraction rule](AGENTS.md) to the work still duplicated. If only length validation recurs, stop there. If nothing qualifies, keep the concrete calls local.

## Implementation after research

Proceed only for an unmet need. Skip any step whose failure cannot occur on the chosen path.

- [ ] **Solve one concrete call.** Edits: caller adapter and checked spans. Reuse the Rust declaration. Preserve wire format and synchronous behavior. Catch ABI drift before dispatch. Vary empty, exact and short output. Reject unsafe spans, invalid lengths and truncated text.
- [ ] **Prove reuse on the other calls.** Edits: reply handling, selection and host tests. Hold capacity fixed and change whether execution committed. Check the decision with controlled facts and ordinary inputs. Reenter before copy or fail allocation. Reject a repeated effect, swapped reply or leaked storage. Share only the decision that survived all cases.
- [ ] **Package only the shared part.** Edits: Cargo feature, TS subpath and package checks. Replace empty test lanes with [meaningful checks](docs/boundary.md#verification) at first export. Try ordinary and invalid callers against packed types and runtime behavior. Compare unused, isolated and combined imports for size and initialization.

## Defaults and adoption

- [ ] **Choose by delivered cost.** Edits: caller comparisons and [measurements](docs/measurements.md). Reject incomplete or wrong results before ranking. Compare automatic dispatch to the cheapest equivalent call. Include the [private build](docs/boundary.md#optional-release-privacy) when requested.
- [ ] **Remove duplicate mechanics.** Edits: manifests and consumer adapters. Install exact artifacts from isolated local registries. Verify parity, recovery and cost with native available and unavailable before removing copies. Preserve development-only and legacy restrictions.

## Conditional work

Bring a capability into its first justified call. Apply the same proof before sharing it.

- [ ] **Binding.** Edits: host adapters and diagnostics. Distinguish [denial, absence and stale files](docs/measurements.md#runtime-permissions) by cause and safe next action. Check automatic recovery, restored access, shared opens, isolated stub refusal and close during open. Reject forbidden probes and repeated checks of stable facts.
- [ ] **State and lifetime.** Edits: handles and storage. Reject stale or foreign handles even when [IDs collide](docs/measurements.md#binding-identity). Exhaust slots without evicting live owners. Fail transfer, close during use and interrupt cleanup. Reopen twice after forced death where resources survive.
- [ ] **Values, text and trees.** Edits: representation adapters. Compare existing arrays, columns, direct values, text and trees in both directions. Check [fidelity](docs/boundary.md#preserve-the-answer) against original documents and [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- [ ] **Async and Rust requests to JS.** Edits: delivery and cancellation. Saturate byte and item limits. Race pause, abort, reentry, listener registration, wake disarm, iterator return and late replies. Catch lost progress, duplicate settlement and premature reuse.
- [ ] **Other routes and targets.** Edits: adapters and builds. Compare JS → Rust tape, direct writers, Wasm, Windows and Linux x64 against concrete needs. Deno last, with FFI and addon access allowed and denied.
