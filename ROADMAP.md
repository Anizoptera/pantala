# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Readiness before release

- [ ] Capture the worst interval on the host clock in the original job. Edits: scripts/compare-routes.mts. Pair it with CPU and real replies through shutdown.
- [ ] Remove the extra asynchronous step for buffered stream items. Edits: src/calls-stream.ts. Preserve ordering, yield, close and handle release under backlog.
- [ ] Reuse request memory for callback answers after conversion. Edits: src/calls-input.ts, src/calls.ts. Check cancellation during printing, nested calls, packed replies, count and sum.
- [ ] Separate worker liveness from polling. Edits: src/calls.ts, src/calls-port.ts. Queueing alone must not wake Wasm. Exercise idle reuse, cancellation and natural exit.

- [ ] On recurrence of a [Bun addon callback stall](docs/measurements.md#turns-of-about-2-ms) under tracing, correlate scheduling and delivery. Keep first progress, count and sum.
- [ ] On recurrence of a [Node FFI stream stall](docs/measurements.md#turns-of-about-2-ms) under tracing, correlate scheduling and delivery. Check every row in order through exit.
- [ ] Keep [direct opens](docs/measurements.md#turns-of-about-2-ms) below 4 ms including repeated opens. Each host's FFI loader alone crossed 32 ms on fresh files. Preserve synchronous calls, callback affinity and single entry. Count the loader even when inspection meets the target.
- [ ] Keep worker startup and delivery below 4 ms on the parent. Deno exceeded 8 ms before the first message and Node FFI missed 4 ms during work. Include Deno addon first submission and first use of a sibling. Require the actual reply and natural exit for each transport.
- [ ] Separate Node automatic FFI input capture from delivery on a million plain numbers if the 4 ms CPU miss recurs. Keep immediate mutation and every prefix check. Compare matching typed input on the same job.
- [ ] On recurrence of Deno callback intervals above 20 ms CPU, trace the host and callback replies together. The paired trace caught scheduling delay but no CPU spike. Preserve count, sum and first progress.
- [ ] Keep Bun automatic callback delivery and Node Wasm streams below 4 ms elapsed. The paired controls and repeat jobs passed. On recurrence trace scheduling and delivery together, retaining the count, sum and row order checks.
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
