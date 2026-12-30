# Work order

The [HLD](HLD.md) puts reusable Rust and JavaScript interop here. The library chooses a route that preserves the operation. Applications decide permissions and acceptable losses. Producers decide what took effect. Finished work leaves this list.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Limits that need a ruling

A cold process on an old Windows laptop, a large plain list and a long poll of a producer miss the [frame goal](docs/measurements.md#turns-of-about-2-ms). Changing initialization threads, requiring a prestarted worker or leaving out the time spent waiting for a core needs a maintainer ruling.

## Losses against the goals

Each was found by holding the [HLD](HLD.md) against [the figures](docs/measurements.md), the [job tables](docs/other-languages.md#the-jobs) and what callers bind. None is a decision to leave it so.

- [ ] **A lone number through a generated service.** It takes 40 ns on Bun, 160 on Node and 640 on Deno, where a plain call of the host takes 1, 14 and 2, and `deno_bindgen` states 7 for its own on Deno. The HLD says to keep direct calls direct. Settle whether a function of numbers alone can have a symbol of its own without losing the caught panic, the fingerprint, closing and the grant. Done when the figure is within a few nanoseconds of the host, or the guarantee that costs the rest is named beside it.
- [ ] **Lists of records in Kotlin and Java.** 1,000 records of six numbers take 14 times as long as with BoltFFI, both ways. JavaScript already gets such lists as columns. Try the same columns there. Done when a run beside BoltFFI shows the gain, and flattened, skipped and untagged fields still arrive.
- [ ] **An `async fn` that is ready at once in Kotlin and Java** takes 10 µs against 0.3, because two threads hand it on. Done when the hand-overs are fewer and no caller ever runs or waits for the work.
- [ ] **Existing Java classes from Rust.** Rust reaches only what Java passes in. [Duchess](https://github.com/duchess-rs/duchess) and [robusta](https://github.com/giovanniberti/robusta) let Rust call a class with types. The HLD asks for every way to cross. Done when a Rust program calls a class it was never handed, checked before it runs, on the JVM and on Android.
- [ ] **Bridges nobody compared.** Only the front pages of `deno_bindgen`, `safer_ffi`, Duchess, robusta, Crubit and swift-bridge were read, 2026-12-30, and nothing of cxx, PyO3 and wit-bindgen. Compare them row by row as [the others](docs/compatibility.md#other-bridges). Done when each job they offer has a row or is there already.
- [ ] **The terminal library on Node, and its frame times.** Its suite ran through `cLibrary` on Bun alone. Done when both ran on a copy beside its own binding.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/compatibility.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. The Maven group `anizoptera` in `pack-java.ts` is a placeholder too, and a public repository accepts only a group whose domain or account it can check. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate, ten rounds or more. Keep gaps above 32 ms as errors even at low thread CPU. Shorten any turn above 4 ms of caller CPU that does not grow with the data, and trace any gap that neither figure covers. Preserve first progress, ordered rows and callbacks, their count and sum, both replies of two ports, one read per getter, immediate mutation, every prefix and natural exit.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. The [isolated trials](docs/measurements.md#consumer-trials) do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules), the [clients on Windows](docs/compatibility.md#windows), the [frame times there](docs/measurements.md#turns-of-about-2-ms), the clients on [Alpine](docs/compatibility.md#alpine-linux), and the runs on 32-bit Linux, on 32-bit ARM Android and from outside Gradle projects that [Kotlin and Java](docs/compatibility.md#kotlin-and-java) lists, all on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
