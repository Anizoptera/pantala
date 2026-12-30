# Work order

Take the first open task. The order follows [what comes first](HLD.md). Finished work leaves this list, and what it taught goes to the document that owns it.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## 1. Rust through Bun FFI

- [ ] **Bring Service to the current library.** It calls Rust through Bun FFI all day and pins a revision hundreds of commits old, so its users have none of the fixes since. Follow "Upgrade the service" in `.private/consumers.md`. Done when its own checks pass and its ordinary command answers through the new library.
- [ ] **Check the oldest versions we promise.** The [README](README.md) names an oldest Bun, Node.js and Deno, but the checks run only the pinned ones, so a break there reaches callers unseen. Done when one command runs the installed clients on each oldest version and a feature missing there fails it.
- [ ] **Decide whether text can cross faster on Bun.** Text crosses only as UTF-8, and the recovering parser asks for ASCII and UTF-16 without a conversion. Measure whole calls with short and long text of both kinds. Build it if it is faster, else put the figures in [measurements](docs/measurements.md#how-answers-cross).

## 2. Blood

- [ ] **Run the real compiler in the check.** Today a [C file that imitates Blood](scripts/blood-imitation.c) and a module of an old release stand in for it, so a new Blood can break callers while the check stays green. Build [crash.blood](scripts/crash.blood) with a pinned release for native and Wasm, run every Blood client on both, then delete both stand-ins.
- [ ] **Take the declarations from the compiler.** Callers copy them from a C header by hand, and a wrong one corrupts memory. Done when a changed Blood signature is refused before the first call, on every host.
- [ ] **Repeat the calls between Rust and Blood.** The [table of both directions](docs/other-languages.md#every-job-in-each-direction) rests on runs that nothing repeats. Done when a check builds one program for each direction and covers its rows, failures included.
- [ ] **Close what a Blood caller loses next to a Rust one:** long work without a worker of their own, records, errors, objects and text as answers, callbacks in Wasm, a library built with `--rt-prefix`, and a stale build that nobody notices. Each one works, or is refused with a reason in the [Blood guide](docs/foreign-libraries.md#call-a-blood-library-experimental).

## 3. First release

Held until the maintainer names it. Apply the [coverage rules](docs/checks.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. The Maven group `anizoptera` in `pack-java.ts` is a placeholder too, and a public repository accepts only a group whose domain or account it can check. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate, ten rounds or more. Keep gaps above 32 ms as errors even at low thread CPU. Shorten any turn above 4 ms of caller CPU that does not grow with the data, and trace any gap that neither figure covers. Preserve first progress, ordered rows and callbacks, their count and sum, both replies of two ports, one read per getter, immediate mutation, every prefix and natural exit.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. Trials on copies do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules), the [clients on Windows](docs/compatibility.md#windows), the [frame times there](docs/measurements.md#turns-of-about-2-ms), the clients on [Alpine](docs/compatibility.md#alpine-linux), and the runs on 32-bit Linux, on 32-bit ARM Android and from outside Gradle projects that [Kotlin and Java](docs/compatibility.md#kotlin-and-java) lists, all on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
