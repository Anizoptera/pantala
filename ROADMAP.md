# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Evidence needed for readiness

Use the [coverage rules](docs/compatibility.md#before-you-call-something-covered) before claiming the [HLD](HLD.md) is met. Keep package checks separate from the release rehearsal below.

Use the [route comparison](docs/measurements.md#which-build-to-try-first) for matching jobs. Count gaps from submission through settlement, including the first and last interval.

The [service client](scripts/service-client.mts) checks host progress between two ports even when both close inside a callback chain.

**[Frame goal unmet](docs/measurements.md#turns-of-about-2-ms).** Yielding between decoder steps cannot interrupt argument capture or a running Wasm poll.

- [ ] Check synchronous input capture against the frame limit while preserving the caller's right to mutate immediately. Compare plain lists and typed views at submission. Edits: `src/calls-input.ts`, [measurements](docs/measurements.md).
- [ ] Separate time inside one Wasm poll from adjacent polls and decoding when two ports compete. Check responsiveness and time to first answer together. Edits: `src/calls-port.ts`, [measurements](docs/measurements.md).

## First release

Held until the maintainer names it. In this order:

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
