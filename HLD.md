# native-boundary — high-level design

A Rust crate and a TypeScript package that move data and work between JavaScript (Bun, Node) and Rust through the fastest measured route for each payload, picking the fastest transport each host offers and falling back down a ladder without losing capability.

## Requirement (maintainer, restated)

- Extract the best reusable primitives for the JS ↔ Rust boundary into one project: a TypeScript npm package and a Rust crate, both tree-shakeable (one cargo feature and one subpath export per primitive).
- The design is an adaptive capability-join superset with fallback ladders: compose complementary transports and encodings, select per host and per call, and never lose a useful capability; a fallback states the capability it loses.
- Everything already learned (design, measurements, benches) is handed off here so the implementation can happen later from this repository alone.

## Why a separate project

Several projects each carry their own boundary code (a versioned binary boundary crate, a napi transport with cancellation, generated TS bindings, ad hoc `bun:ffi` calls). Each copy re-learns the same failures (byte offsets that cut non-ASCII text, a panic crossing `extern "C"`, a callback that does not hold the process open) and each is measured separately or not at all. One project lets every fix and measurement reach every consumer. It only pays off if consumers migrate onto it and delete their copy (ROADMAP X1); a consumer keeping its copy is the main risk.

## Principles

- **P1 Measured choice.** Every default (transport, encoding, string handling) is chosen by a recorded measurement scoped to its host, version and input class (`docs/measurements.md`). An unmeasured route is labelled so.
- **P2 One primitive, one import.** Using one primitive never ships or initialises another: a cargo feature and a TS subpath export per primitive, each with a tree-shake and size check.
- **P3 Two consumers rule.** A primitive is built only when at least two consumers need it.
- **P4 Errors as values.** No exception or panic crosses the boundary; failures come back as typed values.
- **P5 Unsafe concentrated.** All `unsafe` lives in a small audited module behind safe functions.

## What callers get

Callers import plain typed functions and classes, get values or typed errors, and can await, cancel or stream long work without knowing native code is involved. Rust owns the work and the state; calls carry numbers, handles and bytes. Work longer than a few microseconds never runs on the JS thread. Why: a synchronous FFI call costs 1–2 ns, so the call is never the cost; converting values is (1000 records: 260 µs as JSON, 0.6 µs as typed-array columns), and so is blocking the JS thread.

## Primitives

Figures and their scope: `docs/measurements.md`. Codegen and stub refusal are build tooling and ship no runtime code; every other primitive is one cargo feature and one TS subpath export.

1. **Codegen from Rust.** A build step emits symbol descriptors, struct offsets (`core::mem::offset_of!`), sizes, error codes and TS types. Why: a hand-copied layout drifts silently and a wrong offset reads wrong bytes with no error.
2. **One `dlopen` per capability module.** Each TS subpath opens the library with only its own symbols. Why: a bundler cannot split one descriptor object literal, so one module listing every symbol ships every symbol. Cost: a second `dlopen` of the same library is 27–31 µs and returns the same instance, so Rust statics are shared.
3. **Loader and transport ladder, chosen per capability, not per host.** One cdylib exports plain C functions and `napi_register_module_v1`, linked with `dynamic_lookup`; loading it both ways gives one instance with shared state (measured in Bun). Rungs and what each loses:

   | Host | Default | Fallback | What the fallback loses |
   |---|---|---|---|
   | Bun | `bun:ffi` (1–2 ns per call; works under `--no-addons`) | napi where it measured faster (long non-ASCII strings in; an object holding one long string) or carries what FFI cannot (`NaN`, `-0`, `BigInt`, `Map`, typed arrays, lone surrogates inside objects) | nothing; costs a 21 ns call floor |
   | Node | napi | `node:ffi` (present in Node 26.13.1, experimental; speed not run) | per-value JS object building |
   | Bun `--no-addons` | FFI only | none | JS object building; napi-only values |
   | Deno (last target: almost no demand) | `Deno.dlopen` (present in Deno 2.9.8 with `Deno.UnsafeCallback`; needs `--allow-ffi`; speed not run) | napi, if Deno loads the addon (unverified) | not run |
   | any | WASM `(not run; candidate)` | — | native threads, the doorbell, host memory sharing (not run) |

   `cc()` is never a rung: it compiles for 7.6–9.7 ms per process. The loader reports the rung it took.
4. **Build-time stub refusal.** The build refuses a binary importing a libuv or napi symbol that the target host exports only as a stub or abort; the export list is read from the host binary, never from a recorded list.
5. **Handles, never raw pointers.** A native object is slot index + generation counter, crossing as `f64` (exact to 2^53); a stale or double-closed handle returns an error value instead of reading freed memory. Cost 1.82–1.84 ns against 1.54–1.55 ns for a raw pointer. JS wraps it in a class with `close()` and `[Symbol.dispose]`.
6. **Errors as values.** Each export returns an `i32` status from one Rust error enum and writes results to out-parameters; every exported body and every worker job runs inside `catch_unwind`, because a panic unwinding into `extern "C"` aborts the process and a panic on a worker kills that thread silently. JS sees `{ ok: true, value } | { ok: false, error }`.
7. **Payload routes for synchronous calls.** Scalars as arguments (use `i64_fast`/`u64_fast`; `i64` crosses as `BigInt`); fixed-shape options as one reused `#[repr(C)]` buffer (7–9 ns against 754 ns as JSON); number arrays held in `Float64Array` from the start; strings by direction, content class and whether the text may hold U+0000 (raw figures: `docs/measurements.md` "Strings"; 1 KB and 64 KB measured, under 1 KB not run):

   | Text | In (JS → Rust) | Out, no U+0000 | Out, may hold U+0000 (pointer + length) |
   |---|---|---|---|
   | ASCII | `TextEncoder.encodeInto` a reused buffer | up to 1 KB `new CString(p, 0, n)` or napi `latin1` (tied); 64 KB napi `latin1` | `new CString(p, 0, n)` |
   | Mostly ASCII | napi `utf16` or `encodeInto` (tied) | `cstring` return | `new CString(p, 0, n)` or napi `utf8` (tied) |
   | Non-ASCII | napi `utf16` | `cstring` return | `TextDecoder` over `toArrayBuffer(p, 0, n)` |
