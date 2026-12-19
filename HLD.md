# native-boundary

Give a JavaScript or Rust caller the answer it needs with the least total work on both sides, through failure and cleanup.

Deliver reusable boundary behavior through real callers. Improve each consumer in its own right. Own generation, binding, fallback and resource lifetime here so one improvement reaches every consumer that needs it. Build recovery around the whole call. Keep a direct call direct when there is only one permitted path.

The Rust crate must fully replace `ts-rs`, including standalone TypeScript generation. Cover the full foreign function interface of each supported runtime. Prioritize Bun, then Node.js, then the rest. Choose the best permitted path for each call.

## What callers get

- One typed operation for the job. Ask only for what the system cannot derive. Use types to prevent misuse. Errors must tell the truth about effects and the safe next action.
- Preserve the richest permitted behavior on each runtime. Choose automatically for this call. Combine capabilities where that helps. A fallback must keep every promise and disclose any permitted loss.
- Keep the event loop responsive. Deliver useful progress as soon as possible. Let callers cancel long work. Never claim completion early, replay an uncertain effect or put user data at risk. Release resources safely even if a caller disappears.
- Pay only for what the call needs. Count startup, delivery, recovery, cleanup and what stays resident. Prefer removing work to making it faster. Never buy speed with weaker guarantees.
- Keep consumer TypeScript simple. Minimize what the JS bindings and native binary reveal together. Account for exposure in design, tests and benchmarks. Optimize performance and resource use per call by default. Only an explicit consumer choice may trade efficiency for less exposure. Keep automatic selection and recovery within those limits.
- Preserve wire compatibility. A breaking public change requires automated migration. Keep failures actionable. Native code cannot promise secrecy inside the process.

## Who decides

The application defines the answer, allowed effects, permissions and acceptable losses. Look for the general need behind each application policy. Implement reusable rules and their failure cases in the library so other projects can use them. Keep only genuinely consumer-specific decisions in the application.

The TypeScript package and Rust crate connect callers and producers in either direction. The boundary chooses how to deliver the answer, when to try another route and when to stop. Keep native handles with their owner from creation through release. The runtime determines what can actually run.

When goals conflict, truth comes first, then limiting harm, keeping promises, ease of use and breadth. Judge the API by what callers gain for the effort it costs them. Implementation convenience has no weight in that choice.

No final package names, publication or deployment are authorized here. Unstated product commitments remain undecided.
