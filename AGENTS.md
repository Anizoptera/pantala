# native-boundary

Read [HLD](HLD.md) first. Only the maintainer rules on caller impact, risks, commitments and permissions. Ask before changing them or filling gaps. Move reusable decisions into the library so callers delete their copies. Fix guidance and contracts before plans, then code. Report surprises to the user and fix the missed trigger.

**Every tracked file and commit message is public.** Keep private names, local paths, machine details and personal data in ignored `.private/`. Cite private sources by stable alias only. Map each alias in `.private/consumers.md`. Register private names and distinctive path fragments in `.private/leak-tokens`. Relative links can omit the project name. Review the commit for details no token covers.

| Before you | Read and apply |
|---|---|
| Choose or revise a design | Label proposals. Keep only product rulings and main parts in HLD. Define [ownership and recovery](docs/boundary.md#state-and-lifetime). Trace borrowed rules to [their sources](docs/measurements.md#lifecycle-sources) and back. Apply findings here. Reading grants no edit rights. Check which caller failures survive each revised claim. |
| Change shared operation, loader or buffer rules | Test assumptions against [native and Wasm](docs/compatibility.md#wasm-bindings). Separate code, state, storage and view lifetimes. Count effects during initialization. |
| Import or migrate a consumer | [Check the launcher, resolved module and loaded binary](docs/boundary.md#package-adoption). A package can import itself and hide a broken archive. The wrong binary can mimic ABI drift. |
| Generate or replace bindings | [Trace required roots, types and symbols](docs/compatibility.md#proof-of-coverage) from target to installed use. [Interrupt publication](docs/boundary.md#package-adoption). Cross old and new wire readers and writers. Vary [types behind names](docs/boundary.md#generating-bindings) and [protocols behind signatures](docs/compatibility.md#one-owner-per-fact). Separate [coverage, adoption and removal](docs/compatibility.md). |
| Design, generate, pack, test or measure bindings | Enforce [exposure limits](docs/boundary.md#release-exposure) before emission and across shipped artifacts, unused fallbacks and reachable errors. Only consumers can trade efficiency for less exposure. |
| Change an API or callback | Test [installed clients](docs/boundary.md#package-adoption) in both upgrade orders. Compare rebuilt bundles with old controls. Reject incompatible package pairs before loader entry. Check inference, JS misuse, tree-shaking and size. For [callbacks](docs/boundary.md#native-calls-to-js), close during registration and return. Document shipped behavior in [README](README.md). |
| Change a contract, test, check or defect marker | [Keep only checks that catch a distinct caller failure](docs/boundary.md#verification). Remove the required effect and require failure. Check forbidden effects per call. Distinguish failures where evidence first differs. Mark missing guarantees. |
| Benchmark, measure memory, cite figures or change defaults | Apply [methods and exclusions](docs/measurements.md) before using [benchmark tables](docs/benchmarks.md). Cite figures only from those sources. Preserve `bench/` byte for byte. [Count avoidable work](docs/measurements.md#avoidable-work) before tuning. |

## Choose work by adoption

**Before choosing or reporting priorities**, read the root work order. Check [caller needs](HLD.md), entry points beyond familiar loaders and permissions (`.private/consumers.md` if present). Future or paused uses inform design only. They grant no permission or adoption credit.

**Read the first unchecked delivery alone, then with its prerequisites and acceptance criteria.** It must name an [installed operation](docs/boundary.md#package-adoption), never a framework first. Withhold each caller, its tests and optional inputs in turn. Give independent installations separate completion checks. Put each prerequisite before first use. Check promises at first risk in each delivery. Fix failures before extraction. Trace effects before migrating incompatible callers together per installation.

**Reproduce the delivery's last caller failure before polishing tools or adding features.** Name the trigger and effect. [Injected faults](docs/boundary.md#verification) prove handling, never ordinary reachability. Fix shared and local causes. Check loss, replay and invalid handles through the next call. A failed design alone cannot disprove the need.

[Decide what to share](docs/boundary.md#what-to-share) separately for selection, retry and cleanup. Generalize even one caller's variant. Replace every qualifying copy. Reconsider when a use, failure or premise changes.

**Before ranking or assigning work**, find the deciding call. Trace installed direct and fallback paths from input through release and warnings. Factories on one host can [own different results](docs/boundary.md#opening-a-binding). Hold the result fixed and vary the deciding fact. If hidden, fix the contract first.

**Before blocking work on a proposal, remove it from the caller's path.** Trace [build inputs through installation and failure](docs/boundary.md#package-adoption), including generated and embedded copies. Use existing permissions and no unapproved exports. Schedule surviving work independently.

**Before queuing work**, trace each [promise and failure](docs/boundary.md#verification) through delivery and the next read. Queue decided changes with edits, decisions removed and outcomes. Attach checks to the change they judge. Verify each link, combination, adoption and deletion separately. Keep ownership, writers and expiry in design, evidence in measurements.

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
