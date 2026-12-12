# native-boundary — high-level design

Let Bun and Node callers keep their typed functions while a Rust crate and a TypeScript package share the work of moving values, managing lifetimes and choosing the fastest measured route that preserves the call's meaning.

## Scope

- Extract the best reusable primitives for the JS ↔ Rust boundary into one project: a TypeScript npm package and a Rust crate, both tree-shakeable (one cargo feature and one subpath export per primitive).
- The design is an adaptive capability-join superset with fallback ladders: compose complementary transports and encodings, select per host and per call, and never lose a useful capability; a fallback states the capability it loses.
- Consumers keep domain types, protocols, business errors, distribution policy and the choice to offer a native engine. The package owns the reusable mechanics below. A parser's exact-number tags, a generator's state transitions and an application's signal policy stay with their owners.
- Use `ROADMAP.md` for work and acceptance checks. Use `docs/measurements.md` for evidence and reproduction. The designs below are proposals. Package performance (not run).

## Why a separate project

Several projects each carry their own boundary code (a versioned binary boundary crate, a napi transport with cancellation, generated TS bindings, ad hoc `bun:ffi` calls). Each copy re-learns the same failures (byte offsets that cut non-ASCII text, a panic crossing `extern "C"`, a callback that does not hold the process open) and each is measured separately or not at all. One project lets every fix and measurement reach every consumer. It only pays off if consumers migrate onto it and delete their copy (ROADMAP X1); a consumer keeping its copy is the main risk.

## Principles

- **P1 Measured choice.** Every default (transport, encoding, string handling) is chosen by a recorded measurement scoped to its host, version and input class (`docs/measurements.md`). An unmeasured route is labelled so.
- **P2 One primitive, one import.** Using one primitive never ships or initialises another: a cargo feature and a TS subpath export per primitive, each with a tree-shake and size check.
- **P3 Two consumers rule.** Build a primitive only when two independent callers need the same contract. Name the code each can delete. Two transports of one operation count once. A benchmark, outside example or possible future port proves no adoption.
- **P4 Errors as values.** No exception or panic crosses the boundary; failures come back as typed values.
- **P5 Unsafe concentrated.** All `unsafe` lives in a small audited module behind safe functions.

## What callers get

Callers import typed functions or classes and receive values or typed errors. Keep bounded synchronous calls synchronous. Run long or unbounded work off the JS thread with cancellation and incremental results where required. Include conversion, queuing, delivery and time blocking JS in the comparison. A fast native call can still make a slow public function.

## What crosses and who owns it

Test the design against two byte operations. A whole-buffer codec can repeat a pure conversion when the destination is short. A generator may already have advanced. Both need a checked destination and a result length. Share that distinction without imposing a common message format.

- **At build time** the consumer declares each operation once in Rust. Derive a descriptor per feature with ABI version, target, symbols, signatures, field offsets, widths, alignment, status codes, buffer direction, lifetime and whether replay is safe. Generate the TS declarations and adapter inputs from it. Compare the loaded artifact's identity and layout against the generated expectation before exchanging data. Changing just an offset need not change a TS type.
- **At load time** the adapter binds a compatible operation in the current JS environment. Keep the chosen route, its dependencies, resource owners and rejection reasons there. Shared library statics can hold process-wide Rust data. JS references, callbacks, pending replies and handles belong to their environment.
- **At call time** the wrapper validates the input span and destination capacity. Rust alone reports a completed length, a short destination with the required length, or a failure. Never interpret empty success as an error. Publish only validated, initialized output.
- **On short output** retry only a declared repeatable operation on unchanged input. For stateful work reserve enough space before committing or retain the completed bytes under a call-specific token. Bind each token to its owner, bytes and length. A short copy keeps it valid. One successful copy or discard releases it, including discard on allocation failure, cancellation or close. A single “last reply” slot breaks under reentry. Cap retained bytes before accepting work. A lost reply after commit means the outcome may be unknown.

The shared crate keeps buffer and layout checks usable under `no_std`. Host integration, allocation and worker support are opt-in. The consumer links the selected features into its artifact. Importing an unrelated subpath must never load that artifact.

### What would change the design

| Caller evidence | Route to compare | Cost that can reverse the choice |
|---|---|---|
| Caller needs only a count, selection or durable ID | Compute it in Rust and return only that result | Repeated follow-up calls and retained native state |
| Caller already holds the answer in JS | Keep the call in JS | Duplicate domain logic or divergent answers |
| Exact output size or cheap upper bound | Reserve once and write directly | Over-allocation across live calls |
| Size expensive to predict | Grow and retry a pure operation, or retain a committed reply | Repeated work versus peak retained bytes and a release obligation |
| Rust already owns the exact bytes | Transfer the allocation, borrow briefly or copy into JS | Finalizer lifetime, reentry or copy cost |
| Only part of a large result is read | Pull chunks or expose a cursor | State lifetime, cancellation and per-read crossings |
| Host needs crash isolation | Use a separate process with framed messages | Startup, copying and ambiguous completion after a disconnect |

