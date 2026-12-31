# Work order

Take the first open task. The order follows [what comes first](HLD.md). Finished work leaves this list, and what it taught goes to the document that owns it.

**Permission.** The maintainer allows edits and local commits in the consumer projects named in `.private/consumers.md`, under the conditions given there. Any other consumer, a push, a release, a final package name and a deployment still need a ruling.

## Nothing left for a consumer to write

A consumer writes ordinary Rust, generates, names its files once and calls the functions. The largest one still carries about 200 lines of glue that hold no knowledge of its own: an import and a list entry per module, opening on first use, unwrapping the result and reporting a fallback.

- [ ] **One generated file holds the whole library.** It joins every exported module, so nobody lists them. Done when adding a Rust module changes no handwritten line, a module that went away leaves nothing behind, and parallel export tests write the same file.
- [ ] **One call gives the ready functions.** It opens on first use, passes the build over that cannot run, and throws the reason of every build when none can. Done when the first example of the README has no `ok` check, no build order and no route name in it, and the figures for a bare call stay as they are.
- [ ] **The library picks the file for the platform**, the C library of Linux included. The consumer names the files it ships and nothing else. Done when the paragraph that explains how to choose by hand is gone from the guide.
- [ ] **One native file serves every host, Node.js without FFI included,** with no forwarding function of the consumer. Done when the same `cdylib` answers on Bun, Deno and Node.js 22, 24 and 26.
- [ ] Take the glue out of the Service with these, in a copy first, and count the lines left. What still has to be written there is the next defect of this list.

## Checks

- [ ] `check:linux amd64` ran into its limit of 900 seconds in the Blood part at `d9c8602`, emulated, while other builds ran on the machine. It passed at `f0962dd`. Run it alone on the commit that ends the list above.
- [ ] Hold the refusals, warnings and odd test cases of the projects in [other bridges](docs/other-bridges.md) against this library, and state there per project what was read and what applied. Left: UniFFI, Gobley, Interoptopus, flutter_rust_bridge, jni-rs, node-bindgen, tsify, typeshare, and the thread pages of PyO3.

## First release

Held until the maintainer names it. Apply the [coverage rules](docs/checks.md#before-you-call-something-covered) to the exact candidate. Package checks alone cannot establish consumer compatibility or [frame times](docs/measurements.md#turns-of-about-2-ms).

- [ ] Settle the package names. `@anizoptera/native-boundary` is chosen for now, and a nicer name may replace it before the release. The Maven group `anizoptera` in `pack-java.ts` is a placeholder too, and a public repository accepts only a group whose domain or account it can check. Edits: package metadata and imports. Compile an outside client under the final names.
- [ ] Run [the route comparison](docs/measurements.md#turns-of-about-2-ms) on the candidate, ten rounds or more. Keep gaps above 32 ms as errors even at low thread CPU. Shorten any turn above 4 ms of caller CPU that does not grow with the data, and trace any gap that neither figure covers. Preserve first progress, ordered rows and callbacks, their count and sum, both replies of two ports, one read per getter, immediate mutation, every prefix and natural exit.
- [ ] Verify the exact candidate from an isolated registry in each permitted consumer. Exercise ordinary entry points and regenerate contracts with their own generators. Trials on copies do not prove adoption. Build everything it affects and rerun [`check:linux`](AGENTS.md#rules), the [clients on Windows](docs/compatibility.md#windows), the [frame times there](docs/measurements.md#turns-of-about-2-ms), the clients on [Alpine](docs/compatibility.md#alpine-linux), and the runs on 32-bit Linux, on 32-bit ARM Android and from outside Gradle projects that [Kotlin and Java](docs/compatibility.md#kotlin-and-java) lists, all on that revision.
- [ ] Publish on explicit instruction. The published files must match the verified candidate.
- [ ] Move the UUID bridge from its local trial to the released packages, regenerate and rerun every route before it is merged.
- [ ] Move the regenerated terminal trial to the released packages and check both runtimes of its lab.
