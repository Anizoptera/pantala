# native-boundary

Use `native-boundary/open` to load a native binding on Bun or Node.js. This ESM package is private. The Rust crate has an offline [generator example](docs/boundary.md#generating-bindings) and no public API.

Neither package replaces `ts-rs` or provides a general foreign function interface. See the [design](docs/boundary.md) and [compatibility targets](docs/compatibility.md) for the intended scope.

## Open a binding

**Throw or reject on failure.** Both helpers treat a returned failure object as a binding.

- **Ready binding** — use `openBinding`. A returned promise stops selection. The `TypeError` keeps the promise as its cause so you can await it and close any binding it acquired. Never retry while the outcome is unknown. The helper does not read `then` to detect custom thenables.
- **Promise** — use `openBindingAsync`. If the binding might have a `then` property, return `{ binding }` where you create it. A promise can read `then` and [trigger fallback](docs/measurements.md#construction-and-generated-bindings) before the helper receives the binding.

Pass a plain array of permitted routes. Both helpers reject missing, inherited or accessor slots before opening. Supply trusted arrays. A proxy can intercept descriptor reads.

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

The optional third argument to `openBinding` checks the alternate's dependencies after the first open fails. Return an `Error` to block the alternate. Only `undefined` allows it. Keep this check synchronous. The helper does not await a promise.

If both steps fail, `error.errors` on the returned `AggregateError` keeps both causes in order, even when identical or nested. Record loader entries separately. The second cause can come from the dependency check before the alternate runs. [Older copies](docs/measurements.md#construction-and-generated-bindings) can drop repeated causes or allow fallback on `false`.

## Local use

Run `bun run pack:local` with an absolute output directory. Install the archive or unpack it unchanged as a file dependency. This keeps build tools and Git hooks out of the consumer. Rebuild any bundle that embeds the loader. Updating the dependency leaves the old code in that bundle.

Check the [excluded cases](docs/measurements.md) before [reproducing a benchmark](docs/benchmarks.md#rerunning). A driver can omit failed cases and still exit successfully.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.
