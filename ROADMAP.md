# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Readiness before release

Run the [packed comparison](scripts/compare-routes.mts) in a fresh process per host and route. Read [each job's result](docs/measurements.md) even on exit zero. On macOS `cpuAtGap` and `waitAtGap` say how much of a gap was work and how much was waiting for a core. A passing repeat cannot explain a stall. Keep actual answers, cancellation and natural exit in every comparison.

### Synchronous startup on the caller

Direct opens [meet the budget](docs/measurements.md#turns-of-about-2-ms) apart from frameworks a producer links itself and a synchronous first use of a new file. Worker preloading moved constructors and registered addons twice. Keep direct calls direct and include scheduling gaps in elapsed time. Changing initialization threads, requiring a prestarted owner or excluding scheduler time needs a maintainer ruling.

Deno blocks 10 to 14 ms to [construct a worker](docs/measurements.md#turns-of-about-2-ms), which only an addon that hides its symbols or whose exports the caller wrapped still needs. No option avoids it in the pinned version. Look again when the pin moves.

### Delivery and input

The [comparison](docs/measurements.md#turns-of-about-2-ms) splits each gap into the caller's CPU and time spent waiting for a core. The first is ours to shorten. The second still counts as a miss, and leaving it out needs a maintainer ruling. Copying a plain list and a producer's own poll grow with the data, so the README sends large ones to typed arrays and streams. Splitting the capture loop regressed Bun FFI, and yielding inside it lets the caller change unread values.

## Kotlin and Java

Both work on macOS, Windows and Android, [as listed](docs/compatibility.md#kotlin-and-java). What a caller can still lose:

- [ ] Run the Android check on an x86-64 image. It needs an x86-64 machine with 11 GB of free disk: the emulator grows its data to 6 GB whatever its settings say, beside the image. A Mac with Apple silicon cannot start one.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/compatibility.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Decide how a Kotlin or Java project gets the archive. `pack:java` writes a bare jar, so nothing tells a build that `suspend` functions need `kotlinx-coroutines-core`, and no coordinates name it. Done when an outside Gradle project adds one line and compiles, on the JVM and for Android.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate, ten rounds or more. Keep gaps above 32 ms as errors even at low thread CPU. Shorten any turn above 4 ms of caller CPU that does not grow with the data, and trace any gap that neither figure covers. Preserve first progress, ordered rows and callbacks, their count and sum, both replies of two ports, one read per getter, immediate mutation, every prefix and natural exit.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules) and the [clients on Windows](docs/compatibility.md#windows) on that revision, there with an MSVC build of the library.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
