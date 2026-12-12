# native-boundary

Fast, measured JS ↔ Rust boundary primitives: a TypeScript package and a Rust crate. Read `HLD.md` before any design work, `ROADMAP.md` before choosing work, `docs/measurements.md` before citing or changing a default.

## Rules

- **Every tracked file is public.** Never commit private project names, local paths, machine details or personal data; keep them in `.private/` (gitignored). Add new private names to `.private/leak-tokens`.
- **A default needs a measurement** in `docs/measurements.md`, scoped to host, version and input class; an unmeasured choice says `(not run)`. **Copy every figure from that file, never from memory or a summary:** a recalled figure (a "3.9 ns" no source held) reads exactly like a copied one.
- **`bun run check` is the gate: report green only from that command run alone, its exit read directly** (never through a pipe, never from its tools run one by one).
- **Measuring live JS memory: `heapStats().heapSize + extraMemorySize` after `Bun.gc(true)`, retention as growth over many kept items; never `bun:jsc` `memoryUsage().current`,** which misread live objects here.
- **`bench/` stays byte-identical to the programs behind `docs/measurements.md`;** a changed bench is a new study whose figures replace the old rows.
- **One primitive, one import:** each primitive is its own cargo feature and its own TS subpath export, and lands with a tree-shake and size check.
- **Build a primitive only with two consumers** (HLD P3).
- **No exception or panic crosses the boundary;** `unsafe` stays in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
