# native-boundary

Move reusable decisions into the library so callers can delete their copies. Fix instructions and contracts before plans, then code. Label proposals. Report surprises to the user and fix the guide that missed them.

**Every tracked file and commit message is public.** Keep private names, local paths, machine details and personal data in ignored `.private/`. Register private names in `.private/leak-tokens`. Review the commit for details no token covers.

| Before you | Read and apply |
|---|---|
| Choose a design | Read [HLD](HLD.md). Keep only product requirements and main parts there. Define [ownership and recovery](docs/boundary.md#state-and-lifetime) in the design. |
| Change shared operation, loader or buffer rules | Test assumptions against [native and Wasm](docs/compatibility.md#wasm-bindings). Separate code, state, storage and view lifetimes. Count effects during initialization. |
| Import or migrate a consumer | [Check the launcher and loaded binary](docs/boundary.md#package-adoption). The wrong binary can mimic ABI drift. |
| Generate or replace bindings | [Trace required roots, types and symbols](docs/compatibility.md#proof-of-coverage) through target selection, generation and installed use. Vary [types behind names](docs/boundary.md#generating-bindings) and [protocols behind signatures](docs/compatibility.md#one-owner-per-fact). Separate [coverage, adoption and removal](docs/compatibility.md). |
| Design, test or measure a binding | [Release exposure](docs/boundary.md#release-exposure). Even unused fallbacks can reveal details. Trading efficiency for less exposure requires opt-in. |
| Change an API or callback | Test [installed clients](docs/boundary.md#package-adoption) in both upgrade orders. Rebuild embedded copies. Reject incompatible pairs before loader entry. Check inference, JS misuse, tree-shaking and size. Document shipped behavior in [README](README.md). |
| Change a contract, test, check or defect marker | Apply [verification](docs/boundary.md#verification). Separate current behavior from replacement guarantees. Keep controls, remove assertions that require a bug and mark missing guarantees. |
| Benchmark, measure memory, cite figures or change defaults | Apply [methods and exclusions](docs/measurements.md) before using [benchmark tables](docs/benchmarks.md). Cite figures only from those sources. Preserve `bench/` byte for byte. [Count avoidable work](docs/measurements.md#avoidable-work) before tuning. |

## Choose work by adoption

**Before choosing or reporting priorities**, read the roadmap at the repository root. Check actual entry points and permissions (`.private/consumers.md` if present). Search beyond familiar loaders. Future or paused uses can challenge a design. They grant no permission or adoption credit.

**Take the first ready delivery per package.** Share the implementation. Give independent upgrades separate tasks and verdicts so one blocked caller cannot stall the others. Migrate all callers that share an incompatible upgrade together.

**Reproduce that delivery's last unresolved caller failure first.** It outranks tooling, new features and hypothetical misuse. Separate injected faults from reachable failures. Fix shared and local causes. Check for loss, replay and invalid handles through the next call. A failed design alone cannot disprove the need.

[Decide what to share](docs/boundary.md#what-to-share) separately for selection, retry and cleanup. Generalize even one caller's variant. Replace every qualifying copy. Reconsider when a use, failure or premise changes.

**Before ranking work**, trace the installed call from input through release and warnings. Separate defects from working rules worth sharing. Hold the visible result fixed and vary the fact that must change the decision. If the interface hides it, fix the contract first.

**Queue only decided work.** Record who stores and changes each fact and when it expires in the design. Keep evidence in measurements. Read each delivery alone. Name callers, prerequisites, edits and decisions removed. Put prerequisites first. Require installed success and failure. A local patch, unused export or silent fallback cannot prove adoption.

**Write the ordinary call first.** Name the answer, effects and owner. Try deletion, reuse and a narrower result before adding a part. Restructure separately only to remove a specific obstacle. State the earliest result that would support or overturn the choice. Keep the constraint, alternatives and reason beside the deciding code.

## Calls and recovery

**Changing a copy or collector?** [Separate writes from release](docs/boundary.md#validate-the-final-write). Break each output in turn. Check every destination and who can still collect.

**Opening, reopening or switching routes?** Before dispatch, including shutdown, verify [state access even without handles](docs/boundary.md#handle-arguments) and [the receiving binding's schema](docs/compatibility.md#foreign-calls). Vary protocol, command and reply codes separately under identical symbols.

**Keep policy out of adapters.** Never probe a forbidden route. Vary one deciding fact on the ordinary call. Test [when selection must change and when it must stay put](docs/boundary.md#verification). Forced calls bypass selection. Before claiming parity, check affected snapshots, in-place changes, reuse and native wakes.

**Before changing a loader, binding cache, retry, fallback or warning**, read [opening a binding](docs/boundary.md#opening-a-binding). Trace effects from the first input read through promise resolution and handoff. At startup and first use, test [failed cleanup and reentry from loaders and warnings](docs/boundary.md#verification). Count opens, submissions and releases even on cancellation. Errors cannot prove attempts. [Separate execution from collection](docs/boundary.md#when-another-attempt-is-safe). Never replay on a short buffer alone or repeat an uncertain effect. Reserve recovery capacity within the original budget.

**Pin live state to its owner.** [Prepare inputs before handle lookup](docs/boundary.md#preserve-the-answer). [Interrupt calls across opens and transports](docs/boundary.md#verification) with shared and separate state. Only live calls may collect. Check [handle transfer, reply release and owner death](docs/boundary.md#who-cleans-up) separately. Never free storage while anyone can still access it.

## Rules

- **Run `bun run check` alone.** Never pipe it. Only its direct exit status counts. Name empty suites. Keep automatic test discovery even when Rust has no tests. Test generated bindings in installed consumers.
- Observe completion directly. A delay or a passing retry cannot establish correctness.
- **No exception or panic crosses the boundary.** Keep `unsafe` in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
