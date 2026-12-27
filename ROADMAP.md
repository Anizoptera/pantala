# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Evidence needed for readiness

Use the [coverage rules](docs/compatibility.md#before-you-call-something-covered) before claiming the [HLD](HLD.md) is met. Keep package checks separate from the release rehearsal below.

- [ ] Check that route selection preserves the declared operations and disclosure policy through actual dispatch, including partial grants. Edits: binding and choice client.
- [ ] Release a closed Wasm instance while keeping its binding available for subsequent opens. Edits: Wasm adapter and client.
- [ ] Check ownership from admission through cancellation, callback failure and shutdown. A stopped reader must release its work without losing other replies. Edits: service and lifetime client.
- [ ] Keep [two concurrent Wasm replies](docs/measurements.md#turns-of-about-2-ms) below the frame limit through production and delivery. Keep row order, early cancellation and the original workload. Edits: producer, delivery and route comparison.
- [ ] Keep million-element submission below the frame limit without observing later mutations. Edits: input conversion and route comparison.
- [ ] Make a [route comparison](scripts/compare-routes.mts) that reports a blocking error fail after collecting all jobs. Keep the CPU and wall observations distinct.
- [ ] Reconcile the packed clients with the generator, foreign calls, Blood and [consumer trials](docs/measurements.md#consumer-trials). Identify which conclusions still rely on older artifacts. Edits: compatibility and measurements.

## First release

Held until the maintainer names it. In this order:

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