8. **Strings out with UTF-16 offsets.** One decoded text plus end offsets counted in UTF-16 units (one per UTF-8 lead byte, plus one more for a 4-byte lead); JS takes each field with `slice`. Never byte offsets (they cut non-ASCII text with no error). A slice pins its whole parent text and costs about 16 B more live than a separately decoded string: decode per record when few records outlive the batch, or detach a kept field by decoding it again or using it as an object key (`concat("")` and `toWellFormed()` do not detach).
9. **Records out.** Known shapes: Rust fills typed-array columns and a JS loop builds object literals (3.7–4.1 ns per `{a,b,c}` record); napi only for values typed arrays cannot carry.
10. **Trees out, chosen by what the producer holds.** Measured on simdjson's 11 example documents:
    - Rust holds a tree ⇒ generic tape: 1.09–4.50x faster than serialising the tree to JSON (5.7–9.9x on uniform records).
    - Rust holds only text ⇒ hand the text to `JSON.parse`. Parse-then-tape was slower on every document (serde_json 2.29–4.03x, sonic-rs 1.18–1.77x), and even a tape writer costing nothing would gain at most 1.02–1.75x, on 7 of 11.
    - Rust holds both ⇒ tape, 1.10–1.92x faster on 10 of 11, but up to 1.88x the live memory on string-heavy documents.
    - Tape layout (`bench/trees/src/lib.rs` `tape_out`, walker `bench/trees/trees.ts` `walk`): u32 ops; tags 0 f64, 1 string, 2 object (count, then key index and value per member), 3 array (count, values), 4 true, 5 false, 6 null; each distinct key once per call in its own text.
    - Keys become property keys one at a time (`Object.keys({[k]: 0})[0]`): `Object.keys` of one object holding all keys lists integer-like keys first and misnumbers the table, giving wrong values.
11. **Async bulk completion.** One submit call per batch; Rust writes into JS-owned arrays and rings a threadsafe doorbell per chunk (1.1–1.6 ns per job over `dlopen` at 1000 per batch, napi 0.65–1.13 ns, against 150 ns with a promise per job; a bell costs about 0.5 µs, so a chunk must hold far more work); one promise per job only where callers need it (doorbell + drain). Long work is exposed as an async iterator of ready ranges.
12. **Cancellation.** An `AbortSignal` calls a synchronous `cancel(batch)`; the worker checks the flag every `check` jobs and completes through the normal doorbell with the count done. `check` = acceptable delay ÷ job time.
13. **Back-pressure.** Jobs in flight are capped by the memory each holds; the Rust queue is otherwise unbounded (1 000 000 per-job promises grew the process by 44–341 MB).
14. **Process lifetime and shutdown.** A ref is held while any job is outstanding (a threadsafe `JSCallback` does not hold Bun open, and results were lost). One idempotent native `shutdown()` (stop, complete queued jobs as cancelled, join, flush, release) is reached from one JS `shutdown(reason)` wired to signals, uncaught errors and `exit`, and from napi env cleanup; required work never sits in a finalizer or `Drop`, since most process endings run neither.
15. **Memory ownership.** Three modes, chosen per output: Rust gives the buffer (`toArrayBuffer` with a deallocator; GC frees it), Rust lends it (view valid until the next call), JS owns it (Rust writes into a reused `Uint8Array`). Rust copies or owns any JS buffer it keeps past the call.
16. **Boundary guards.** The wrappers handle every measured failure: a detached buffer arrives as a null pointer; `ptr()` of a detached or empty view returns a `TypeError` object; a zero-length view is non-null with length 0; a plain `ArrayBuffer` throws.

## Non-goals (for now)

- JS → Rust tape (unmeasured).
- A zero-copy writer.
- Windows and Linux x64 binaries until a consumer needs them.

## Open decisions

- `open:` Bun's napi export count. One source states 145 `napi_*` exports on Bun 1.4.0; a `dyld_info` read of Bun 1.4.5 counted 161. Decide by reading the target host binary at build time (Build-time stub refusal), never a recorded list.
- `open:` package and crate names. `native-boundary` is a working name; it was unregistered on npm and crates.io (both returned 404, 2026-12-12).
- `open:` whether `node:ffi` (Node 26, experimental) or napi is Node's default for each capability; nothing on `node:ffi` was measured.
- `open:` whether WASM earns a rung: no consumer has asked for it and nothing was measured.
- `open:` whether the generic tape and records primitives share one crate feature (decide by P2: name a caller using both).

## Risks

- Bun minor versions change FFI and napi contracts (1.4 turned `CString` into a plain string): pin and test per version.
- Concentrated unsafe code is a single point of failure: fuzz and Miri lanes are required before release.
- Migration: a consumer keeping its own copy defeats the project.
