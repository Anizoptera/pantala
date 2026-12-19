# native-boundary

Read [HLD.md](HLD.md) before design. Keep only the maintainer's rulings and main parts there. Put ownership, stored state and recovery in [the design](docs/boundary.md). Label proposals. Keep [README.md](README.md) accurate for installed callers. Correct these owners before changing work order or code.

**Before choosing work, read [ROADMAP.md](ROADMAP.md).** Take the first eligible delivery. Fix failures on ordinary calls before hypothetical misuse. A hold blocks only the affected integration. Never make one package wait for unrelated coverage in another.

**Before queuing work, trace the installed client from input through release.** For each decision name what callers delete, where the [deciding fact lives](docs/boundary.md#what-survives-a-decision) and what fails if the package is bypassed. Check opening, acceptance and delivery separately. Fold work that passes without the package into the delivery it enables. Settle design and order first. Keep only edits and acceptance in the roadmap.

**Resolve risks inside that delivery.** Start a quality pass with the last unresolved caller failure. Reproduce it before polishing tools or adding another capability. Trace it to the deciding code. Fix losses, replay and handle lifetime across affected consumers, including local repairs that do not generalize. Check the next effect. Distinguish injected failures from reachable defects. If a design fails, keep the need open unless evidence rules it out too.

**Before ranking shared work, check each candidate** (`.private/consumers.md` where available) against its ordinary entry point and current permissions. Search beyond familiar loaders for the same decision. Use prospective and parked paths to challenge the design. Neither authorizes integration or counts as a live use.

**Before leaving policy in a consumer, name what only that application can decide.** Vary its constraints. Generalize even a one-caller variant. Apply [the export test](docs/boundary.md#what-to-share) separately to selection, retry and cleanup. Replace qualifying copies together. Reconsider when a use, failure or premise changes.

Before importing a consumer, follow its build to the owning guide and launcher environment. The wrong library can mimic ABI drift. Before declaring a blocker, trace the selected artifact’s features, link inputs and runtime loads. A launcher may also build an independent component. Preserve provenance and freshness checks. When inputs change concurrently, launch prepared cases on build success. Never count a stale refusal as a carrier failure.

**Write the ordinary call first.** Name the answer, effects and owner. Try deletion, existing facilities and narrower results before adding a part. Name the unmet promise and the earliest observation that would overturn the choice. Restructure separately only to clear a specific obstacle.

**Before generating or replacing bindings**, read [compatibility](docs/compatibility.md). Follow each required root or symbol through target selection, emitted syntax and installed use. A matching signature can hide a missing export. Separate feature coverage, adoption and dependency removal.

**Before designing, testing or benchmarking a binding**, check [what JS and the binary reveal together](docs/boundary.md#release-exposure). An unused fallback can disclose the whole interface. Keep TS small. Trade efficiency for lower exposure only by opt-in.

**Before claiming runtime parity**, [trace each input from load through settlement](docs/boundary.md#verification). Give a forced comparison only its named route. Refuse it and require failure. Repeat through the ordinary call with one route disabled, then all. Credit only the route that delivered. Count effects on ordinary reads and retries.

For snapshots, change live input between publication and read. Require the old answer until the next publication, then the new one. Idle reads hide repeated execution.

For [retained state](docs/boundary.md#synchronous-utf-8-replies), test a real write, refusal and the next call. Include values normalized or omitted in transit. Equal JSON hides replaced objects. [Verify reuse](docs/boundary.md#verification) on the original storage before the next write.

**Keep policy out of adapters.** Run selection and recovery headlessly and through the ordinary call. Forced routes bypass selection. Break the preferred path. Distinguish a [blocked path, failed check and attempted open](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation). Never probe a forbidden path. Before tuning dispatch, [count avoidable work](docs/measurements.md#avoidable-work).

**Before retry or fallback**, trace effects from the first input read. Break acquisition and rollback separately. Count actual attempts, submissions and releases even on cancellation. Never infer them from nested errors. Cancel inside conversion and between attempts. Separate execution from collection. A short buffer cannot authorize replay. Never replay an uncertain effect. Reserve recovery capacity within the original budget.

**Pin live state to its owner.** Trace all access there, including legacy calls. Interrupt delivery through a second open and across [transports sharing state](docs/measurements.md#complete-replies). Check both outcomes and the next effect. Fail cleanup too and require both causes. Keep [independent copies](docs/measurements.md#binding-identity) usable.

**Passing a native handle?** [Prepare inputs before lookup](docs/boundary.md#preserve-the-answer). Interrupt preparation and each yield with close. Count native entries because even a failed call can touch freed memory.

**Returning a handle?** Interrupt [handoff](docs/boundary.md#who-cleans-up) before the caller owns it. Check reply and resource release separately. On success use the handle after reply cleanup. A value-only call misses both failures.

**On a native wake, only a live call may collect.** [Interrupt registration and collection](docs/boundary.md#verification). A settled promise hides late reads.

**Before freeing storage**, establish who can still access it. Never free live storage. Verify [owner death](docs/boundary.md#who-cleans-up) from a survivor without relying on final callbacks.

## Rules

- **Every tracked file is public.** Never commit private project names, local paths, machine details or personal data; keep them in `.private/` (gitignored). Add new private names to `.private/leak-tokens`.
- **Before citing or changing a default, read `docs/measurements.md`.** Copy figures only from there. A default needs a measured public call including selection and cleanup, scoped to host, version and input class. Label unmeasured choices `(not run)`.
- **Run `bun run check` alone, never through a pipe, and read its exit directly.** Only that result establishes gate status. Name empty test lanes. Keep automatic Rust test discovery. Check generated bindings in their consumers because a generator build cannot prove they work.
- **Measuring live JS memory: `heapStats().heapSize + extraMemorySize` after `Bun.gc(true)`, retention as growth over many kept items; never `bun:jsc` `memoryUsage().current`,** which misread live objects here.
- **Before using a benchmark, run `git check-attr deprecated -- <file>` on driver and cases.** Read the warnings in `docs/measurements.md`. Prove the final report rejects a missing route and a wrong answer of the right type. Keep `bench/` byte-identical for reproduction. Never ship a probe or rank a broken case. A changed program needs a new study and replacement figures.
- **Before exposing a primitive**, check real client code against the packed API for inference, JS misuse, tree-shaking and size. Keep non-obvious constraints, alternatives and reasons inside the implementation they govern.
- **Before adding, changing or removing a check**, name the loss other guarantees miss. Keep only checks that distinguish it from valid changes within the [feedback limits](docs/boundary.md#verification). Preserve automatic discovery for empty suites. Observe completion directly. A delay or passing retry proves nothing.
- **Known defect?** Mark the affected cases in `.gitattributes` and failing Bun assertions with `test.todo`. Assert the caller's lost guarantee. Keep a working control. Run `bun test --todo` on that file and inspect each mismatch. An unrelated throw can satisfy `test.failing`. Remove each marker only with its passing fix.
- **No exception or panic crosses the boundary;** `unsafe` stays in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
