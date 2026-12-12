# native-boundary

Fast, measured JS ↔ Rust boundary primitives: a TypeScript package and a Rust crate. Read `HLD.md` before any design work, `ROADMAP.md` before choosing work, `docs/evidence.md` before citing or changing a default.

## Rules

- **Every tracked file is public.** Never commit private project names, local paths, machine details or personal data; keep them in `.private/` (gitignored). Add new private names to `.private/leak-tokens`.
- **A default needs a measurement** in `docs/evidence.md`, scoped to host, version and input class; an unmeasured choice says `(not run)`.
- **One primitive, one import:** each primitive is its own cargo feature and its own TS subpath export, and lands with a tree-shake and size check.
- **Build a primitive only with two consumers** (HLD P3).
- **No exception or panic crosses the boundary;** `unsafe` stays in one audited module.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
