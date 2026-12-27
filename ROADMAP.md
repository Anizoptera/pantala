# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Evidence needed for readiness

Use the [coverage rules](docs/compatibility.md#before-you-call-something-covered) before claiming the [HLD](HLD.md) is met. Keep package checks separate from the release rehearsal below.

- [ ] Replace the fastest-call comparison. Check answers against the producer, report startup, conversion, first result, completion, stalls and close on matching public routes. Edits: `scripts/compare-routes.mts`, [measurements](docs/measurements.md).
- [ ] Stop ports and callback chains spending a fresh frame budget per wake. Check progress on competing ports, cancellation and shutdown. Edits: `src/calls-port.ts`, `src/calls.ts`, `scripts/service-client.mts`.
- [ ] Break up [large replies](docs/measurements.md#turns-of-about-2-ms) without publishing partial answers or reusing borrowed memory. Compare rows, streams and [retention](docs/measurements.md#what-the-hosts-do). Edits: `src/calls-values.ts`, `src/calls.ts`.
- [ ] Reduce synchronous input conversion while preserving the snapshot before caller mutation. Compare plain lists and typed storage. Edits: `src/calls-input.ts`, `scripts/service-client.mts`.
- [ ] Check the selected build against permitted alternatives under load, including what the client, fallback binaries and diagnostics disclose together. Edits: `scripts/every-choice.mts`, `scripts/check-installed.ts`, [measurements](docs/measurements.md).

## First release

Held until the maintainer names it. In this order:

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
