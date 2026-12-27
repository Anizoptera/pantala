# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Readiness before release

- [ ] Withhold native APIs or supply throwing stubs. Both mixed offers must reach Wasm in browsers, workers and Node without FFI. The worker exposes Node names but throws on permission checks. Edits: native permission checks and installed clients.
- [ ] Withhold Node worker creation before a C `later` call. Refuse before loading and preserve the direct route. Edits: native checks and permission client.
- [ ] Revoke a grant during C conversion. Require zero native entries and no retained callbacks. Edits: C dispatch, installed client.
- [ ] Check the C failure channel before and after submission. Preserve synchronous refusal of a closed library as required by the existing caller. Edits: C client, README.
- [ ] Compare Blood operations across native and Wasm, including aliases, runtime names and rejected declarations. Edits: Blood declarations, clients.
- [ ] Challenge generator, service, C, Wasm and Blood coverage against the reference and consumer inventory. Separate solved operations from unsupported substitutions and stale artifact comparisons. Edits: compatibility.
- [ ] Keep [timing errors](docs/measurements.md#turns-of-about-2-ms) visible independently of successful dispatch. Check for avoidable synchronous work before drawing conclusions from host delays.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/compatibility.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate. Keep gaps above 32 ms as errors even at low thread CPU. Check Bun automatic and addon callbacks, Node Wasm streams and callbacks, Node addon callbacks and Deno FFI streams against the host control.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
