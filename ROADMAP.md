# Work order

Take the first open task. The order follows [what comes first](HLD.md). Finished work leaves this list, and what it taught goes to the document that owns it.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Nothing left for a consumer to write

A consumer writes ordinary Rust, generates, names its files once and calls the functions. `connect` in the generated library file does that. No open task: what the largest consumer still writes beside its functions is its own choice of route for a release, of what its callers see on a failure, and of what must finish before the process ends.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/checks.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

It covers npm and crates.io only: `@anizoptera/pantala`, `pantala` and `pantala-derive`. Nothing goes to Maven yet, so Kotlin and Java build their archive with `pack:java`, as the README says.

- [ ] Give the packages what a registry shows and asks for: a version, a link to the repository, no `private` in `package.json`, and a README that no longer calls them private. The crates of a dry run must build outside this repository.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate, ten rounds or more. Keep gaps above 32 ms as errors even at low thread CPU. Shorten any turn above 4 ms of caller CPU that does not grow with the data, and trace any gap that neither figure covers. Preserve first progress, ordered rows and callbacks, their count and sum, both replies of two ports, one read per getter, immediate mutation, every prefix and natural exit.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. Trials on copies do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules), the [clients on Windows](docs/compatibility.md#windows), the [frame times there](docs/measurements.md#turns-of-about-2-ms), the clients on [Alpine](docs/compatibility.md#alpine-linux), and the runs on 32-bit Linux and 32-bit ARM Android that [Kotlin and Java](docs/compatibility.md#kotlin-and-java) lists, all on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.

## Maven, when the maintainer plans it

- [ ] Settle the group. The artifacts are called `pantala` and `pantala-kotlin`. The group `anizoptera` in `pack-java.ts` is a placeholder, and a public repository accepts only a group whose domain or account it can check. Compile an outside client under the final group, and repeat the runs from outside Gradle projects that [Kotlin and Java](docs/compatibility.md#kotlin-and-java) lists.
