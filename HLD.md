# native-boundary

Own the reusable boundary between Rust and JavaScript in one place so improvements reach every project that needs them.

- **Rust.** Fully replace `ts-rs`, including [TypeScript generation](docs/compatibility.md#rust-to-typescript).
- **Calls in both directions.** Cover the [full FFI capabilities](docs/compatibility.md#foreign-calls) of the supported runtimes. Prioritize Bun, then Node.js, then Deno.
- **WebAssembly.** Support JavaScript calls into WebAssembly and WebAssembly calls back into JavaScript. Cover it on servers and explore it in browsers and on edge hosts.
- **Blood.** Try to support native code written in [Blood](https://github.com/anomalyco/blood) as an experimental arm.
- **Other languages.** Absorb the capabilities of [Diplomat](https://github.com/rust-diplomat/diplomat) for bindings to native code. Its ideas may also serve bindings between Rust and Blood in both directions, and between Rust and others. Keep [what such bindings must cover](docs/other-languages.md) documented as the standing reference.
- **Kotlin and Java.** Support both the JVM and Android, separately if that fits better. Test every way to cross between them and Rust and support all of them. This should also improve the shared design, its state machines and its data structures.

WebAssembly and Blood are there mainly to stress the design. It must become more scalable, efficient and adaptive than one that survives only calls straight from Rust to TypeScript.

**What comes first.** Spend most effort on Rust called from JavaScript through FFI, with Bun first, then on the routes like it, and on covering Blood properly. Kotlin, Java and Android may improve, but they come second.

Use references to discover what callers need. Preserve those capabilities and improve on how callers get them. Aim for an order of magnitude better than the reference where possible.

Keep the TypeScript side as simple as possible. Require a runtime installation only when the requested functionality needs it. Generation may cover the TypeScript side entirely.

Let callers swap the library that reads and writes JSON. Stay compatible with the common ones.

## What callers get

- Generate the final API whole for most consumers. It must be the smallest one that suffices and the most efficient one, and leave them nothing to maintain and no complexity they could be spared. All of that lives inside what is generated: it handles every fallback and nuance by itself, and picks the fastest way for each task on every kind of boundary between any two runtimes. The full general capabilities stay underneath.
- Give callers one typed operation per job. Ask only for facts the library cannot derive. Make invalid calls impossible where types permit. Errors must say what took effect, what remains uncertain and what the caller can safely do.
- Choose the best permitted path automatically for each call. Combine capabilities to preserve the richest behavior the runtime allows. Adapt to the input and available resources. A fallback must keep every guarantee and disclose any permitted loss.
- Keep the event loop responsive. Deliver useful progress as soon as possible. Let callers cancel long work. Never claim completion early, replay an uncertain effect or put user data at risk. Release resources safely even if a caller disappears.
- Bound resource use unless this design explicitly allows unbounded growth. Keep main-loop work below 4 ms per frame, aiming for 2 ms. Warn above 8 ms and treat blocks above 32 ms as errors.
- Optimize speed and resource use per call by default. Aim for 10× to 100× gains by eliminating crossings, conversions and repeated work. Keep direct calls direct. Count startup, delivery, recovery, cleanup and retained memory. Never weaken a guarantee for speed.
- Minimize what JS and the native binary reveal together. Account for exposure in design, tests and benchmarks. Only the consumer can opt to spend more resources or time to reveal less. Enforce the limit even on fallback. Native code cannot guarantee secrecy inside the process.
- Preserve wire compatibility. Hide incidental details. Treat observable behavior as a promise. Supply automated migration for breaking public changes.

## Who decides

- **Application.** Define the answer, allowed effects, permissions and acceptable losses. Keep only decisions that need application knowledge. Fix caller-specific problems there.
- **Producer.** Define what each result means, including which effects occurred and who still owns resources. Identical signatures can require different recovery.
- **Runtime.** Determine which capabilities are available.
- **Library.** Generate and bind calls. Absorb reusable ABI handling even from a single consumer. Consumers use the library’s artifacts and supply only facts and decisions specific to them. Choose among permitted routes. Retry only when the producer's contract and the observed outcome allow it. Keep each handle with its owner through release. Share rules and failure handling even when only one caller needs a variant.

When goals conflict, truth comes first, then limiting harm, keeping promises, ease of use and breadth. Judge the API by what callers gain for the effort it costs them over its lifetime. Implementation convenience has no weight in that choice.

Keep the simplest design that meets every requirement on success and failure. Each public choice must serve a caller need that would otherwise go unmet. Preserve required capabilities even without a current adopter. Give calls the least authority they need. Make effects repeatable without harm, previewable and reversible where possible.

Proposals create no product requirements. Final package names, publication and deployment need separate approval.
