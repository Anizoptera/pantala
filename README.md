# native-boundary

Use `native-boundary/open` to load a native binding on Bun or Node.js. This ESM package is private. The Rust crate has an offline [generator example](docs/boundary.md#generating-bindings) and no public API.

Neither package replaces `ts-rs` or provides a general foreign function interface. See the [design](docs/boundary.md) and [compatibility targets](docs/compatibility.md) for the intended scope.

## Open a binding

**Throw or reject on failure.** Both helpers treat a returned failure object as a binding.

- **Ready binding** — use `openBinding`. JavaScript and broad types such as `unknown` can bypass the type check. A pending promise then counts as success.
- **Promise** — use `openBindingAsync`. If the binding might have a `then` property, return `{ binding }` where you create it. A promise can read `then` and [trigger fallback](docs/measurements.md#construction-and-generated-bindings) before the helper receives the binding.

Pass a plain array of permitted routes. A getter can replace the next route during validation.

```ts
import { openBinding } from "native-boundary/open";

function connect(load: (route: "preferred") => { close(): void }) {
  const result = openBinding(["preferred"] as const, load);
  if (!result.ok) throw result.error;
  return result.value;
}
```

Close the binding after its last use. Keep the operation outside the loader. If the reply is lost, retrying the loader can [repeat the operation](docs/boundary.md#when-another-attempt-is-safe).

## When fallback is safe

**One route stops this helper from retrying.** A nested loader or a later call can still retry. Both helpers can retry after failed cleanup. Pass two distinct permitted routes in preference order only if every failure of the first loader leaves no cleanup pending and retry is safe.

The package has no built-in Wasm loader. If you instantiate a module yourself, a failed open can [change imported memory without calling the host](docs/measurements.md#wasm-ownership-and-initialization). Use one route if you cannot rule out such effects.

The helpers keep no cache. If callers share a binding, mark the open pending before entering the loader. Refuse synchronous reentry while pending. Store the outcome before issuing a warning. Otherwise a loader or warning handler can [open the same resource twice](docs/measurements.md#construction-and-generated-bindings).

You own the returned binding. Keep reporting failures from interrupting delivery. Use known route names. Reading the first error's message through `result.recoveredFrom` can run loader code and throw.

The optional third argument to `openBinding` checks the alternate's dependencies after the first open fails. Return an `Error` to block the alternate or `undefined` to allow it. Keep this check synchronous. In JS, [even `false` allows the open](docs/measurements.md#construction-and-generated-bindings). A promise becomes a failure cause.

Record the check and each loader entry separately. Never label routes by error position. The same error can mean a blocked route, a failed check or a failed open. [Error handling](docs/measurements.md#construction-and-generated-bindings) can invoke accessors, reverse nested errors or hide a failed step.

## Local use

Run `bun run pack:local` with an absolute output directory. Install the archive or unpack it unchanged as a file dependency. This keeps build tools and Git hooks out of the consumer. Rebuild any bundle that embeds the loader. Updating the dependency leaves the old code in that bundle.

Use `bench/` only to reproduce [measurements](docs/measurements.md). Follow the exclusions there before reusing a result. A benchmark can omit failed cases and still exit successfully.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.
