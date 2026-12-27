# Work order

The [HLD](HLD.md) decides what belongs here. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Evidence needed for readiness

Use the [coverage rules](docs/compatibility.md#before-you-call-something-covered) before claiming the [HLD](HLD.md) is met. Keep package checks separate from the release rehearsal below.

- [ ] Compare the generated contracts against the pinned upstream corpus. Require the same file set and contents except for documented differences. Compile consumers in both directions. Edits: `scripts/check-exports.ts`, [compatibility](docs/compatibility.md).
- [ ] Exercise each consumer's ordinary entry point with its own inputs and binding as the control. Include the Service's joined modules and shutdown, parser cancellation and streams, Inspector cleanup, exact-size retries, generated contracts and system callback withdrawal. Reconcile the UUID trial with its current caller and rebuild the terminal patch against the current lab in private scratch. The saved patches cannot establish readiness. Edits: private consumer trials and [measurements](docs/measurements.md).
- [ ] Check the full call against the [frame and resource requirements](HLD.md#what-callers-get). Include one large reply, overlapping ports, repeated stream pulls, conversion before admission, callback backlog and cancelled work awaiting its stop receipt. Separate retained bytes from the encoded input charge. Edits: `scripts/service-client.mts`, `src/calls*.ts`, [measurements](docs/measurements.md).
- [ ] Check the operation each offered build can actually deliver, including immediate callbacks under restricted grants. Compare startup, conversion, delivery and release on identical jobs before ranking routes. Check combined exposure of JS, native and fallback artifacts and diagnostics. Edits: `scripts/every-choice.mts`, `scripts/check-installed.ts`, [measurements](docs/measurements.md).
- [ ] Check Blood compiler output against its header and both clients before claiming compiler compatibility. Keep fixture recovery separate. Edits: `scripts/check-installed.ts`, [compatibility](docs/compatibility.md).

## First release

Held until the maintainer names it. In this order:

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Verify the exact candidate from an isolated registry in each consumer. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