These choices compose. For example, a direct write can use a retained reply only on overflow. A cursor can deliver typed columns. A worker can protect JS responsiveness while still sharing a process crash.

## Primitives

Figures and their scope: `docs/measurements.md`. Codegen and stub refusal are build tooling and ship no runtime code; every other primitive is one cargo feature and one TS subpath export.

1. **Codegen from Rust.** Derive layout from the target build (`core::mem::offset_of!`, size and alignment). Keep the descriptor above out of unrelated bundles.
2. **One `dlopen` per capability module.** Open lazily with just that module's symbols. The Bun bundle probe retained unused symbols in a combined descriptor. Dual loading a single `cdylib` with C exports and `napi_register_module_v1` shared statics on the measured host. Test each target before relying on this. Separate artifacts must never exchange state by assumption.
3. **Loader and transport ladder.** Filter routes by consumer policy, installed artifact, host permissions, dependencies and required semantics. Rank the survivors per operation and payload using P1. Report the choice and why other routes failed. If none qualify, return an unsupported capability error.

   | Host | Candidate | Alternative | Constraint |
   |---|---|---|---|
   | Bun | `bun:ffi` for scalar and buffer calls | Node-API for direct JS values or where faster, e.g. long non-ASCII input | Plain C needs an explicit representation for JS values. Compare conversion in both directions. |
   | Bun `--no-addons` | standalone FFI | none established | Reject paths needing an addon even indirectly, e.g. a shim to acquire a JS environment. |
   | Node | Node-API | experimental `node:ffi` where enabled | FFI needs explicit encodings and permission. Package comparison (not run). |
   | Deno | `Deno.dlopen` with `--allow-ffi` | Node-API if compatible | Callback, addon and performance parity (not run). |
   | Any | consumer's WASM implementation | consumer's JS implementation | Recheck copying, state, threads and completion semantics before offering either (not run). |

   Switch on a route-specific failure before dispatch. A corrupt shared artifact invalidates every route using it. Never replay a domain error or a possibly committed mutation. Pin stateful sessions to their owner until close. Keep runtime `cc()` compilation out of the ladder. It would add a compiler dependency to startup (package cost not run).
