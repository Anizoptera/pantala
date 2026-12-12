# native-boundary

Read `HLD.md` before design. Keep only the maintainer's rulings and main parts there. For mechanisms read `docs/boundary.md`. A proposal cannot create a product requirement.

**Before choosing or recommending work, read the current work order at the repository root. Lead with library adoption.** Name the typed operation, the independent callers and which fallback decisions the library takes over. Rewrite a delivery task if it can pass without those callers using the packed implementation.

**Resolve risks inside that delivery.** Start a quality pass with the last unresolved caller failure. Reproduce it before polishing tools or adding another capability. Trace it to the deciding code. Fix losses, replay and handle lifetime across affected consumers, including local repairs that do not generalize. Check the next effect. Distinguish injected failures from reachable defects. If a design fails, keep the need open unless evidence rules it out too.

**Before ranking shared work, check each candidate** (`.private/consumers.md` where available) against its ordinary entry point and current permissions. Search beyond familiar loaders for the same decision. Use prospective and parked paths to challenge the design. Neither authorizes integration or counts as a live use.

**Before leaving policy in a consumer, name what only that application can decide.** Vary its constraints. Generalize the rule and its failure cases even when only one caller needs a variant. A new export needs [separate evidence](docs/boundary.md#what-to-share).

**At each consumer change and before proposing an export, trace what callers can delete** from selection, retry and cleanup separately. Count each decision once across operations and transports. Replace qualifying copies together. Never count a local fix or probe as shared delivery. Revisit a rejected extraction when a use, failure or premise changes.

Before importing a consumer, follow its build to the owning guide and launcher environment. The wrong library can mimic ABI drift. Before declaring a blocker, trace the selected artifact’s features, link inputs and runtime loads. A launcher may also build an independent component. Preserve provenance and freshness checks. When inputs change concurrently, launch prepared cases on build success. Never count a stale refusal as a carrier failure.

**Write the ordinary call first.** Name the answer, effects and owner. Try deletion, existing facilities and narrower results before adding a part. Name the unmet promise and the earliest observation that would overturn the choice. Restructure separately only to clear a specific obstacle.

**Before claiming parity**, [trace each input from load through settlement](docs/boundary.md#verification). Give a forced comparison only its named route. Refuse it and require failure. Repeat through the ordinary call with one route disabled, then all. Credit only the route that delivered. Count effects on ordinary reads and retries.

For snapshots, change live input between publication and read. Require the old answer until the next publication, then the new one. Idle reads hide repeated execution.

For [retained state](docs/boundary.md#synchronous-utf-8-replies), test a real write, refusal and the next call. Include values normalized or omitted in transit. Equal JSON hides replaced objects. [Verify reuse](docs/boundary.md#verification) on the original storage before the next write.

**Keep policy out of adapters.** Run the same selection and recovery rules headlessly and through the ordinary call. Change one deciding fact, break the preferred path and check what actually ran. Forced routes bypass selection. [Count attempts](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation) even on failure. Never probe a path the application forbids.

**Before retry or fallback**, trace effects from the first input read. Cancel inside input conversion and between attempts. Count submissions because a cancelled answer can hide an accepted call. A short buffer alone cannot authorize replay. Separate execution from collection. Never replay an uncertain effect. Reserve capacity for promised recovery within the original budget.

**Pin live state to its owner.** Trace all access there, including legacy calls. Interrupt delivery through a second open and across [transports sharing state](docs/measurements.md#complete-replies). Check both outcomes and the next effect. Fail cleanup too and require both causes. Keep [independent copies](docs/measurements.md#binding-identity) usable.

**Passing a native handle?** [Prepare inputs before lookup](docs/boundary.md#preserve-the-answer). Interrupt preparation and each yield with close. Count native entries because even a failed call can touch freed memory.

**Returning a handle?** Interrupt [handoff](docs/boundary.md#who-cleans-up) before the caller owns it. Check reply and resource release separately. On success use the handle after reply cleanup. A value-only call misses both failures.

**On a native wake, only a live call may collect.** [Interrupt registration and collection](docs/boundary.md#verification). A settled promise hides late reads.

**Before freeing storage**, establish who can still access it. Never free live storage. Verify [owner death](docs/boundary.md#who-cleans-up) from a survivor without relying on final callbacks. For release builds check what the shipped interface and failures reveal.

## Rules

- **Every tracked file is public.** Never commit private project names, local paths, machine details or personal data; keep them in `.private/` (gitignored). Add new private names to `.private/leak-tokens`.
- **Before citing or changing a default, read `docs/measurements.md`.** Copy figures only from there. A default needs a measured public call including selection and cleanup, scoped to host, version and input class. Label unmeasured choices `(not run)`.
- **Run `bun run check` alone, never through a pipe, and read its exit directly.** Only that result establishes gate status. Name empty test lanes. Keep automatic Rust test discovery. Check generated bindings in their consumers because a generator build cannot prove they work.
- **Measuring live JS memory: `heapStats().heapSize + extraMemorySize` after `Bun.gc(true)`, retention as growth over many kept items; never `bun:jsc` `memoryUsage().current`,** which misread live objects here.
- **Before using a benchmark, run `git check-attr deprecated -- <file>` on driver and cases.** Read the warnings in `docs/measurements.md`. Prove the final report rejects a missing route and a wrong answer of the right type. Keep `bench/` byte-identical for reproduction. Never ship a probe or rank a broken case. A changed program needs a new study and replacement figures.
- **Before exposing a primitive**, check real client code against the packed API for inference, JS misuse, tree-shaking and size. Keep non-obvious constraints, alternatives and reasons inside the implementation they govern.
- **Before adding, changing or removing a check**, name the material defect it catches beyond existing guarantees. Keep it only if it distinguishes that defect from valid changes within the [feedback limits](docs/boundary.md#verification). Preserve automatic discovery even when a suite is empty. Observe completion directly. A delay or a passing retry cannot establish correctness.
- **No exception or panic crosses the boundary;** `unsafe` stays in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
