# native-boundary

Use `native-boundary/open` to open a binding on Bun or Node.js. The ESM package is private. The Rust crate has an offline [generator example](docs/boundary.md#generating-bindings) and no public API.

Neither package replaces `ts-rs` or provides a general foreign function interface. See the [design](docs/boundary.md) and [compatibility targets](docs/compatibility.md) for the intended scope.

## Open a binding

Use `openBindingAsync` if the loader returns a promise. Use `openBinding` only when the loader returns a ready binding synchronously. JavaScript and broad TypeScript return types can let a pending promise through as a success.

```ts
import { openBinding } from "native-boundary/open";

function connect(load: (route: "preferred") => { close(): void }) {
  const result = openBinding(["preferred"] as const, load);
  if (!result.ok) throw result.error;
  return result.value;
}
```

Close the binding after its last use. Never submit the operation inside the loader. If the reply is lost, a retry can repeat [its effects](HLD.md).

**Use one route to prevent retries.** Both helpers can retry after failed cleanup. Pass two distinct permitted routes in preference order only if the first loader guarantees complete cleanup and safe retry on every failure.

On successful fallback you own the binding. `recoveredFrom` holds the first error. Use known route names for warnings. Reading `recoveredFrom.message` can run loader code and throw before you pass the binding on.

The optional third argument to `openBinding` checks the alternate's [dependencies](docs/boundary.md#opening-a-binding). Return an error to block it or `undefined` to allow it. Record the check and each loader entry separately. The same error can mean a blocked route, a failed check or a failed open. [Error handling](docs/measurements.md#construction-and-generated-bindings) can invoke accessors, reverse nested errors or hide a cause.

## Local use

Run `bun run pack:local` with an absolute output directory. Install the archive or unpack it unchanged as a file dependency. This keeps build tools and Git hooks out of the consumer.

Use `bench/` only to reproduce [measurements](docs/measurements.md). Follow the exclusions there before reusing a result. A benchmark can omit failed cases and still exit successfully.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.
