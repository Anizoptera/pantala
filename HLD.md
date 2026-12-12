# native-boundary — high-level design

Deliver the answer a JavaScript or Rust caller needs with the least total work on both sides, including recovery and cleanup. Keep the same typed call when the runtime, input or available capabilities change.

## Who decides what

The application defines the answer, permitted effects, allowed engines, delivery, acceptable losses and release policy. It supplies domain implementations, including any local alternative. The boundary chooses how to deliver that answer. Retain richer capabilities wherever they fit.

| Authority | Owns | Must stay outside |
|---|---|---|
| Operation declaration | Types, effects, ownership, replay and delivery promises | Runtime detection and route order |
| Selection policy | Which complete paths qualify, their order and the next legal action given observed facts | I/O, native calls and UI state |
| Host adapter | Probe, bind, invoke, observe and release its resources | Choosing a substitute or retrying the operation |
| Call owner | Admission, remaining budget, progress, cancellation, commitment and settlement across attempts | Redefining success or weakening policy |

Use the same decision function with controlled facts and in the host. Direct dispatch must need no registry, scheduler or heap allocation of its own. UI clients render outcomes without starting work during rendering.

- **P1 Measured choice.** A performance default needs [evidence](docs/measurements.md) for the public operation, host, version and input class. Count work the answer actually requires before tuning the gap. A faster crossing can still lose to one fewer pass.
- **P2 One primitive, one import.** Each boundary primitive has one Cargo feature and one TS subpath. Keep private helpers with their users. Never create an empty counterpart. Unused features must cost no shipped code or initialization. Keep layout and span checks usable under `no_std`. Allocation and host integration are optional.
- **P3 Two consumers.** A shared primitive needs the same obligation in two independent callers on success and failure. Identify the code each could delete. Two transports of one call count once. Shared host policy alone justifies no Rust interface. Need alone does not establish adoption.
- **P4 Errors as values.** Contain throws and unwinds on the side where they arise. Only typed outcomes may cross the boundary.
- **P5 Unsafe concentrated.** Keep all `unsafe` in one audited module behind safe functions.

## What callers see

Name operations for the caller's job. For example, `metadataSupport(id)` and `encode(text)` take only the domain input. Derive representation, size, transport and cleanup. Preserve synchronous calls even after asynchronous open. Expose sessions only for continuity or explicit ownership.

Use Rust `Result` and an inferred TS union `{ ok: true, value: T } | { ok: false, error: E }` for fallible calls. Validate untrusted values at entry. Branch on stable tags across realms. Errors carry the cause, effect status and safe next action. A valid negative answer is success. Never turn unavailable transport into empty data or offer retry on uncertain commitment.

Keep pointers and forced routes private. Expert controls may narrow authority or request richer delivery. Name irreversible effects explicitly, support preview where meaningful and require explicit commitment. Adapt existing callers without breaking promises. Provide migration before changing observable types, timing guarantees, order, errors, ownership or defaults.

## How a call chooses its path

Start with what the producer already has and what the caller will actually use. A local answer can avoid dispatch. Computing a count at the source can avoid moving a tree. Batching saves crossings but may delay the first useful answer. Compare complete calls, including any work displaced to later reads.

