# native-boundary

Define each operation once. Generate its types and bindings so projects can share loading, retry and cleanup rules across runtimes. The producer defines what a result means. Identical signatures can require different recovery.

The Rust crate must fully replace `ts-rs`. A project that needs only types must get standalone TypeScript declarations without a runtime dependency.

The TypeScript package shares runtime support across projects. Support calls in both directions, for Rust producers and foreign libraries without Rust source. Cover each runtime's full foreign function interface. Prioritize Bun, then Node.js, then other runtimes.

## What callers get

- Give callers one typed operation per job. Prevent misuse with types. Ask only for facts the library cannot derive. Errors must say what took effect, what remains uncertain and what the caller can safely do.
- Choose the best permitted path automatically for each call. Combine capabilities to preserve the richest behavior the runtime allows. Adapt to the input and available resources. A fallback must keep every guarantee and disclose any permitted loss.
- Keep the event loop responsive. Deliver useful progress as soon as possible. Let callers cancel long work. Never claim completion early, replay an uncertain effect or put user data at risk. Release resources safely even if a caller disappears.
- Pay only for what the call needs. Look for order-of-magnitude gains by eliminating crossings, conversions and repeated work. Keep a direct call direct. Count startup, delivery, recovery, cleanup and what stays resident. Never buy speed with weaker guarantees.
- Keep consumer TypeScript simple. Minimize what JS and the native binary reveal together. Include exposure in design, tests and benchmarks. Optimize speed and resource use per call by default. Only an explicit consumer choice can trade efficiency for less exposure. Enforce those limits during selection and fallback. Native code cannot guarantee secrecy inside the process.
- Preserve wire compatibility. Supply automated migration for breaking public changes.

## Who decides

The application defines the answer, allowed effects, permissions and acceptable losses. Keep only decisions that require application knowledge there. Fix caller-specific problems at the caller.

The runtime determines what can run. The library owns generation, binding, selection, recovery and release so one improvement reaches every caller. Generalize reusable rules and their failure cases even when one application needs them. Decide here when to try another route and when to stop. Keep each native handle with its owner through release.

When goals conflict, truth comes first, then limiting harm, keeping promises, ease of use and breadth. Judge the API by what callers gain for the effort it costs them. Implementation convenience has no weight in that choice.

No final package names, publication or deployment are authorized here. Unstated product commitments remain undecided.
