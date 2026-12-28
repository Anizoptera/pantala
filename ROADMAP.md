# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Readiness before release

Run the [packed comparison](scripts/compare-routes.mts) in a fresh process per host and route. Read [each job's result](docs/measurements.md) even on exit zero. On macOS `cpuAtGap` and `waitAtGap` say how much of a gap was work and how much was waiting for a core. A passing repeat cannot explain a stall. Keep actual answers, cancellation and natural exit in every comparison.

### Synchronous startup on the caller

Direct opens [meet the budget](docs/measurements.md#turns-of-about-2-ms) apart from frameworks a producer links itself and a synchronous first use of a new file. Worker preloading moved constructors and registered addons twice. Keep direct calls direct and include scheduling gaps in elapsed time. Changing initialization threads, requiring a prestarted owner or excluding scheduler time needs a maintainer ruling.

- [ ] Avoid Deno's worker for an addon that hides its symbols or comes with a grant for its file alone. [Deno takes 10 to 14 ms](docs/measurements.md#turns-of-about-2-ms) to construct any `node:worker_threads` worker, an empty one included. Its Web Worker takes 4 ms but cannot let the process end. Recheck both when the Deno pin moves. Preserve file replacement checks, direct calls and natural exit.

### Delivery and input

The [comparison](docs/measurements.md#turns-of-about-2-ms) splits each gap into the caller's CPU and time spent waiting for a core. Neither excuses a gap. The first is ours to shorten. The second still counts as a miss, and leaving it out needs a maintainer ruling.

- [ ] Keep the caller's CPU below 4 ms per turn on every route and job. Node Wasm rows reached 4.26 ms once in 13 rounds, in a function that builds all its rows in one poll. Preserve first progress, ordered rows and callbacks, their count and sum, both replies of two ports, and natural exit. For input also preserve one read per getter, immediate mutation and every prefix. Splitting the capture loop regressed Bun FFI, and yielding inside it lets the caller change unread values.
- [ ] Explain any gap of 4 ms or more that neither figure covers. In 13 rounds one Deno FFI input job left 2.9 of its 4.36 ms unexplained. Earlier versions recorded larger ones on callbacks of Node addon and Deno automatic FFI, and Deno callback turns above 20 ms of CPU. Those did not recur. Trace the host together with the callback replies if one does.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/compatibility.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate, ten rounds or more. Keep gaps above 32 ms as errors even at low thread CPU.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
