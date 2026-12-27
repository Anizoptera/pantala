# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Readiness before release

- [ ] Open a generated synchronous object service without worker permission. Keep refusal before entry for delayed replies. Edits: service example, worker-permission client, calls-hosts, calls-port, README.
- [ ] Replace the C client's repeated timed close races with observed delivery and shutdown. Edits: scripts/c-client.mts.
- [ ] Hide queue positions from port callers and exercise withdrawal across partial drains. Edits: Rust port and its tests.
- [ ] Keep [direct opens](docs/measurements.md#turns-of-about-2-ms) below 4 ms including repeated opens. Bun's host loader alone crossed 32 ms on fresh files. Deno first opens and a Node FFI second open exceeded 4 ms CPU. Preserve synchronous calls, callback affinity and single entry.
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
