# native-boundary — high-level design

Deliver the answer a JavaScript or Rust caller needs with the least total work on both sides, including recovery and cleanup. Keep the same typed call when the runtime, input or available capabilities change.

## Who decides what

The application owns the meaning of the call, allowed engines and permissions, acceptable losses, delivery requirements and release policy. It supplies domain implementations, including any local alternative. The TypeScript package and Rust crate own automatic route selection, conversion, dispatch, failure containment and resource lifetimes. They must preserve useful host capabilities even when other hosts lack them.

- **P1 Measured choice.** A performance default needs [evidence](docs/measurements.md) for the public operation, host, version and input class. Package rankings (not run).
- **P2 One primitive, one import.** Each primitive has one Cargo feature and one TS subpath. Unused features must cost no shipped code or initialization. Keep layout and span checks usable under `no_std`. Allocation and host integration are optional.
- **P3 Two consumers.** Extract a primitive when two independent callers need the same contract. Identify which code each could delete. Two transports of one call count once. Need alone does not establish adoption.
- **P4 Errors as values.** No exception or panic crosses the boundary. Translate failures into typed outcomes at the receiving adapter.
- **P5 Unsafe concentrated.** Keep all `unsafe` in one audited module behind safe functions.

## How a call chooses its path

Start with what the producer already has and what the caller will actually use. A local answer can avoid dispatch. Computing a count at the source can avoid moving a tree. Batching saves crossings but may delay the first useful answer. Compare complete calls, including any work displaced to later reads.

1. **Build once.** Declare each operation in Rust. Derive its ABI version, target, symbols, field offsets, widths, alignment, status mapping, direction, ownership, effects and replay rules. Generate typed adapters and a decision tree per feature. Each leaf binds a compatible combination and names its dependencies. Generate only reachable branches so a simple call pays for no unused alternatives.
2. **Bind lazily.** Each environment owns its bindings, callbacks and outstanding calls. Check the actual binary, layout, permissions and dependencies before use. Verify imports and dynamic lookups against the target implementation. An exported stub can abort. Isolate uncertain probes. Cache stable facts only for that environment, runtime, artifact and policy.
3. **Choose per call.** Combine compatible representations, transports, ownership, execution and delivery. Filter by required semantics first. Use cheap facts such as existing form, size, destination capacity and queue pressure to choose among measured combinations. With one legal path, dispatch directly. Outside measured classes use a validated compatible path without claiming it is fastest. Charge selection, scans, probes and scheduling to the result.
4. **Adapt on failure.** Apply the recovery rules below before switching. Release only resources no longer in use. Exclude the failed dependency at its actual scope and choose again among remaining legal combinations. A missing addon can leave standalone FFI usable. A corrupt binary rules out both bindings to it. Reconsider temporary failures when capacity returns and cached capabilities when their inputs change. Bound retries and never cycle. Return a typed reason if no path qualifies.

Bun FFI, Node-API, enabled Node FFI, Deno FFI, Wasm, a local implementation and an isolated process are candidates where available. Host names alone decide nothing. A shim needing an addon fails an addon ban. Shared statics on one tested host do not make handles interchangeable. Keep sessions with their owner. Rust calls into JS must enter the owning environment on an allowed thread and handle thrown callbacks there.

Preserve synchronous results where promised. Move long work off the JS thread when the contract permits. Compare time to first and final answer, stalls, throughput, copies, peak and retained memory, startup and shipped size against the caller's priorities. Report any permitted loss. Never silently weaken a requirement to keep a route alive.

## When another attempt is safe

| What the caller can establish | Allowed recovery |
|---|---|
| Work was never accepted | Unwind partial setup and try another eligible path. |
| Pure operation, unchanged input, no published result | Resize, change representation or retry within bounds. |
| State advanced or a prefix was delivered | Resume from known progress or deliver the retained result. Never repeat the effect. |
| Outcome unknown after disconnect or panic | Reconcile using authoritative operation identity if available. Otherwise return outcome unknown. |
| Domain error, cancellation or close | Stop admission for that call and finish cleanup. Cancellation cannot undo committed work. |

For byte output the producer reports success with initialized length, short with required capacity, or failure. Validate both lengths before use. Empty success is valid. For stateful work reserve before committing or retain the completed reply under an owner-bound, per-call token. A short copy preserves it. A successful copy or discard releases it once. Bound retained bytes before admission. A single last-reply slot breaks on reentry.

Catch Rust unwinds inside exports and worker jobs and poison affected state. [Unwind recovery](https://doc.rust-lang.org/std/panic/fn.catch_unwind.html) (read 2026-12-12) cannot contain aborts or native faults. Use process isolation when survival is required.

## Preserve the answer

- **Storage.** Choose an exclusive destination, a non-escaping borrow without reentry, a copy or transfer with the matching deallocator. Check empty spans, offsets, overflow, alignment, aliasing and detachment before forming references. On Bun materialize the backing buffer before taking a pointer. Check error returns and throws. Keeping a view alive cannot guarantee address stability. Copy or reject storage that can move or race.
- **Values.** Preserve integer range, JS result type, signed zero, nonfinite numbers, missing fields and identity where required. Compare direct values, packed options and existing typed columns, including the cost to build what the caller consumes.
- **Text.** Use explicit lengths for embedded NUL. Keep raw UTF-16 when lone surrogates matter. For valid UTF-8 count one UTF-16 unit per lead byte plus one per four-byte sequence. Slice bytes by byte offsets and JS strings by code units. Preserve leading U+FEFF. A small slice can retain the whole pool.
- **Trees.** Compare passing existing text, walking an existing tree and direct construction from the same producer state. Validate tags, bounds, depth and full consumption. Preserve key indices independently of JS enumeration order. Define own data properties even for `__proto__`. See [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- **Handles.** Expose opaque IDs with explicit close and disposal. Validate exact integer representation, owner, kind, slot, occupancy and generation before access. Grow within limits or report exhaustion. Invalidate on close, reclaim after last use and retire before generation wrap.

## Who cleans up

Each accepted call has one owner responsible for settling it exactly once while the environment lives. Keep ownership local for synchronous work. For pending work the owner tracks reservations, published ranges, cancellation and outstanding access. Bound waiting, active and unread work by bytes and count. Reject impossible admissions. Keep termination possible with a full queue.

Publish before notifying. A wake can cover many ranges. Report a prefix only for ordered completion. Close the abort registration race, remove listeners on settlement and discard abandoned results. A cancel request does not release a writer's storage. Wait for acknowledgement. Keep the host alive through delivery and the library loaded through the last deallocation.

On close, stop admission, cancel or drain, prevent late JS access, join without blocking a thread needed for progress and release once. Preserve cleanup failures alongside the operation outcome. The application owns signal policy. [Node exit handlers](https://nodejs.org/api/process.html#event-exit) (read 2026-12-12) are synchronous. Forced death can skip every callback.

Prefer resources the host reclaims automatically. Where resources outlive their owner, a surviving supervisor or the next opener needs an ownership record and exclusive proof that old writers cannot return. Reclaim idempotently. Age or a PID alone cannot prove abandonment. If ownership is uncertain, isolate the resource and report it. Never promise delivery after death.

## Optional release privacy

Expose only the typed operation, necessary data and actionable outcomes. A consumer can request opaque operation IDs and minimal exports derived from the same declaration. Keep symbol maps and detailed diagnostics separate from the distributed artifact. Exclude unnecessary paths, debug data, payload logging and internal names from errors, traces and fallback paths. Allow opt-in diagnostics to explain selection without revealing inputs. Measure any extra indirection. Code and data observable inside the process remain observable even with stripped symbols.