4. **Build-time stub refusal.** Check actual imports and dynamic lookups against the target binary and matching implementation. Refuse missing or aborting dependencies. Probe uncertain calls in isolated processes before enabling them. An export name alone passed the observed libuv crash case.
5. **Handles, never raw pointers.** JS wraps an opaque ID with `close()` and `[Symbol.dispose]`. Validate a numeric ID as an exactly representable safe integer before conversion. Check owner, kind, slot bounds, occupancy and generation. Allocate from free slots or grow within a limit, then report exhaustion. Close invalidates access immediately. Reclaim after the last in-flight use and retire a slot before generation wrap. See the handle counterexamples in `docs/measurements.md`.
6. **Errors as values.** Generate the C `i32` statuses and JS `{ ok: true, value } | { ok: false, error }` translation from one Rust error enum. Catch JS exceptions inside wrappers and callbacks. Guard Rust exports and worker jobs inside the ABI with [`catch_unwind`](https://doc.rust-lang.org/std/panic/fn.catch_unwind.html) (read 2026-12-12). Poison affected state on panic. Require unwind support for recovery. Aborts, native faults and process death require isolation if the caller must survive them.
7. **Payload routes for synchronous calls.** Pass scalars directly, preserving integer range and JS return type (`i64_fast` and `u64_fast` can return a number or a BigInt). Compare reused `#[repr(C)]` options and producer-owned numeric columns against the caller's existing form, including conversion. Test `NaN`, signed zero, BigInt, missing fields, Map, identity and typed arrays where promised. JSON loses distinctions that a custom encoding or Node-API could preserve. Use raw UTF-16 for unpaired surrogates when required.

   Bun string candidates from the measured input classes in “Strings”. Charge any content scan and allocation. A NUL-terminated route needs proof that the text excludes U+0000.

   | Text | In (JS → Rust) | Out, no U+0000 | Out, may hold U+0000 (pointer + length) |
   |---|---|---|---|
   | ASCII | `TextEncoder.encodeInto` a reused buffer | 1 KB `new CString(p, 0, n)` or napi `latin1` (overlap), 64 KB napi `latin1` | `new CString(p, 0, n)` |
   | Mostly ASCII | napi `utf16` or `encodeInto` (overlap) | `cstring` return | `new CString(p, 0, n)` or napi `utf8` (overlap) |
   | Non-ASCII | napi `utf16` | `cstring` return | `TextDecoder` over `toArrayBuffer(p, 0, n)` |
8. **Strings out with UTF-16 offsets.** For valid UTF-8 count one UTF-16 unit per lead byte plus one more for each 4-byte sequence. Slice decoded JS text at those end offsets. Byte offsets belong on bytes. Preserve U+FEFF at the start of field data. When few fields survive, compare decoding them separately with retaining the parent string. See the retention probe before assuming a slice detaches.
9. **Records out.** For known shapes compare Rust filling typed-array columns against direct Node-API construction. Include a JS loop building object literals only when the caller needs objects.
10. **Trees out, chosen by what the producer holds.** The comparisons below apply to the simdjson examples only. Both benchmark walkers fail additional valid inputs (see “Tree fidelity”). Before reuse, validate tags, lengths, indices, depth and complete consumption. Preserve leading U+FEFF in each text pool, define own data properties even for `__proto__` and reject unsupported values explicitly.
    - Rust holds a tree ⇒ test a tape against serializing the tree. The best walker varied per document. Charge the real selection policy.
    - Rust holds only text ⇒ hand the text to `JSON.parse` where semantics permit. Both measured parse-then-tape paths lost on every example.
    - Rust holds both ⇒ compare both routes. JSON text won on `github_events` and held less live memory on string-heavy documents.
    - Tape layout (`bench/trees/src/lib.rs` `tape_out`, walker `bench/trees/trees.ts` `walk`): u32 ops; tags 0 f64, 1 string, 2 object (count, then key index and value per member), 3 array (count, values), 4 true, 5 false, 6 null; each distinct key once per call in its own text.
    - Keys become property keys one at a time (`Object.keys({[k]: 0})[0]`): `Object.keys` of one object holding all keys lists integer-like keys first and misnumbers the table, giving wrong values.
11. **Async bulk completion.** Submit a batch once. Rust owns a job record with a cancel flag, published ranges and one terminal outcome. Publish completed writes before notifying JS. A threadsafe notification wakes the reader to drain ready ranges. Coalesced wakes must lose no data. Compare pull via an async iterator, chunk notifications and individual promises according to the caller's delivery needs.
12. **Cancellation.** Reject pre-aborted work. Link `AbortSignal` to an idempotent cancel request, close the registration race and remove listeners on settlement. Check inside long jobs too. Cancellation requests a stop. Only worker acknowledgement permits reuse. Report a finished prefix only for ordered completion.
13. **Back-pressure.** Bound pending admissions, active jobs and undelivered results by count and bytes. Reserve space for termination. Reject work that can never fit. Release capacity on consumption or discard. A slow or abandoned reader must not strand workers or block teardown.
14. **Process lifetime and shutdown.** Hold a host ref while work is outstanding. One idempotent shutdown stops admission, cancels or drains, joins without waiting on a blocked JS thread, then releases callbacks and storage. The application wires signals and fatal errors. Environment cleanup must prevent further JS access. [Node exit handlers](https://nodejs.org/api/process.html#event-exit) (read 2026-12-12) can do synchronous work only. Never promise delivery after forced termination or rely on finalizers for required work.
15. **Memory ownership.** Choose per output. JS supplies an exclusive destination, Rust lends a view within a non-reentrant call, or Rust transfers storage with a matching deallocator. Keep the library loaded until the last release. For async work use native-owned copies unless the adapter can guarantee fixed, exclusive storage and lifetime through acknowledgement, including worker teardown.
16. **Boundary guards.** Check spans, byte offsets, overflow, alignment, aliasing and detachment before forming Rust references. Give empty spans an explicit representation. On Bun materialize the backing buffer before taking a pointer, keep its owner alive and check for returned error objects as well as throws. Copy or reject storage that can move or race. See “Counterexamples” in `docs/measurements.md`.

## Non-goals (for now)

- JS → Rust tape (unmeasured).
- A zero-copy writer.
- Windows and Linux x64 binaries until a consumer needs them.

## Open decisions

- `open:` package and crate names. `native-boundary` is a working name; it was unregistered on npm and crates.io (both returned 404, 2026-12-12).
- `open:` which Node transport wins per operation through the packaged wrapper (not run).
- `open:` whether two consumers need a shared WASM adapter beyond their existing engine selection (not run).
- `open:` whether records and trees can share internal code while still passing P2 independently.

## Risks

- Bun minor versions change FFI and napi contracts (1.4 turned `CString` into a plain string): pin and test per version.
- Concentrated unsafe code is a single point of failure: fuzz and Miri lanes are required before release.
- Migration: a consumer keeping its own copy defeats the project.
