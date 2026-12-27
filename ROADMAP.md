# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Readiness before release

- [ ] Preserve overlapping Blood byte arguments and writes after a trap. Edits: Blood adapter and Wasm client.
- [ ] Distinguish Blood allocator, function and release traps. Refuse reuse of a trapped instance. Edits: Blood adapter and Wasm client.
- [ ] Preserve the leading UTF-8 marker and reject invalid or unterminated Wasm text. Share C string validation. Edits: C and Blood adapters, Wasm client.
- [ ] Keep [cold direct opens above 4 ms](docs/measurements.md#turns-of-about-2-ms) visible on Bun and Deno. Worker placement protects the parent only when it hands off the job before opening. Recheck the parent through receipt and shutdown with each consumer's actual payload before claiming frame safety.
- [ ] On recurrence of a Node addon or Deno automatic callback gap above 32 ms, correlate the host scheduling trace with delivery and the reply after await. [Timing both](docs/measurements.md#turns-of-about-2-ms) did not reproduce the miss. Keep the original errors visible.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/compatibility.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate. Keep gaps above 32 ms as errors even at low thread CPU. Check Bun automatic and addon callbacks, Node Wasm streams and callbacks, Node addon callbacks and Deno FFI streams against the host control.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
