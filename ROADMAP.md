# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Readiness before release

Run the [packed comparison](scripts/compare-routes.mts) in a fresh process per host and route. Read [each job's result](docs/measurements.md) even on exit zero. Match `gapStartEpochMs`, `gap` and `cpuAtGap` to the same trace. A passing repeat cannot explain a stall. Keep actual answers, cancellation and natural exit in every comparison.

### Synchronous startup on the caller

Start with Bun's [cold open](docs/measurements.md#turns-of-about-2-ms). Time loader entry and return inside the first operation on a fresh file, then reuse the file with a new binding. File prechecks left the stall intact. Worker preloading moved constructors and registered addons twice. Keep direct calls direct and include scheduling gaps in elapsed time. Changing initialization threads, requiring a prestarted owner or excluding scheduler time needs a maintainer ruling.

- [ ] Keep [direct opens](docs/measurements.md#turns-of-about-2-ms) below 4 ms. Separate first use of a file, a new binding and a new owner. Each host's FFI loader and both Bun addon loaders crossed 32 ms on fresh files. Preserve synchronous calls, callback affinity and single entry.
- [ ] Keep worker startup below 4 ms on the parent. Deno exceeded 32 ms before ready. Even an echo worker exceeded 4 ms in construction. Measure construction separately from ready, first use of a sibling and exit.
- [ ] Keep Deno listener startup below 4 ms for wrappers, unconfirmed exports and forwarding-only addons. Preserve file replacement checks and direct calls. Compare with the [cached export path](docs/measurements.md#turns-of-about-2-ms).
- [ ] Keep parent delivery below 4 ms through first and reused jobs on Node FFI and Deno addon. On a miss, correlate parent scheduling with worker start, delivery and exit. Require both actual payloads, shutdown receipt and natural exit. Markers alone miss delivery cost.

### Shared delivery budget

- [ ] Keep Deno worker fallback callbacks below 4 ms. Correlate the [worker gap](docs/measurements.md#turns-of-about-2-ms) with scheduling and wakeups on recurrence. Preserve first progress and every ordered answer.
- [ ] Keep Deno worker fallback streams below 4 ms. Trace the wakeup and caller scheduling together on recurrence. Check every row in order through completion.
- [ ] Keep Deno addon rows below 4 ms. Correlate Rust reply readiness with the [event wait](docs/measurements.md#turns-of-about-2-ms) on recurrence. Check every row.
- [ ] Keep Deno addon two-port delivery below 4 ms. Trace both replies separately from first submission on recurrence. Require both complete results and natural exit.
- [ ] Keep Node FFI callbacks below 4 ms. The [trace](docs/measurements.md#turns-of-about-2-ms) caught scheduling delay but missed the larger error. On recurrence correlate the waiter, delivery and scheduling in that run. Require first progress, count and sum.
- [ ] Keep Bun Wasm two-port delivery below 4 ms. Separate poll CPU from decoding and check both complete results.
- [ ] Keep Node automatic FFI two-port delivery below 4 ms. Trace scheduling and check both complete results.
- [ ] Keep Deno automatic FFI two-port delivery below 4 ms. Trace scheduling and check both complete results.
- [ ] Keep Node Wasm row delivery below 4 ms. Compare each row with the direct result and separate decoding CPU from scheduling.
- [ ] Keep Bun FFI row delivery below 4 ms including the automatic route. Compare every row with the direct result.
- [ ] Keep [Bun addon callbacks](docs/measurements.md#turns-of-about-2-ms) below 4 ms per turn. Require first progress, count and sum.
- [ ] Keep Bun automatic callbacks below 4 ms through first progress and the final count and sum. Trace delivery and scheduling together on recurrence.
- [ ] Keep Bun Wasm callbacks below 4 ms through first progress and the final count and sum. Trace delivery and scheduling together on recurrence.
- [ ] Keep Node Wasm callbacks below 4 ms. Compare with and without CPU profiling after a gap above 32 ms. Require first progress, exact sum and count.
- [ ] Keep Node Wasm two-port delivery below 4 ms. Compare with and without CPU profiling after a gap above 32 ms. Require both complete results.
- [ ] Keep [Node FFI streaming](docs/measurements.md#turns-of-about-2-ms) below 4 ms per turn. Check every row in order.
- [ ] Keep Node Wasm streams below 4 ms elapsed. [Preemption](docs/measurements.md#turns-of-about-2-ms) alone exceeded 32 ms in the traced run. Keep row order and report scheduling separately.

### Synchronous input capture

The [packed comparison](docs/measurements.md#turns-of-about-2-ms) stayed within budget on both input forms. Investigate a recurring submission miss before changing the loop. Splitting it into calls regressed Bun FFI. Yielding mid-copy lets the caller change unread values.

- [ ] Keep capture below 4 ms for a million plain numbers on Bun Wasm and Node Wasm, FFI and addon. Preserve one read per getter, immediate mutation and every prefix. Compare typed submission CPU. Edits: src/calls-input.ts.
- [ ] Separate Node automatic FFI input capture from delivery on a million plain numbers if the 4 ms CPU miss recurs. Keep immediate mutation and every prefix check. Compare matching typed input on the same job.

### Trace on recurrence

- [ ] On recurrence of Deno callback intervals above 20 ms CPU, trace the host and callback replies together. The paired trace caught scheduling delay but no CPU spike. Preserve count, sum and first progress.
- [ ] On another Node addon callback gap above 32 ms, correlate scheduling with delivery and the reply after await. Preserve the [original error](docs/measurements.md#turns-of-about-2-ms) until explained.
- [ ] On another Deno automatic callback gap above 32 ms, correlate scheduling with delivery and the reply after await. Preserve the [original error](docs/measurements.md#turns-of-about-2-ms) until explained.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/compatibility.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate. Keep gaps above 32 ms as errors even at low thread CPU. Check Bun automatic and addon callbacks, Node Wasm streams and callbacks, Node addon callbacks and Deno FFI streams against the host control.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
