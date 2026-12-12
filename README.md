# native-boundary

`native-boundary` is a TypeScript package and Rust crate in development. Its goal is one typed call across JavaScript and Rust that chooses a route, recovers safely and releases resources with the least total work.

Applications define the [answer and allowed effects](HLD.md). Use `openBinding` from `native-boundary/open` for synchronous construction or `openBindingAsync` for a promise. Supply only permitted routes, in order. One forces a route. Two allow recovery.

```ts
import { openBinding } from "native-boundary/open";

function connect(load: (route: "preferred" | "alternate") => { close(): void }) {
  const result = openBinding(["preferred", "alternate"] as const, load);
  if (!result.ok) throw result.error;
  return result.value;
}
```

The adapter opens one binding or cleans up and throws. The caller owns the returned binding. A successful fallback includes `recoveredFrom` for diagnostics. For synchronous loaders the optional third argument reports an already observed dependency failure for the alternate, or `undefined` if none is known. See [shared dependencies](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation). Never wrap submission in an open. A lost answer can hide accepted work.

Use `bench/` only to reproduce [measurements](docs/measurements.md). Check [known wrong answers](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark) and `git check-attr deprecated -- <file>` before reusing a result. A successful benchmark can silently omit failed cases.

For a standalone local consumer, run `bun run pack:local` with an absolute output directory. Install the archive or unpack it unchanged as a file dependency. This keeps build tools and Git hooks out of the consumer.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.
