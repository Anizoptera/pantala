# Roadmap

Open work only. `HLD.md` owns the design; tasks name HLD primitives by name, never by number. Each DoD is the evidence that closes the task.

Order: intake first, because P3 (build only with two consumers) can drop primitives; then foundations, because no primitive can be judged without its bench and gate.

## 0. Intake

- [ ] **I1 Consumer inventory.** List every boundary user and which primitives it needs (private names stay in `.private/`). DoD: each HLD primitive has two named consumers or moves to non-goals (P3).
- [ ] **I2 Source survey.** Read the existing boundary code in each consumer (a versioned binary boundary crate, a napi transport with cancellation, generated TS bindings, a C host-values shim) and record per primitive which existing code is adopted whole. DoD: an adopt/replace line per primitive, with its reason.

## 1. Foundations

- [ ] **B1 Runnable benches.** `bench/` holds the programs behind `docs/measurements.md`, copied unchanged; they still take the original paths and build steps from their headers. Make them run from this repository with one command, each cell checking its output against a reference and one planted wrong cell per study. DoD: the command reruns every study and its figures fall within the recorded ranges, or the difference is recorded with its host and version.
- [ ] **G1 Gate.** `bun run check` already runs oxlint, oxfmt, the type check, `bun test`, Clippy and `cargo test`; add a tree-shake and size check per primitive. DoD: a planted defect turns each lane red.
- [ ] **C1 Codegen** (HLD: Codegen from Rust). DoD: a layout change in Rust fails the TS type check until regenerated.

## 2. Primitives (each: cargo feature + subpath export + tree-shake and size row)

- [ ] **L1 Loader and transport ladder** with one `dlopen` per capability module. DoD: the same call passes on every rung in Bun and Node, the loader reports its rung, and a bundle importing one capability contains none of the others' symbols.
- [ ] **L2 Stub refusal.** Settles the 145 vs 161 napi export conflict by reading the host binary. DoD: a build importing a stub symbol fails.
- [ ] **H1 Handles and errors as values.** DoD: a closed or double-closed handle returns an error value; a panic in an export and in a worker job each come back as an error status, never an abort or a silent dead thread.
- [ ] **P1 Payload routes** for synchronous calls. DoD: each route's figure in `docs/measurements.md` reproduces through the package's wrappers.
- [ ] **S1 Strings out.** DoD: 2-, 3- and 4-byte UTF-8 round-trip in every cell.
- [ ] **R1 Records out.**
- [ ] **T1 Trees out**, chosen by what the producer holds. DoD: every simdjson example document matches `JSON.parse` of its text, integer-like keys included.
- [ ] **A1 Async bulk completion, cancellation and back-pressure.** DoD: a cancelled batch completes exactly once through its doorbell with the count done and its finished prefix correct; submits beyond the in-flight cap wait.
- [ ] **K1 Process lifetime and shutdown.** DoD: an outstanding job holds the process open; SIGTERM, SIGINT, SIGHUP, an uncaught error and `exit` each reach `shutdown()` exactly once.
- [ ] **M1 Memory ownership and boundary guards.** DoD: each measured failure in `docs/measurements.md` (detached buffer, `ptr()` of an empty view, zero-length view, plain `ArrayBuffer`) has a test showing the wrapper's handling.

## 3. Migration

- [ ] **X1** Each consumer moves onto the package and deletes its own copy. DoD: no boundary code left in the consumer.

## Later (unmeasured)

- Deno support, last of all hosts because it has almost no demand: `Deno.dlopen` and napi rungs, measured like Bun's.
- JS → Rust tape; `node:ffi` against napi in Node; WASM rung; a zero-copy writer; Windows and Linux x64 builds; fuzz and Miri lanes, required before release.
