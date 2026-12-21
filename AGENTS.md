# native-boundary

Read [HLD](HLD.md) first. **Before stating a goal or making it a condition of success, check it against the maintainer's words.** An example can expose a missing capability. It cannot require a package, input form or user count. Decide implementation details from the HLD and measured caller outcomes. Ask before changing caller impact, risks, commitments or permissions. Fix guidance and contracts before plans, then code.

**Every tracked file and commit message is public.** Keep private names, local paths, machine details and personal data in ignored `.private/`. Cite private sources by stable alias only. Map each alias in `.private/consumers.md`. Register private names and distinctive path fragments in `.private/leak-tokens`. Relative links can omit the project name. Review the commit for details no token covers.

| Before you | Read and apply |
|---|---|
| Design or review | HLD holds only rulings and main parts. Label proposals. Define [handoffs and recovery](docs/boundary.md#who-decides-what). Vary the owner or generation. Recheck caller failures. Trace borrowed rules to [sources](docs/measurements.md#lifecycle-sources) and back. Apply here. Reading grants no edit rights. |
| Plan, probe or change loaders, calls or buffers | Check [native data and functions](docs/compatibility.md#exported-data) and [Wasm](docs/compatibility.md#wasm-bindings). Separate code, state, storage and view lifetimes. [Count initialization effects](docs/measurements.md#native-initialization). On each host prove the answer beyond entry and reach the intended failure past earlier checks. |
| Import or migrate a consumer | [Trace the launcher, resolved module and loaded binary](docs/boundary.md#package-adoption). Preserve package resolution in scratch. Test installs from an outside client with competing aliases. Self-imports hide packaging errors. The wrong binary can mimic ABI drift. |
| Plan, generate or replace bindings | [Trace required roots, types and symbols](docs/compatibility.md#proof-of-coverage) to installed use. Check [Cargo keys, trait users and downstream generators](docs/compatibility.md#when-declarations-feed-another-generator). Change a [shared field](docs/compatibility.md#shared-types-in-installed-calls) once and check both call directions. [Interrupt publication](docs/boundary.md#package-adoption). Cross old and new wire readers and writers. Vary [types behind names](docs/boundary.md#generating-bindings) and [protocols behind signatures](docs/compatibility.md#one-owner-per-fact). Separate [coverage, adoption and removal](docs/compatibility.md). |
| Design, generate, pack, test or measure bindings | Enforce [exposure limits](docs/boundary.md#release-exposure) before emission and across shipped artifacts, unused fallbacks and reachable errors. Only consumers can trade efficiency for less exposure. |
| Change an API or callback | Check [installed clients](docs/boundary.md#package-adoption) for upgrade safety, inference, JS misuse, tree-shaking and size. [Break the alternate's signature](docs/boundary.md#matching-a-call) even when strict assignment passes. For [callbacks](docs/boundary.md#native-calls-to-js), vary the calling thread and delivery mode separately. Check the answer in native code and close during registration, queued delivery and return. [Either side can finish first](docs/measurements.md#callback-delivery). Document shipped behavior in [README](README.md). |
| Change a contract, test, check or warning | [Keep only checks for distinct caller failures](docs/boundary.md#verification). Break each route separately before merging checks. Require failure on missing or forbidden effects per call. Mark affected uses or results where readers rely on them. Link there instead of maintaining a second list. |
| Benchmark, measure memory, cite figures or change defaults | Apply [methods and exclusions](docs/measurements.md) before using [benchmark tables](docs/benchmarks.md). Preserve measured programs byte for byte. Match the tool to the runtime. Check what each route validates and when. Carry exclusions into summaries. Cite figures only from those sources. [Count avoidable work](docs/measurements.md#avoidable-work) before tuning. |

## Choose work by what callers gain

**Before choosing or reporting priorities**, open the root work order. Lead with library adoption. Start with the first unresolved failure on a permitted caller path. Name the typed operation, independent callers and decisions they can delete. Check [caller needs](HLD.md), ordinary entry points beyond familiar loaders and permissions (`.private/consumers.md` if present). Paused and prospective callers inform design only.

**Before reporting a study or review**, give each independent caller failure one repair whose acceptance rejects it and admits the valid case. Attach hypotheses to the decisions they could change. Keep evidence and limits with the rule. Research grants no migration rights.

**Write the ordinary call first.** Trace its answer, effects and owner from the installed entry through [open](docs/boundary.md#opening-a-binding), delivery, rollback and release. Before adding a path, name the unmet promise. Where a client exists, run it under the same restrictions. A working alternative proves no gap.

**Before extending or replacing a path, reproduce its last [caller failure](docs/measurements.md).** For loaders check [retry safety](README.md#when-fallback-is-safe). Distinguish failures where evidence first differs. [Injection](docs/boundary.md#verification) proves handling only. Fix shared causes at origin and local bypasses on adoption. Keep controls through next use. A safe replacement cannot clear a warning on the old path.

**Before editing a consumer**, vary producer names and codes. [Generalize](docs/boundary.md#what-to-share) reusable ABI handling, selection, retry and cleanup here, even for one caller. Justify exports separately. Pack first, then replace authorized copies. Withhold the installed operation and trace what stops. A green local adapter can bypass the library. Reconsider when a use, failure or premise changes.

**Before deriving, converting or rejecting an argument**, trace both directions through the [actual writer and reader](docs/compatibility.md#which-codec-decides-the-shape). Hold types fixed and vary the codec. Count reads. A precheck can [change the command](docs/measurements.md#command-conversion). [Compare an invalid invocation, a valid error reply and a damaged reply](docs/compatibility.md#who-rejects-a-call). Name who decides and what reaches the caller. Generated outputs can agree on the same omission.

**Reuse the caller's declaration.** At generation, open, dispatch and release, trace each deciding fact to its author, next owner and expiry. Vary one fact through direct calls, fallback, release and warnings. If identical records require different actions, fix the first lost distinction. Keep fixed facts out of live selection.

**Before splitting work, withhold the later task.** Check the [promised interface](docs/boundary.md#resolving-the-interface) at handoff, including inherited, optional, nested and constructible members. Accept a missing unrelated export. Reject a missing requirement or incompatible owners. A shared cache must satisfy every borrower. Report [roots, callable paths and instance members](docs/boundary.md#matching-a-call) separately. Split selection only where [ordering](docs/boundary.md#ordered-operations) and all other promises allow it.

**Before queuing implementation**, settle what callers, sources or probes can decide. Keep investigations and proposals needing approval out of delivery. Link to design, measurements and [shared checks](docs/boundary.md#verification) at their owners. A failed design leaves the need open.

Withhold each dependency before ordering work. Batch shared edits. Deliver each capability or repair with its first installed caller. Require joint upgrades only when mixed versions break a promise. Give each task a result, inputs, edit targets and a failure only the changed artifact can rule out.

**[Prove adoption per decision](docs/boundary.md#what-to-share).** First use an outside client without consumer edits. Emit its declarations for exported wrappers. Type checking alone misses private types escaping through inference. On authorized adoption disable each packed use separately, including embedded copies. Vary route and caller order. Trace who decided even on success. A package-wide failure hides bypasses. Probes and local repairs never count.

## Calls and recovery

**Before requiring a cache or waiters**, change a dependency between calls. Which success or failure survives? Who may close what? Neither async nor a [shared host](docs/boundary.md#opening-a-binding) implies a shared acquisition.

**Sharing opens, bounding work or changing submission, cancellation or close?** Check [waits](docs/boundary.md#execution-and-lifetime) and [full queues](docs/boundary.md#closing-with-work-in-flight) without cancellation. Stop can hide deadlock. Count copies before refusal and [stops at each recipient](docs/measurements.md#cancellation-across-the-boundary). A cancelled result can hide ongoing work. [Interrupt handoff and isolate cancellation through failed rollback](docs/boundary.md#verification) for shared waiters and independent calls.

**Generating a read, copying, collecting or streaming?** [Prove each read](docs/compatibility.md#which-values-can-be-read) with stale bytes present. [Break each output](docs/boundary.md#validate-the-final-write). Check destinations, collection and release rights even on success. [Lose delivery](docs/boundary.md#delivery-and-observation). On acknowledged pulls require replay after inspection, then progress after acknowledgement.

**Opening, reopening or switching routes?** Before dispatch or shutdown check [input reuse](docs/boundary.md#what-survives-a-refusal), [state access even without handles](docs/boundary.md#handle-arguments) and [receiving schema](docs/compatibility.md#foreign-calls). Vary protocol, command and reply codes separately under identical symbols.

**Keep policy out of adapters.** Never probe forbidden routes. [Vary a live input](docs/boundary.md#selection-and-recovery-checks) without reopening or forcing. Preserve fixed choices and labels. Check [fidelity before cost and loss on delivery](docs/boundary.md#how-a-call-chooses-its-path) separately.

**Changing a loader, cache, retry, fallback or warning?** Trace [acquisition through handoff](docs/boundary.md#opening-a-binding). Force each route alone, then remove the preferred dependency in the caller's ordinary order. Compare actual entries and releases with reported choices. A successful answer can come from the wrong route. Recheck a denial after restoring access. Object identity cannot prove grant expiry. [Fail cleanup and reenter](docs/boundary.md#selection-and-recovery-checks) at startup and first use with a working alternate. Count entries and releases even on cancellation. Errors cannot prove attempts. [Separate execution from collection](docs/boundary.md#when-another-attempt-is-safe). Never retry pending or uncertain effects or replay on a short buffer alone. Reserve recovery capacity within the original budget. [Lose a constructor return](docs/measurements.md#shared-dependencies) after publication. Count owners and use a sibling.

**Pin live state to its owner through the next use.** Reject closed owners before [preparing inputs](docs/boundary.md#preserve-the-answer). Look up handles afterward. Cancel or close each input owner during the last method lookup. Require zero native entries. After a lost receipt check the outer retry decision and attempt close. After failed delivery count reply and handle releases separately. Apply [ownership and delivery checks](docs/boundary.md#ownership-and-delivery-checks) across opens and transports, including snapshots, updates, reuse and late wakes. Interrupt both release orders with [owner death](docs/boundary.md#who-cleans-up). Never free storage before the owner confirms last access.

## Rules

- **Run `bun run check` alone.** Never pipe it. Only its direct exit status counts. Name empty suites. Keep automatic test discovery even when Rust has no tests. Test generated bindings in installed consumers.
- Observe completion directly. A delay or a passing retry cannot establish correctness.
- **No exception or panic crosses the boundary.** Keep `unsafe` in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
