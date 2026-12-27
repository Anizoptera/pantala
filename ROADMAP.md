# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Readiness before release

- [ ] Count stateless loader calls across first failure, recovery, traps, nested opens and a changed file. Refresh stale refusals once without replaying fresh failures. Edits: binding, choice law and README.
- [ ] Compare the Service's real joined tables on the vendored and packed readers. Check both carriers, startup and release. Keep its producer revision visible. Edits: measurements.
- [ ] Remove repeated table capture from joined services without exposing mutable declarations to dispatch. Edits: call tables, installed client.
- [ ] Check cold opening below 4 ms on the [public routes](docs/measurements.md#turns-of-about-2-ms) with immediate callbacks intact.
- [ ] Check million-number submission below 4 ms including capture before caller mutation.
- [ ] Check two-port delivery below 4 ms with complete rows. Keep wall gaps above 32 ms visible on every workload.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/compatibility.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate. Keep gaps above 32 ms as errors even at low thread CPU. Check Bun automatic and addon callbacks, Node Wasm streams and callbacks, Node addon callbacks and Deno FFI streams against the host control.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
