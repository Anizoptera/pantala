# Pantala

Read the [HLD](HLD.md) first. It alone says what this library is for. Every other document was written by agents and can be wrong: check it against the HLD, the code and a run.

**Every tracked file and commit message is public.** Keep private names, local paths, machine details and personal data in ignored `.private/`. Cite private sources by the aliases in `.private/consumers.md`. Register private names in `.private/leak-tokens`, and read the commit yourself for what no token covers.

## Before you

| Act | Do |
|---|---|
| Add an option, export, layer, check or document | Name the goal in the HLD it serves and what a caller loses without it. Neither ⇒ do not add it. Search for the code that already does the job and fix that. |
| Tell a consumer to write, choose, order, set or avoid something, in a guide, an error or an example | Stop: that sentence is a defect of the generated code. Make the library decide or generate it. Keep the sentence only for a fact the consumer alone has, such as where its files lie, and ask for that fact once. Every line of glue in a real consumer is the same defect. |
| Remove something | Judge it by the HLD, NEVER by its number of users. Name the removal and its loss to the maintainer. |
| Design or change how calls, builds or ownership work | Read [how it works](docs/boundary.md). Change the shared part, never one host's copy of a rule. |
| Bind Rust to another language than JavaScript, or claim what such a binding covers | Go through [every job in both directions](docs/checks.md#before-you-call-another-language-covered). A job left out there is one a caller loses without a word. |
| Judge readiness or claim coverage | Search every consumer again for what it binds, then follow [the coverage rules](docs/checks.md#before-you-call-something-covered) and run that case on each host you name. |
| Add a kind of value, route, owner, operation or way to end | Extend the law that owns it first ([value](scripts/every-value.mts), [lifetime](scripts/every-ending.mts), [choice](scripts/every-choice.mts), [name](scripts/every-name.ts)) and plant the defect it must catch. An example proves only the case somebody thought of. |
| Add or keep a test | It must fail for a caller's loss no other test shows. Bring that loss about on the very first use as well as on a hot one: a first use still compiles, loads classes and starts listeners, and one that was tried out before the test hides all of that. Take each guard it is there for out once and see it fail: a test that stays green never got to that place. Delete one that restates the code. A stand-in for a program we do not own says so in its file name and never counts as coverage of that program: run the real one. |
| Measure or quote a figure | Quote only [the figures](docs/measurements.md). Replace a figure only under matching conditions. A fastest synchronous call cannot rank builds for an async job. |
| Change the API or shipped behaviour | In the same commit update the guide the [README](README.md) links for that job, in the section whose question the change answers. The README only starts each job: a detail added there is read by everybody who needs another one. Before a guide says what a host does, run that on the host. |
| Release, or change a workflow, the packing or a version | Follow [releasing](docs/releasing.md). Pin each action with `bunx actions-up`, and give a token only to the job that publishes, which runs no test and restores no cache. |
| Touch a consumer | Read its entry in `.private/consumers.md`: which edits are allowed, and whether anything there is public. Until the first release no public repository may carry this library's files, its name or a local path. |

## Rules

- **Ask before** a push, tag, release, package name or deployment, and before changing what a caller is promised.
- **A build is ruled out before it loads, or it ends the search.** Never retry after a library was entered.
- **Refuse, never guess.** A value that cannot cross as itself throws before Rust runs. `effect: "none"` is a promise that nothing ran.
- **No exception or panic crosses the boundary.** Keep `unsafe` inside the Rust `calls` module.
- **Run `bun run check` alone and never pipe it.** Only its own exit status counts. Run `bun run check:installed` before you commit anything that changes what is shipped, `bun run check:installed oldest` as well before you use a newer host function or change a promised version, `bun run check:blood` for the entry of a service and for how Rust and Blood call each other, and `bun run check:java` and `bun run check:android` for what reaches Kotlin and Java. A phone that is plugged in belongs to somebody: use emulators of your own.
- **Run `bun run check:linux` after changing how values, structs or threads cross, how a file is found or loaded, or what is asked of the system (its stack, its threads, its C library, a report of the host), and before any release.** A wrong register returns a wrong value without an error, and Linux answers such questions differently, Alpine differently again. A Mac shows neither. Leave the shared container engine running if it ran before you.
- **Run `bun run check:memory` after changing `unsafe` code or what threads share.** Other checks can pass on a freed pointer or a race. It needs `rustup +nightly component add miri rust-src`. [Inside a host](docs/checks.md#memory-and-threads) it sees nothing.
- **A failed run is evidence.** Read the value or order that broke it and replay its seed. Before you blame the library or the load, make each of them produce that same output: a planted defect, and a correct program held still. A delay or a passing retry proves nothing.
- **Local checks include cleanup.** Target / warn / error in seconds for a unit case 0.3 / 1 / 5, fast lane 3 / 20 / 30, hook 1 / 10 / 20 and complete routine lane 30 / 240 / 300. Allow 8–15× headroom on shared CI. Keep benchmarks and release checks separate. Preserve detection and fidelity. Wait for the effect, use timeouts only to expose a freeze. In a check wait through [`until`](scripts/until.mts), never against a clock, which blames the library when the machine stood still. A test that expects a cancelled call to have run needs proof that it started: a busy machine uses up any delay, and the library then says truly that nothing ran. Java and Kotlin have their own.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
- Work order: [ROADMAP](ROADMAP.md). Keep each unresolved caller loss as an unchecked task until its own check passes. A diagnosis closes the investigation only. Preserve the failing operation, route and acceptance condition as the task even when a package check passes. Move the evidence to its owning document.
