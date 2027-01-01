# Work order

Take the first open task. The order follows [what comes first](HLD.md). Finished work leaves this list, and what it taught goes to the document that owns it.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Nothing left for a consumer to write

A consumer writes ordinary Rust, generates, names its files once and calls the functions. `connect` in the generated library file does that. No open task: what the largest consumer still writes beside its functions is its own choice of route for a release, of what its callers see on a failure, and of what must finish before the process ends.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/checks.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

It covers npm and crates.io only: `@anizoptera/pantala`, `pantala` and `pantala-derive`. Nothing goes to Maven yet, so Kotlin and Java build their archive with `pack:java`, as the README says.

The version is 0.1.0. The npm package is the archive of `bun run pack:local`. The manifest in the repository stays private and is never published itself.

Any later change of what ships needs these again on that revision: a client built from the packed files as the [README](README.md) says, [`check:linux`](AGENTS.md#rules), the [clients on Windows](docs/compatibility.md#windows) and [the route comparison](docs/measurements.md#turns-of-about-2-ms).

- [ ] Publish on explicit instruction: make the repository public, then publish `pantala-derive`, `pantala` and the archive of `pack:local`, in that order, and tag the revision. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
- [ ] Shorten what opens once per process on the caller's thread: 5 to 6 ms of CPU on Bun and Deno on a busy Mac, and on Windows about 10 ms for the first delayed call through FFI on Node.js and Deno, which took 6 and 3 on 2026-12-29. Find the change on Windows by running versions in turns there. Done when both stay under 4 ms or the host alone takes more.

## Maven, when the maintainer plans it

- [ ] Settle the group. The artifacts are called `pantala` and `pantala-kotlin`. The group `anizoptera` in `pack-java.ts` is a placeholder, and a public repository accepts only a group whose domain or account it can check. Compile an outside client under the final group, and repeat the runs on 32-bit Linux, on 32-bit ARM Android and from outside Gradle projects that [Kotlin and Java](docs/compatibility.md#kotlin-and-java) lists.
