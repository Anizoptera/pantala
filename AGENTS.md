# native-boundary

Minimize the total work to deliver the caller's answer in either direction. Read `HLD.md` before any design work and `ROADMAP.md` before choosing work.

**Before ranking an extraction**, trace two independent callers through success, failure and cleanup. Name the shared decision, who owns it and which code each caller could delete. If the overlap ends on one side, keep it there. Never invent work across the boundary to justify a package. See HLD P3 and `.private/consumers.md` where available.

**Write the ordinary call first.** Name the answer, effects and owner. Before adding a part, name the promise that fails without it and test what would disprove the need. Delete avoidable work on both sides before tuning. Tidy first only to remove a specific obstacle.

**Keep policy out of adapters.** Run the same selection and recovery rules headlessly and through the ordinary call. Change one deciding fact, break the preferred path and check what actually ran. A forced route bypasses the decision. Never probe a path the application forbids.

**Before retry or fallback**, trace effects from the first input read. A short buffer alone cannot authorize replay. Separate execution from collection. Never replay an uncertain effect. Reserve capacity for promised recovery within the original budget. Pin live state to its owner and check the next result. Matching binaries and successful calls can hide a wrong answer.

**Before release**, establish who can still access the resource. Never free live storage. Account for owner death without a final callback. For release builds check what the shipped interface and failures reveal.

## Rules

- **Every tracked file is public.** Never commit private project names, local paths, machine details or personal data; keep them in `.private/` (gitignored). Add new private names to `.private/leak-tokens`.
- **Before citing or changing a default, read `docs/measurements.md`.** Copy figures only from there. A default needs a measured public call including selection and cleanup, scoped to host, version and input class. Label unmeasured choices `(not run)`.
- **Run `bun run check` alone, never through a pipe, and read its exit directly.** Only that result establishes gate status. Name empty test lanes. A passing build cannot establish route correctness.
- **Measuring live JS memory: `heapStats().heapSize + extraMemorySize` after `Bun.gc(true)`, retention as growth over many kept items; never `bun:jsc` `memoryUsage().current`,** which misread live objects here.
- **Before using a benchmark, run `git check-attr deprecated -- <file>` on driver and cases.** Read the warnings in `docs/measurements.md`. Prove the final report rejects a missing route and a wrong answer of the right type. Keep `bench/` byte-identical for reproduction. Never ship a probe or rank a broken case. A changed program needs a new study and replacement figures.
- **Before exposing a primitive**, check inferred caller types and plain JS misuse. Prove tree-shaking and size for its Cargo feature and TS subpath (HLD P2). Keep non-obvious constraints, alternatives and reasons inside the implementation they govern.
- **No exception or panic crosses the boundary;** `unsafe` stays in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
