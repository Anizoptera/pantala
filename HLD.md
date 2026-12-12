# native-boundary — high-level design

A Rust crate and a TypeScript package that move data and work between JavaScript (Bun, Node) and Rust at the measured physical limit, picking the fastest transport each host offers and falling back down a ladder without losing capability.

## Requirement (maintainer, restated)

- Extract the best reusable primitives for the JS ↔ Rust boundary into one project: a TypeScript npm package and a Rust crate, both tree-shakeable (one cargo feature and one subpath export per primitive).
- The design is an adaptive capability-join superset with fallback ladders: compose complementary transports and encodings, select per host and per call, and never lose a useful capability; a fallback states the capability it loses.
- Projects that today carry their own boundary code migrate onto this one rather than keeping a copy.

## Principles

- **P1 Measured choice.** Every default (transport, encoding, string handling) is chosen by a recorded measurement scoped to its host, version and input class (`docs/evidence.md`). An unmeasured route is labelled so.
- **P2 One primitive, one import.** Using one primitive never ships or initialises another: a cargo feature and a TS subpath export per primitive, each with a tree-shake and size check.
- **P3 Two consumers rule.** A primitive is built only when at least two consumers need it.
- **P4 Errors as values.** No exception or panic crosses the boundary; failures come back as typed values.
- **P5 Unsafe concentrated.** All `unsafe` lives in a small audited module behind safe functions.

## Primitives

1. **Codegen from Rust.** Layouts, symbol tables and TS types generated from Rust definitions; JS never hand-types an offset or a symbol signature.
2. **Loader and transport ladder.** One cdylib serves both FFI and napi. Bun: `bun:ffi` → napi. Node: napi → `node:ffi`; FFI only under `--no-addons`. WASM is the floor everywhere. The loader reports which rung it took.
3. **Build-time stub refusal.** The build refuses a binary that imports libuv or napi symbols the target host exports only as stubs (the Bun napi export list is read from the host binary, never assumed).
4. **Strings by content class.** Text handed to JS as one decoded buffer plus UTF-16 unit offsets (never byte offsets: they cut non-ASCII text silently). Documents the slice-retention cost and the detach routes.
5. **Records out.** Known shapes go out as typed columns read by a JS loop.
6. **Trees out.** Unknown shapes are chosen by what the producer holds: a tree ⇒ generic tape; only text ⇒ hand the text to `JSON.parse`; both ⇒ tape, with its memory cost stated.
7. **Async bulk completion.** Native threads complete jobs in bulk and wake JS through one threadsafe doorbell, with cancellation.
8. **Memory ownership.** Who allocates, who frees and when a view into native memory dies, stated per primitive and enforced by the API shape.

## Non-goals (for now)

- JS → Rust tape (unmeasured).
- A zero-copy writer.
- Windows and Linux x64 binaries until a consumer needs them.

## Open decisions

- `open:` Bun's napi export count. One source states 145 `napi_*` exports on Bun 1.4.0; a `dyld_info` read of Bun 1.4.5 counted 161. Decide by reading the target host binary at build time (primitive 3), never a recorded list.
- `open:` package and crate names (`native-boundary` is a working name).
- `open:` whether the generic tape and records primitives share one crate feature (decide by P2: name a caller using both).

## Risks

- Bun minor versions change FFI and napi contracts (1.4 turned `CString` into a plain string): pin and test per version.
- Concentrated unsafe code is a single point of failure: fuzz and Miri lanes are required before release.
- Migration: a consumer keeping its own copy defeats the project.