1. **Generate reachable paths.** Derive typed adapters, ABI version, target layout (offsets, widths and alignment), symbols and statuses from the owning Rust declaration. Reuse existing generated contracts. For each direction emit only compatible combinations of implementation, representation, transport, execution and delivery. Each names its dependencies and guarantees. Ranking transports in isolation can discard the only viable combination.
2. **Check the whole path.** Apply application limits, including disclosure, before probes or loads. Match each step's output and lifetime to the next step's requirements through disposal. Preserve capacity and input needed for promised recovery before an irreversible step. Reject infeasible paths before consuming input. [Module presence, permission and successful binding are separate facts](docs/measurements.md#runtime-permissions).
3. **Choose at the earliest sufficient point.** Eliminate impossible branches at build time. Bind invariant choices once. Use cheap call facts such as existing form, size, destination capacity and queue pressure only where they can change the decision. Follow required priorities. Within delegated choices use measured rankings or a validated compatible path outside measured classes. Dispatch directly with one eligible path.
4. **Recover within the same call.** Apply the rules below. Exclude only the failed dependency at its actual scope. A missing addon can leave standalone FFI usable. A stale shared library invalidates both bindings to it. Try each eligible alternative once per unchanged state. Further attempts require progress and remaining budget. Return a typed reason on exhaustion.

## Binding and execution

At open, the selector takes permitted candidates in priority order, their dependencies and observed outcomes. It requests a check or an open, selects a verified binding by identity or returns a typed failure. Only the adapter creates the binding. Check each shared dependency once per valid observation. Keep file resolution, warning policy and cache lifetime with the consumer. A small ladder can compile to branches.

Each environment owns its bindings and callbacks. An open moves from idle to opening, then ready or failed. Verify the actual binary, layout, permissions, imports and dynamic lookups before publishing a binding. Isolate uncertain probes. An exported stub can abort. Share compatible opens. One waiter leaving cannot cancel work another needs. A synchronous caller must never wait on its own event loop.

Scope cached facts to the environment, runtime, artifact generation and policy. Temporary pressure expires with its cause. Invalidate on replacement or close. Release late opens without publishing them. Prefer memory only. Persist nothing unless an explicit need outweighs invalidation, privacy and recovery costs.

Bun FFI, Node-API, enabled Node FFI, Deno FFI, Wasm, a local implementation and an isolated process are candidates where available. Host names alone decide nothing. A shim needing an addon fails an addon ban.

**Keep each handle with its owner.** The creating binding keeps the live instance, environment, generation and any thread affinity with the handle. Route use, reply retrieval and disposal through that owner. A different adapter needs explicit access to the same state and compatible lifetime rules. Otherwise switch only for independent work or after a confirmed handoff. [Identical binaries can assign the same ID to different objects](docs/measurements.md#binding-identity).

**Rust asking JS for a value needs a return path.** Call directly only on an allowed thread in the owning environment. Otherwise use a request and matched reply if asynchronous delivery is allowed. A one-way wake cannot supply a synchronous answer. Never hold a lock or exclusive borrow across reentrant JS, or block the thread needed to deliver the reply.

Move long work off the JS thread. If a synchronous promise makes that infeasible, change the contract explicitly before offering that path. Batch related I/O, fuse passes and share equivalent work only when effects, isolation and cancellation permit. Charge selection, scans, probes, scheduling and feedback to the complete call. Compare first useful and final answers, stalls, throughput, copies, peak and retained memory, startup and shipped size against caller priorities. Report permitted losses. Never silently weaken a requirement.

All branches share limits on attempts, work, live resources and any caller deadline. Race or combine results only with defined acceptance, aggregation, conflict resolution and commit authority. Never race uncoordinated mutations. Cancel and drain losing work, including late replies.

## When another attempt is safe

Count effects from the first observation. Selection must not invoke getters, advance iterators or detach buffers to discover a cheaper path. When conversion needs those actions, consume once in the promised order. Continue from captured values only if they preserve semantics. A getter that throws is a caller failure.

Each adapter reports what it can prove as a tagged outcome carrying usable input, a pending owner, a completed result or uncertainty. Only the call owner may authorize another attempt. Domain errors, caller failures, cancellation and close stop admission and retries even for pure work. Finish cleanup and report any committed or uncertain effects. Cancellation cannot undo them.

| What the caller can establish | Allowed recovery |
|---|---|
| No effect and input still available | Unwind partial setup and try another eligible path. |
| Input consumed, operation unstarted | Continue with the captured input or stop. Never read the source twice. |
| Pure attempt ended, unchanged input, no published result | Resize, change representation or retry within bounds. |
| Accepted work, committed state or delivered prefix | Await the owner, resume from acknowledged progress or deliver the retained result. Never repeat the effect. |
| Outcome unknown after disconnect or panic | Reconcile against a surviving record that ties the operation ID to this input and effect. A key alone proves nothing. Otherwise return outcome unknown. |

Catch Rust unwinds inside exports and worker jobs and poison affected state. [Unwind recovery](https://doc.rust-lang.org/std/panic/fn.catch_unwind.html) (read 2026-12-12) cannot contain aborts or native faults. Use process isolation when survival is required.

## Deliver a complete byte reply

The adapter translates the producer's contract and observed result into one tagged outcome. A length alone cannot establish whether work ran. An ambiguous result preserves uncertainty.

| Outcome | What the call owner may do |
|---|---|
| Complete with initialized length | Deliver exactly those bytes, including zero. |
| Needs space with required length and proof that execution is safe | Grow within budget and execute only under the recovery rules above. |
| Reply held with required length and owner | Supply the space and collect that reply from its owner. Never execute again. |
| Failed | Preserve effect status and release unused resources. Never interpret a failure sentinel as a size. |

Check representability, units, capacity and limits before allocating or reading. A short write may leave a prefix or nothing. Never expose a prefix as a complete answer. A repeated short result must make bounded progress. Reject a changed length for a fixed reply. Decode only after validating the final write.

Reserve before committing or retain the reply within a bound set at admission. Use local ownership for an exclusive synchronous call. If calls can overlap or reenter, give each outstanding reply its own identity tied to the owner. A last-reply slot can silently substitute another answer. A short copy preserves the reply. Release once after collection or discard. Discard abandoned replies on allocation failure, cancellation or close.

## Preserve the answer

- **Storage.** Choose an exclusive destination, a non-escaping borrow without reentry, a copy or transfer with the matching deallocator. Check empty spans, offsets, overflow, alignment, aliasing and detachment before forming references. On Bun materialize the backing buffer before taking a pointer. Check error returns and throws. Keeping a view alive cannot guarantee address stability. Copy or reject storage that can move or race.
- **Values.** Preserve integer range, JS result type, signed zero, nonfinite numbers, missing fields and identity where required. Compare direct values, packed options and existing typed columns, including the cost to build what the caller consumes.
- **Text.** Use explicit lengths for embedded NUL. Keep raw UTF-16 when lone surrogates matter. For valid UTF-8 count one UTF-16 unit per lead byte plus one per four-byte sequence. Slice bytes by byte offsets and JS strings by code units. Preserve leading U+FEFF. A small slice can retain the whole pool.
- **Trees.** Compare passing existing text, walking an existing tree and direct construction from the same producer state. Validate tags, bounds, depth and full consumption. Preserve key indices independently of JS enumeration order. Define own data properties even for `__proto__`. See [counterexamples](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- **Handles.** Expose opaque IDs with explicit close and disposal. Validate exact integer representation, owner, kind, slot, occupancy and generation before access. Grow within limits or report exhaustion. Invalidate on close, reclaim after last use and retire before generation wrap.

## Who cleans up

One call owns all attempts and child work. Only its owner settles it, once while the environment lives. Keep synchronous ownership local. Admission reserves capacity. Acceptance makes the executor responsible for finishing or stopping. Commitment makes an effect or output count even if the reply is lost. Cancellation before dispatch prevents it. After dispatch, request a stop and account for work already accepted.

For pending work track reservations, published ranges, cancellation and outstanding access separately from the caller's outcome. Bound waiting, active and unread work by bytes and count. Reject impossible admissions. Cancellation and shutdown must still work with a full queue.

Publish useful, independently valid results as soon as the contract allows. Distinguish provisional progress from committed output. Report a prefix only for ordered completion. Notify after publication. One wake can cover many ranges. Recheck for work when disarming it. Pause must stop new work without spinning or blocking cancellation.

Close the abort registration race, propagate cancellation to children, remove listeners on settlement and discard abandoned results. Return a worker slot when execution ends. Reuse output storage only after consumption or discard and the last access ends. Keep the host alive through delivery and the library loaded through the last deallocation.

On close, stop admission, cancel or drain, prevent late JS access, join without blocking a thread needed for progress and release once. Preserve cleanup failures alongside the operation outcome. The application owns signal policy. [Node exit handlers](https://nodejs.org/api/process.html#event-exit) (read 2026-12-12) are synchronous. Forced death can skip every callback.

Prefer resources the host reclaims automatically. Where resources outlive their owner, a surviving supervisor or the next opener needs an ownership record and exclusive proof that old writers cannot return. Reclaim idempotently. Age or a PID alone cannot prove abandonment. If ownership is uncertain, isolate the resource and report it. Never promise delivery after death.

## Optional release privacy

Expose only the typed operation, necessary data and actionable outcomes. A consumer can request opaque operation IDs and minimal exports derived from the same declaration. Keep symbol maps and detailed diagnostics separate from the distributed artifact. Exclude unnecessary paths, debug data, payload logging and internal names from errors, traces and fallback paths. Allow opt-in diagnostics to explain selection without revealing inputs. Measure any extra indirection. Code and data observable inside the process remain observable even with stripped symbols.
