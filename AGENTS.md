# native-boundary

Read [HLD](HLD.md) first. **Before stating a goal, check even HLD claims against the maintainer's words.** Never infer user requirements from FFI examples or package layout. Ask before changing caller impact, risks, commitments or permissions. Fix guidance and contracts before plans, then code. Report surprises and fix the missed trigger.

**Every tracked file and commit message is public.** Keep private names, local paths, machine details and personal data in ignored `.private/`. Cite private sources by stable alias only. Map each alias in `.private/consumers.md`. Register private names and distinctive path fragments in `.private/leak-tokens`. Relative links can omit the project name. Review the commit for details no token covers.

| Before you | Read and apply |
|---|---|
| Design or review | HLD holds only rulings and main parts. Label proposals. Define [handoffs and recovery](docs/boundary.md#who-decides-what). Vary the owner or generation. Recheck caller failures. Trace borrowed rules to [sources](docs/measurements.md#lifecycle-sources) and back. Apply here. Reading grants no edit rights. |
| Change shared operation, loader or buffer rules | Test assumptions against [native and Wasm](docs/compatibility.md#wasm-bindings). Separate code, state, storage and view lifetimes. Count effects during initialization. |
| Import or migrate a consumer | [Check the launcher, resolved module and loaded binary](docs/boundary.md#package-adoption). A package can import itself and hide a broken archive. The wrong binary can mimic ABI drift. |
| Plan, generate or replace bindings | [Trace required roots, types and symbols](docs/compatibility.md#proof-of-coverage) from target to installed use. Change a [shared field](docs/compatibility.md#shared-types-in-installed-calls) once and check both call directions. [Interrupt publication](docs/boundary.md#package-adoption). Cross old and new wire readers and writers. Vary [types behind names](docs/boundary.md#generating-bindings) and [protocols behind signatures](docs/compatibility.md#one-owner-per-fact). Separate [coverage, adoption and removal](docs/compatibility.md). |
| Design, generate, pack, test or measure bindings | Enforce [exposure limits](docs/boundary.md#release-exposure) before emission and across shipped artifacts, unused fallbacks and reachable errors. Only consumers can trade efficiency for less exposure. |
| Change an API or callback | Test [installed clients](docs/boundary.md#package-adoption) in both upgrade orders. Compare rebuilt bundles with old controls. Reject incompatible package pairs before loader entry. Check inference, JS misuse, tree-shaking and size. For [callbacks](docs/boundary.md#native-calls-to-js), close during registration and return. Document shipped behavior in [README](README.md). |
| Change a contract, test, check or warning | [Keep only checks that catch a distinct caller failure](docs/boundary.md#verification). Remove the required effect and require failure. Check forbidden effects per call. Mark the affected use or result where readers rely on it. Link there instead of maintaining a second list. |
| Benchmark, measure memory, cite figures or change defaults | Apply [methods and exclusions](docs/measurements.md) before using [benchmark tables](docs/benchmarks.md). Trace each verdict to the fields and completion signal that route checks. Carry exclusions into summaries. Cite figures only from those sources. Preserve `bench/` byte for byte. [Count avoidable work](docs/measurements.md#avoidable-work) before tuning. |

## Choose work by what callers gain

**Before choosing or reporting priorities**, open the current work order at the repository root. Check its first deliverables against [caller needs](HLD.md), ordinary entry points beyond familiar loaders and permissions (`.private/consumers.md` if present). Paused and prospective callers inform design only.

**Review each delivery with consumer edits withheld.** Trace the [installed result](docs/boundary.md#package-adoption) through cleanup before switching. Justify dependencies separately at generation, build and use. Adoption requires an authorized switch and a new call or deleted decision per caller. Disable shared behavior where consumed. Fallback can hide its absence.

**Before extending or replacing a path, reproduce its last [caller failure](docs/measurements.md).** For loaders check [retry safety](README.md#when-fallback-is-safe). Distinguish failures where evidence first differs. [Injection](docs/boundary.md#verification) proves handling only. Fix shared causes at origin and local bypasses on adoption. Keep controls through next use. A safe replacement cannot clear a warning on the old path.

[Decide what to share](docs/boundary.md#what-to-share) separately for selection, retry and cleanup. Generalize even one caller's variant. Replace every qualifying copy. Reconsider when a use, failure or premise changes.

**Same result, different safe actions?** Vary one fact through direct calls, fallback, release and warnings. Check [wire names](docs/compatibility.md#rust-to-typescript) in each direction. Fix the first lossy handoff. Define writer, representation and expiry. [Shared hosts](docs/boundary.md#opening-a-binding) need not share ownership.

**Before blocking on a proposal or another delivery, trace the build and call without it**, including embedded copies. Schedule independent work first. Migrate incompatible callers together per installation. A shared package alone does not make callers incompatible.

**Read each task alone, then check what crosses tasks.** Name the caller result, edits and failure that would disprove it. Check [promised order across methods](docs/boundary.md#ordered-operations) at first delivery. Link [shared checks](docs/boundary.md#verification) once. A failed design leaves the need open. Omit a caller or host with its tests and expose the gap. Remove optional inputs separately. Check links, combinations, adoption and deletion independently. Keep evidence in measurements.

**Write the ordinary call first.** Name the answer, effects and owner. For each [public choice](docs/boundary.md#what-to-share), name what callers lose without it. Try deletion, reuse and a narrower result. Restructure separately only to remove a specific obstacle. State what would support or overturn the choice first. Keep constraints, alternatives and reasons beside the deciding code.

## Calls and recovery

**Sharing opens, bounding work or changing async submission, cancellation or close?** Check [waits](docs/boundary.md#execution-and-lifetime) and [full queues](docs/boundary.md#closing-with-work-in-flight) without cancellation. Stop can hide deadlock. Interrupt handoff before receipt. Cancel one waiter, then the last. Separately stop one of two independent calls sharing an executor. Check both effects. Vary retry rights. Hold shutdown and last use in turn. Require owner evidence before release even for stale handles.

**Generating a read, copying, collecting or streaming?** [Prove each read](docs/compatibility.md#which-values-can-be-read) with stale bytes present. [Break each output](docs/boundary.md#validate-the-final-write). Check destinations, collection and release rights even on success. [Lose delivery](docs/boundary.md#delivery-and-observation). On acknowledged pulls require replay after inspection, then progress after acknowledgement.

**Opening, reopening or switching routes?** Before dispatch or shutdown check [input reuse](docs/boundary.md#what-survives-a-refusal), [state access even without handles](docs/boundary.md#handle-arguments) and [receiving schema](docs/compatibility.md#foreign-calls). Vary protocol, command and reply codes separately under identical symbols.

**Keep policy out of adapters.** Never probe forbidden routes. [Vary a live input](docs/boundary.md#verification) without reopening or forcing. Preserve fixed choices and labels. Check [fidelity before cost and loss on delivery](docs/boundary.md#how-a-call-chooses-its-path) separately. Verify snapshots, in-place changes, reuse and native wakes before claiming parity.

**Changing a loader, cache, retry, fallback or warning?** Read [opening a binding](docs/boundary.md#opening-a-binding). Trace input effects through promise resolution and handoff. At startup and first use, [fail cleanup and reenter from loaders and warnings](docs/boundary.md#verification) with a working alternate. Pending work cannot authorize retry. Count opens, submissions and releases even on cancellation. Errors cannot prove attempts. [Separate execution from collection](docs/boundary.md#when-another-attempt-is-safe). Never replay on a short buffer alone or repeat an uncertain effect. Reserve recovery capacity within the original budget.

**Pin live state to its owner through the next use.** [Prepare inputs before handle lookup](docs/boundary.md#preserve-the-answer). [Interrupt calls across opens and transports](docs/boundary.md#verification) with shared and separate state. Only live calls may collect. Check [handle transfer, reply release and owner death](docs/boundary.md#who-cleans-up) separately. Never free storage while anyone can still access it.

## Rules

- **Run `bun run check` alone.** Never pipe it. Only its direct exit status counts. Name empty suites. Keep automatic test discovery even when Rust has no tests. Test generated bindings in installed consumers.
- Observe completion directly. A delay or a passing retry cannot establish correctness.
- **No exception or panic crosses the boundary.** Keep `unsafe` in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
