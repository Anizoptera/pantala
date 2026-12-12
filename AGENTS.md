# native-boundary

Minimize the total work to deliver the caller's answer in either direction. Read `HLD.md` before any design work and `ROADMAP.md` before choosing work.

**Start at the caller.** Identify the result, effects, owner and required cleanup. Eliminate unnecessary crossings. Where one remains, prove automatic choice and recovery through the ordinary call, including failure of the preferred route. A fast forced route alone proves neither.

**Before retry or release**, establish what already happened and who can still access the resource. Never repeat an uncertain mutation or free live storage. Account for owner death without a final callback. For release builds check what the shipped interface and failures reveal.

## Rules

- **Every tracked file is public.** Never commit private project names, local paths, machine details or personal data; keep them in `.private/` (gitignored). Add new private names to `.private/leak-tokens`.
- **Before citing or changing a default, read `docs/measurements.md`.** Copy figures only from there. A default needs a measured public call including selection and cleanup, scoped to host, version and input class. Label unmeasured choices `(not run)`.
- **Run `bun run check` alone, never through a pipe, and read its exit directly.** Only that result establishes gate status. Name empty test lanes. A passing build cannot establish route correctness.
- **Measuring live JS memory: `heapStats().heapSize + extraMemorySize` after `Bun.gc(true)`, retention as growth over many kept items; never `bun:jsc` `memoryUsage().current`,** which misread live objects here.
- **Before using a benchmark, run `git check-attr deprecated -- <file>` and read the warnings in `docs/measurements.md`.** Keep `bench/` byte-identical for reproduction. Never ship a probe or rank a broken case. A changed program needs a new study and replacement figures.
- **One primitive, one import:** each primitive is its own cargo feature and its own TS subpath export, and lands with a tree-shake and size check.
- **Build a primitive only with two consumers** (HLD P3).
- **No exception or panic crosses the boundary;** `unsafe` stays in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
