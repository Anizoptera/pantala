# Roadmap

Open work only, in order. Each task's DoD is the evidence that closes it. `HLD.md` owns the design.

## 0. Intake

- [ ] **I1 Consumer inventory.** List every boundary user and which primitives it needs (private names stay in `.private/`). DoD: each primitive in `HLD.md` has two named consumers or is moved to non-goals (P3).
- [ ] **I2 Source survey.** Read the existing boundary code in each consumer (binary boundary crate, napi transport with cancellation, generated TS bindings, a C host-values shim) and record per primitive which existing code is adopted whole. DoD: an adopt/replace line per primitive, with its reason.

## 1. Foundations

- [ ] **B1 Bench harness.** Move the measured benches (records, strings, trees, retention, doorbell) here as `bench/`, with correctness checks per cell and a planted wrong cell. DoD: every figure in `docs/evidence.md` reproduces from one command.
- [ ] **G1 Gate.** `bun run check`: oxlint, oxfmt, typecheck, `cargo clippy`, tests, tree-shake and size checks per primitive. DoD: a red gate on a planted defect in each lane.
- [ ] **C1 Codegen.** Rust definitions emit TS types, layouts and symbol tables. DoD: a layout change in Rust fails the TS typecheck until regenerated.

## 2. Primitives (each: cargo feature + subpath export + size row)

- [ ] **L1 Loader and transport ladder** (HLD primitive 2). DoD: the same call passes on every rung of Bun and Node, and the loader reports its rung.
- [ ] **L2 Stub refusal** (primitive 3). Resolves the 145 vs 161 napi export conflict by reading the host binary. DoD: a build importing a stub symbol fails.
- [ ] **S1 Strings** (primitive 4). DoD: 2-, 3- and 4-byte UTF-8 round-trip in every cell.
- [ ] **R1 Records out** (primitive 5).
- [ ] **T1 Trees out** (primitive 6), choosing by what the producer holds.
- [ ] **A1 Async bulk completion and doorbell** with cancellation (primitive 7). DoD: a cancelled job frees its memory and never calls back.
- [ ] **M1 Memory ownership** rules enforced by API shape (primitive 8).

## 3. Migration

- [ ] **X1** Each consumer moves onto the package and deletes its copy. DoD: no boundary code left in the consumer.

## Later (unmeasured)

- JS → Rust tape; zero-copy writer; Windows and Linux x64 builds; fuzz and Miri lanes before release.
