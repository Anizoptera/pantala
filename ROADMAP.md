# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Readiness before release

Run each route in a fresh process. Match `gapStartEpochMs` and `gap` to the same trace, including CPU at the gap. A passing repeat cannot explain a stall. Keep actual answers, cancellation and natural exit in every comparison.

### Reply ownership

- [ ] Release handles if the caller skips collection or supplies too little space. A zero-capacity open left one document alive. Check the producer count after both failures and a successful handoff. Edits: rust/crates/native-boundary/src/calls.rs, rust/crates/native-boundary/src/calls/port.rs, scripts/every-ending.mts, README.md.

- [ ] Avoid copying an oversized event into temporary storage before collection. Check the original bytes, handle release, cancellation and Wasm memory. Edits: rust/crates/native-boundary/src/calls.rs, rust/crates/native-boundary/src/calls/port.rs.

### Synchronous input capture

- [ ] Keep capture below 4 ms for a million plain numbers on Bun Wasm and Node Wasm, FFI and addon. Preserve one read per getter, immediate mutation and every prefix. Compare typed submission CPU. Edits: src/calls-input.ts.
- [ ] Separate Node automatic FFI input capture from delivery on a million plain numbers if the 4 ms CPU miss recurs. Keep immediate mutation and every prefix check. Compare matching typed input on the same job.

### Synchronous startup on the caller

Count [cold startup](docs/measurements.md#turns-of-about-2-ms) on the caller. Keep direct calls direct and include scheduling gaps in elapsed time even when the trace explains them.

- [ ] Keep [direct opens](docs/measurements.md#turns-of-about-2-ms) below 4 ms. Separate first use of a file, a new binding and a new owner. Each host's FFI loader and both Bun addon loaders crossed 32 ms on fresh files. Preserve synchronous calls, callback affinity and single entry.
- [ ] Keep worker startup below 4 ms on the parent. Deno exceeded 32 ms before ready. Even an echo worker exceeded 4 ms in construction. Measure construction separately from ready, first use of a sibling and exit.
- [ ] Keep Deno addon listener creation below 4 ms on first delayed use of each port. Check the first reply, two concurrent results and natural exit. Preserve direct calls without listener startup.
- [ ] Keep parent delivery below 4 ms through first and reused jobs on Node FFI and Deno addon. Require both replies and natural exit.

### Shared delivery budget

- [ ] Keep Node FFI callbacks below 4 ms. The [trace](docs/measurements.md#turns-of-about-2-ms) caught scheduling delay but missed the larger error. On recurrence correlate the waiter, delivery and scheduling in that run. Require first progress, count and sum.
- [ ] Keep two-port delivery below 4 ms. Separate Bun Wasm poll CPU from decoding and Node and Deno automatic FFI scheduling. Check both complete results.
- [ ] Keep Node Wasm row delivery below 4 ms. Compare each row with the direct result and separate decoding CPU from scheduling.
- [ ] Keep Bun FFI row delivery below 4 ms including the automatic route. Compare every row with the direct result.
- [ ] Keep [Bun addon callbacks](docs/measurements.md#turns-of-about-2-ms) below 4 ms per turn. Require first progress, count and sum.
- [ ] Keep Bun automatic and Wasm callbacks below 4 ms through first progress and the final count and sum. Trace delivery and scheduling together on recurrence.
- [ ] Keep Node Wasm callbacks and two-port delivery below 4 ms. Both exceeded 32 ms under CPU profiling. Require the exact sum, count and both results.
- [ ] Keep [Node FFI streaming](docs/measurements.md#turns-of-about-2-ms) below 4 ms per turn. Check every row in order.
- [ ] Keep Node Wasm streams below 4 ms elapsed. [Preemption](docs/measurements.md#turns-of-about-2-ms) alone exceeded 32 ms in the traced run. Keep row order and report scheduling separately.

### Trace on recurrence

- [ ] On recurrence of Deno callback intervals above 20 ms CPU, trace the host and callback replies together. The paired trace caught scheduling delay but no CPU spike. Preserve count, sum and first progress.
- [ ] On recurrence of a Service parent frame miss, correlate its scheduling trace with worker start, delivery and exit. Require the actual payload and shutdown receipt. A worker returning only markers cannot establish delivery cost.
- [ ] On recurrence of a Node addon or Deno automatic callback gap above 32 ms, correlate the host scheduling trace with delivery and the reply after await. [Timing both](docs/measurements.md#turns-of-about-2-ms) did not reproduce the miss. Keep the original errors visible.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/compatibility.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate. Keep gaps above 32 ms as errors even at low thread CPU. Check Bun automatic and addon callbacks, Node Wasm streams and callbacks, Node addon callbacks and Deno FFI streams against the host control.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
