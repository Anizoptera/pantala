# native-boundary

Read [HLD](HLD.md) first. Only the maintainer rules on caller impact, risks, commitments and permissions. Ask before changing them or filling gaps. Move reusable decisions into the library so callers delete their copies. Fix guidance and contracts before plans, then code. Report surprises to the user and fix the missed trigger.

**Every tracked file and commit message is public.** Keep private names, local paths, machine details and personal data in ignored `.private/`. Cite private sources by stable alias only. Map each alias in `.private/consumers.md`. Register private names and distinctive path fragments in `.private/leak-tokens`. Relative links can omit the project name. Review the commit for details no token covers.

| Before you | Read and apply |
|---|---|
| Design or review | HLD holds only rulings and main parts. Label proposals. Define [handoffs and recovery](docs/boundary.md#who-decides-what). Vary the owner or generation. Recheck caller failures. Trace borrowed rules to [sources](docs/measurements.md#lifecycle-sources) and back. Apply here. Reading grants no edit rights. |
| Change shared operation, loader or buffer rules | Test assumptions against [native and Wasm](docs/compatibility.md#wasm-bindings). Separate code, state, storage and view lifetimes. Count effects during initialization. |
| Import or migrate a consumer | [Check the launcher, resolved module and loaded binary](docs/boundary.md#package-adoption). A package can import itself and hide a broken archive. The wrong binary can mimic ABI drift. |
| Generate or replace bindings | [Trace required roots, types and symbols](docs/compatibility.md#proof-of-coverage) from target to installed use. [Interrupt publication](docs/boundary.md#package-adoption). Cross old and new wire readers and writers. Vary [types behind names](docs/boundary.md#generating-bindings) and [protocols behind signatures](docs/compatibility.md#one-owner-per-fact). Separate [coverage, adoption and removal](docs/compatibility.md). |
| Design, generate, pack, test or measure bindings | Enforce [exposure limits](docs/boundary.md#release-exposure) before emission and across shipped artifacts, unused fallbacks and reachable errors. Only consumers can trade efficiency for less exposure. |
| Change an API or callback | Test [installed clients](docs/boundary.md#package-adoption) in both upgrade orders. Compare rebuilt bundles with old controls. Reject incompatible package pairs before loader entry. Check inference, JS misuse, tree-shaking and size. For [callbacks](docs/boundary.md#native-calls-to-js), close during registration and return. Document shipped behavior in [README](README.md). |
| Change a contract, test, check or defect marker | [Keep only checks that catch a distinct caller failure](docs/boundary.md#verification). Remove the required effect and require failure. Check forbidden effects per call. Distinguish failures where evidence first differs. Mark missing guarantees. |
| Benchmark, measure memory, cite figures or change defaults | Apply [methods and exclusions](docs/measurements.md) before using [benchmark tables](docs/benchmarks.md). Cite figures only from those sources. Preserve `bench/` byte for byte. [Count avoidable work](docs/measurements.md#avoidable-work) before tuning. |

## Choose work by adoption

**Before choosing or reporting priorities**, check the current order against [caller needs](HLD.md), ordinary entry points beyond familiar loaders and permissions (`.private/consumers.md` if present). Paused and prospective callers inform design only.

**Read each checkbox alone. Could the old client or a local patch pass?** Attach that check to the [installed operation](docs/boundary.md#package-adoption) it protects. Name adopters and decisions deleted or calls gained. Disable the shared path where each client consumes it, including generation for embedded copies. Detect its absence even on successful fallback.

**Start with the last caller failure.** Reproduce trigger and effect before tooling or features. [Injection](docs/boundary.md#verification) proves handling only. Fix shared causes at their origin and local bypasses in the same delivery. Keep repaired cases as controls. Check loss, replay and handle lifetime through next use. A failed design leaves the need open.

[Decide what to share](docs/boundary.md#what-to-share) separately for selection, retry and cleanup. Generalize even one caller's variant. Replace every qualifying copy. Reconsider when a use, failure or premise changes.

**Same result, different safe actions?** Trace direct and fallback calls through release and warnings. Vary only the deciding fact. Fix the first handoff that loses it. Define its writer, representation and expiry there. [Sharing a host](docs/boundary.md#opening-a-binding) does not imply shared ownership.

**Before blocking work on a proposal, remove it from the caller's path.** Trace [build inputs through installation and failure](docs/boundary.md#package-adoption), including generated and embedded copies. Use existing permissions and no unapproved exports. Schedule surviving work independently.

**Check the order against dependencies.** Put prerequisites before use. Migrate incompatible callers together per installation. Pair each [promise and failure](docs/boundary.md#verification) with edits and evidence at first risk. Omit a caller or host with its tests. The gap must show. Remove optional inputs separately. Check links, combinations, adoption and deletion independently. Keep evidence in measurements.

**Write the ordinary call first.** Name the answer, effects and owner. For each [public choice](docs/boundary.md#what-to-share), name what callers lose without it. Try deletion, reuse and a narrower result. Restructure separately only to remove a specific obstacle. State what would support or overturn the choice first. Keep constraints, alternatives and reasons beside the deciding code.

## Calls and recovery

**Changing async submission, cancellation or close?** Interrupt [handoff before receipt](docs/boundary.md#closing-with-work-in-flight). For shared work cancel one waiter, then the last. Vary retry rights. Hold shutdown and last use in turn. Require owner evidence before release. Cancellation or stale handles can hide live work.

**Changing a copy, collector or stream?** [Break each output separately](docs/boundary.md#validate-the-final-write). Check destinations, collection and release rights even on success. [Lose delivery](docs/boundary.md#delivery-and-observation). For acknowledged pulls require replay after inspection, then progress after acknowledgement.

**Opening, reopening or switching routes?** Before dispatch, including shutdown, verify [state access even without handles](docs/boundary.md#handle-arguments) and [the receiving binding's schema](docs/compatibility.md#foreign-calls). Vary protocol, command and reply codes separately under identical symbols.

**Keep policy out of adapters.** Never probe a forbidden route. [Vary a live input on one client](docs/boundary.md#verification). Preserve fixed choices and route labels. Reopening tests startup. Forced calls bypass selection. Check [loss per answer](docs/boundary.md#how-a-call-chooses-its-path) independently of routing. Verify affected snapshots, in-place changes, reuse and native wakes before claiming parity.

**Changing a loader, cache, retry, fallback or warning?** Read [opening a binding](docs/boundary.md#opening-a-binding). Trace input effects through promise resolution and handoff. At startup and first use, [fail cleanup and reenter from loaders and warnings](docs/boundary.md#verification) with a working alternate. Pending work cannot authorize retry. Count opens, submissions and releases even on cancellation. Errors cannot prove attempts. [Separate execution from collection](docs/boundary.md#when-another-attempt-is-safe). Never replay on a short buffer alone or repeat an uncertain effect. Reserve recovery capacity within the original budget.

**Pin live state to its owner.** [Prepare inputs before handle lookup](docs/boundary.md#preserve-the-answer). [Interrupt calls across opens and transports](docs/boundary.md#verification) with shared and separate state. Only live calls may collect. Check [handle transfer, reply release and owner death](docs/boundary.md#who-cleans-up) separately. Never free storage while anyone can still access it.

## Rules

- **Run `bun run check` alone.** Never pipe it. Only its direct exit status counts. Name empty suites. Keep automatic test discovery even when Rust has no tests. Test generated bindings in installed consumers.
- Observe completion directly. A delay or a passing retry cannot establish correctness.
- **No exception or panic crosses the boundary.** Keep `unsafe` in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
