# native-boundary

Correct the contract before scheduling work or changing code. Label proposals. If behavior surprises you, alert the user and fix the guidance that missed it.

| Before you | Read and apply |
|---|---|
| Make a design choice | Read [HLD](HLD.md). Keep only product rulings and main parts there. Put ownership and recovery in [the design](docs/boundary.md#state-and-lifetime). |
| Import or migrate a consumer | [Package adoption](docs/boundary.md#package-adoption). Check the launcher and loaded artifact. A wrong binary can mimic ABI drift. |
| Generate or replace bindings | [Compatibility](docs/compatibility.md). Trace each required root, type or symbol through target selection, emitted code and installed use. For recovery, test [identical signatures with different protocols](docs/compatibility.md#one-owner-per-fact). Separate coverage, adoption and dependency removal. |
| Design, test or measure a binding | [Release exposure](docs/boundary.md#release-exposure). Even unused fallbacks can reveal details. Trading efficiency for less exposure requires opt-in. |
| Expose an API | Verify inference, JS misuse, tree-shaking and size in real clients. Keep [README](README.md) accurate for installed users. |

**Choose work by adoption.** Read the root work order. Take the first eligible delivery per package. A hold blocks only that integration. Never wait for unrelated coverage.

Reproduce the last unresolved caller failure before tooling or features. Ordinary failures outrank hypothetical misuse. Separate injected faults from reachable failures. Fix shared and local causes across callers. Check for loss, replay and invalid handles through the next call. A failed design alone cannot disprove the need.

Before ranking candidates, check ordinary entry points and current permissions (`.private/consumers.md` where available). Search beyond familiar loaders. Prospective and paused uses can expose design gaps. Neither counts as adoption or permits integration.

Apply [what to share](docs/boundary.md#what-to-share) separately to selection, retry and cleanup. Generalize even a single caller's variant. Replace qualifying copies together. Reconsider when a use, failure or premise changes.

Before scheduling a change, trace each installed caller from input through release, including warnings after success. At open, acceptance and delivery, name the decision each caller deletes and how to detect a bypass. Resolve design and order first. Keep prerequisites, migration and package checks with the delivery they enable.

**Write the ordinary call first.** Name the answer, effects and owner. Try deletion, reuse and a narrower result before adding a part. Restructure separately only to remove a specific obstacle. State the earliest result that would support or overturn the choice. Keep the constraint, alternatives and reason beside the deciding code.

## Calls and recovery

**Keep policy out of adapters.** Never probe a forbidden route. Prove [automatic selection](docs/boundary.md#how-a-call-chooses-its-path) by changing one deciding fact on the ordinary call. Forced calls bypass selection. Before claiming parity, [check](docs/boundary.md#verification) affected snapshots, in-place changes, reuse and native wakes.

**Before retry, fallback or loader diagnostics**, read [opening a binding](docs/boundary.md#opening-a-binding). Trace effects from the first input read. Count opens, submissions and releases even on cancellation. Errors cannot prove attempts. [Separate execution from collection](docs/boundary.md#when-another-attempt-is-safe). A short buffer never authorizes replay. Never repeat an uncertain effect. Reserve recovery capacity within the original budget.

**Pin live state to its owner.** [Prepare inputs before handle lookup](docs/boundary.md#preserve-the-answer). Test [interruptions across opens and transports](docs/boundary.md#verification). Only live calls may collect. Check [handle transfer, reply release and owner death](docs/boundary.md#who-cleans-up) separately. Never free storage while anyone can still access it.

## Rules

- **Every tracked file is public.** Keep private names, local paths, machine details and personal data in ignored `.private/`. Add private names to `.private/leak-tokens`.
- **Before using benchmarks, measuring memory, citing or changing defaults**, read [methods and exclusions](docs/measurements.md). Cite figures only from there. Preserve `bench/` byte for byte. [Count avoidable work](docs/measurements.md#avoidable-work) before tuning. Measure defaults from selection through cleanup on public calls by host, version and input class. Mark unmeasured choices `(not run)`.
- **Run `bun run check` alone.** Only its direct exit status counts. Never pipe it. Name empty suites. Preserve automatic Rust test discovery. Test generated bindings in installed consumers.
- **Before adding, changing or removing a check**, name the loss other guarantees miss. Keep only checks that distinguish it from valid changes within the [feedback limits](docs/boundary.md#verification). Preserve automatic discovery for empty suites. Observe completion directly. A delay or passing retry proves nothing.
- **Known defect?** Mark the affected cases in `.gitattributes` and failing Bun assertions with `test.todo`. Assert the caller's lost guarantee. Keep a working control. Run `bun test --todo` on that file and inspect each mismatch. An unrelated throw can satisfy `test.failing`. Remove each marker only with its passing fix.
- **No exception or panic crosses the boundary.** Keep `unsafe` in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
