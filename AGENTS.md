# native-boundary

Move reusable decisions into the library so callers can delete their copies. Fix guidance and contracts before plans, then code. Label proposals. Report surprises to the user and fix the guidance that missed them.

| Before you | Read and apply |
|---|---|
| Choose a design | Keep only product requirements and main parts in [HLD](HLD.md). Define [ownership and recovery](docs/boundary.md#state-and-lifetime) in the design. |
| Import or migrate a consumer | [Check the launcher and loaded binary](docs/boundary.md#package-adoption). The wrong binary can mimic ABI drift. |
| Generate or replace bindings | [Trace each required root, type and symbol](docs/compatibility.md#proof-of-coverage) through target selection, generation and installed use. Test [different protocols with identical signatures](docs/compatibility.md#one-owner-per-fact). Separate [coverage, adoption and removal](docs/compatibility.md). |
| Design, test or measure a binding | [Release exposure](docs/boundary.md#release-exposure). Even unused fallbacks can reveal details. Trading efficiency for less exposure requires opt-in. |
| Change an API or callback | Check [installed clients](docs/boundary.md#package-adoption) in both upgrade orders. A mismatched loader must fail before acquisition. Check inference, JS misuse, tree-shaking and size. Describe current behavior in [README](README.md). |
| Change a contract, check or defect marker | Read [verification](docs/boundary.md#verification). Check passing tests too. Remove assertions that require the defect. Keep independent controls and mark missing guarantees. |
| Benchmark, measure memory, cite figures or change defaults | Apply [methods and exclusions](docs/measurements.md). Cite figures only from there. Preserve `bench/` byte for byte. [Count avoidable work](docs/measurements.md#avoidable-work) before tuning. |

## Choose work by adoption

**Reproduce the last unresolved caller failure first.** It outranks tooling, new features and hypothetical misuse. Separate injected faults from reachable failures. Fix shared and local causes. Check for loss, replay and invalid handles through the next call. A failed design alone cannot disprove the need.

Before ranking work, check delivery order, real entry points and permissions (`.private/consumers.md` where available). Search beyond familiar loaders. Future or paused uses can challenge a design but never count as adoption or authorize integration. Take the first eligible delivery per package. Skip only the blocked integration.

[Decide what to share](docs/boundary.md#what-to-share) separately for selection, retry and cleanup. Generalize even one caller's variant. Replace qualifying copies together. Reconsider when a use, failure or premise changes.

**Before ordering deliveries**, trace each installed caller from input through release, including warnings after success. Name the decision each caller deletes at open, acceptance and delivery. Keep its failure cases, migration and package checks together. If a local patch or silent fallback can pass, rewrite the task. Require a predecessor only if the call would break without it.

**Write the ordinary call first.** Name the answer, effects and owner. Try deletion, reuse and a narrower result before adding a part. Restructure separately only to remove a specific obstacle. State the earliest result that would support or overturn the choice. Keep the constraint, alternatives and reason beside the deciding code.

## Calls and recovery

**Keep policy out of adapters.** Never probe a forbidden route. Prove [automatic selection](docs/boundary.md#how-a-call-chooses-its-path) by changing one deciding fact on the ordinary call. Forced calls bypass selection. Before claiming parity, [check](docs/boundary.md#verification) affected snapshots, in-place changes, reuse and native wakes.

**Before changing a loader, retry, fallback or warning**, read [opening a binding](docs/boundary.md#opening-a-binding). Trace effects from the first input read through promise resolution and handoff. Count opens, submissions and releases even on cancellation. Errors cannot prove attempts. [Separate execution from collection](docs/boundary.md#when-another-attempt-is-safe). A short buffer never authorizes replay. Never repeat an uncertain effect. Reserve recovery capacity within the original budget.

**Pin live state to its owner.** [Prepare inputs before handle lookup](docs/boundary.md#preserve-the-answer). Test [interruptions across opens and transports](docs/boundary.md#verification). Only live calls may collect. Check [handle transfer, reply release and owner death](docs/boundary.md#who-cleans-up) separately. Never free storage while anyone can still access it.

## Rules

- **Every tracked file is public.** Keep private names, local paths, machine details and personal data in ignored `.private/`. Add private names to `.private/leak-tokens`.
- **Run `bun run check` alone.** Never pipe it. Only its direct exit status counts. Name empty suites. Keep automatic test discovery even when Rust has no tests. Test generated bindings in installed consumers.
- Observe completion directly. A delay or a passing retry cannot establish correctness.
- **No exception or panic crosses the boundary.** Keep `unsafe` in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
