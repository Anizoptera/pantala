# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Evidence needed for readiness

Use the [coverage rules](docs/compatibility.md#before-you-call-something-covered) before claiming the [HLD](HLD.md) is met. Keep package checks separate from the release rehearsal below.

- [ ] Before claiming consumer parity, distinguish the [isolated trials](docs/measurements.md#consumer-trials) from ordinary use. Check generated contracts with the consumer's own generator, cancellation during parser work, and withdrawal after a queued system event. Edits: private consumer trials and [measurements](docs/measurements.md).
- [ ] Resolve the [frame overruns](docs/measurements.md#turns-of-about-2-ms). Account for conversion, individual replies and callbacks across ports. Preserve the snapshot before a caller can mutate its input. Count retained bytes separately from the input charge, including pending pulls, cancelled work and retained C registrations. Edits: `scripts/service-client.mts`, `src/calls*.ts`, `src/c.ts`, [measurements](docs/measurements.md).
- [ ] Before ranking routes, compare identical jobs through startup, conversion, delivery and release under controlled load. Include what JS, native and fallback artifacts and diagnostics reveal together. Edits: `scripts/every-choice.mts`, `scripts/check-installed.ts`, [measurements](docs/measurements.md).

## First release

Held until the maintainer names it. In this order:

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Verify the exact candidate from an isolated registry in each consumer. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
