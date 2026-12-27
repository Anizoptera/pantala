# native-boundary

Read the [HLD](HLD.md) first. It alone says what this library is for. Every other document was written by agents and can be wrong: check it against the HLD, the code and a run.

**Every tracked file and commit message is public.** Keep private names, local paths, machine details and personal data in ignored `.private/`. Cite private sources by the aliases in `.private/consumers.md`. Register private names in `.private/leak-tokens`, and read the commit yourself for what no token covers.

## Before you

| Act | Do |
|---|---|
| Add an option, export, layer, check or document | Name the goal in the HLD it serves and what a caller loses without it. Neither ⇒ do not add it. Search for the code that already does the job and fix that. |
| Remove something | Judge it by the HLD, NEVER by its number of users. Name the removal and its loss to the maintainer. |
| Design or change how calls, builds or ownership work | Read [how it works](docs/boundary.md). Change the shared part, never one host's copy of a rule. |
| Judge readiness or claim coverage | Read [what is covered](docs/compatibility.md#before-you-call-something-covered) and run that case on each host you name. |
| Add a kind of value, route, owner, operation or way to end | Extend the law that owns it first ([value](scripts/every-value.mts), [lifetime](scripts/every-ending.mts), [choice](scripts/every-choice.mts)) and plant the defect it must catch. An example proves only the case somebody thought of. |
| Add or keep a test | It must fail for a caller's loss no other test shows. Delete one that restates the code. |
| Measure or quote a figure | Quote only [the figures](docs/measurements.md). Replace a figure only under matching conditions. A fastest synchronous call cannot rank builds for an async job. |
| Change the API or shipped behaviour | Update the [README](README.md) in the same commit. Before it says what a host does, run that on the host. |
| Touch a consumer | Read its entry in `.private/consumers.md`: which edits are allowed, and whether anything there is public. Until the first release no public repository may carry this library's files, its name or a local path. |

## Rules

- **Ask before** a push, tag, release, package name or deployment, and before changing what a caller is promised.
- **A build is ruled out before it loads, or it ends the search.** Never retry after a library was entered.
- **Refuse, never guess.** A value that cannot cross as itself throws before Rust runs. `effect: "none"` is a promise that nothing ran.
- When a fallback copies borrowed memory, check what the callee sees through overlapping views and what the caller gets back after success and failure. Equal bytes at entry alone miss lost writes. Exercise allocation and release failures separately from a trap in the requested function.
- **No exception or panic crosses the boundary.** Keep `unsafe` inside the Rust `calls` module.
- **Run `bun run check` alone and never pipe it.** Only its own exit status counts. Run `bun run check:installed` for anything that changes what is shipped.
- **Run `bun run check:linux` after changing how values, structs or threads cross, and before any release.** A wrong register returns a wrong value without an error, and a Mac cannot show it.
- **A failed run is evidence.** Read the value or order that broke it. A delay or a passing retry proves nothing.
- **Keep the local checks fast:** a unit case under 1 s, the hook under 10 s, a complete check under 4 minutes, cleanup included. Never trade away what a check detects.
- Toolchain versions come only from `.tool-versions` and `rust-toolchain.toml`.
- Work order: [ROADMAP](ROADMAP.md). Keep each unresolved caller loss as an unchecked task until its own check passes. A diagnosis closes the investigation only. Preserve the failing operation, route and acceptance condition as the task even when a package check passes. Move the evidence to its owning document.
