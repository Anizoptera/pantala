# native-boundary

Use the private ESM package to open a binding on Bun or Node. [The design](docs/boundary.md) covers more than the package exports. The Rust crate has no public items. Its [binding generator](docs/boundary.md#generating-bindings) runs offline.

The [compatibility targets](docs/compatibility.md) describe what full replacement requires. Neither artifact currently replaces `ts-rs` or provides a general foreign function interface.

Applications define the [answer and allowed effects](HLD.md). Pass one permitted route to force it. Pass two distinct routes in preference order only when **every** failure leaves the first route fully cleaned up and safe to abandon. Both helpers can try the alternate even after failed cleanup. Forcing one route prevents that retry but removes recovery. This API cannot guarantee both fallback and stopping on failed rollback.

Use `openBindingAsync` for a loader returning a promise. Use `openBinding` only with a known synchronous loader. JavaScript and widened TypeScript results can pass a pending promise through as a successful binding.

```ts
import { openBinding } from "native-boundary/open";

function connect(load: (route: "preferred" | "alternate") => { close(): void }) {
  const result = openBinding(["preferred"] as const, load);
  if (!result.ok) throw result.error;
  return result.value;
}
```

Close the returned binding after its last use. A successful fallback includes `recoveredFrom`. Record the route at loader entry if you need diagnostics. [Failure handling](docs/measurements.md#construction-and-generated-bindings) can run user code on thrown objects, reverse nested errors or hide a cause. An error array cannot identify the attempts.

The optional third argument to `openBinding` reports a known [dependency failure](docs/boundary.md#when-a-fallback-loop-earns-a-shared-implementation) for the alternate, or `undefined`. Record this check separately. A blocked route, a throwing check and a failed alternate can produce the same error summary. Never wrap submission in an open. A lost answer can hide accepted work.

Use `bench/` only to reproduce [measurements](docs/measurements.md). Check [known wrong answers](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark) and `git check-attr deprecated -- <file>` before reusing a result. A successful benchmark can silently omit failed cases.

For a standalone local consumer, run `bun run pack:local` with an absolute output directory. Install the archive or unpack it unchanged as a file dependency. This keeps build tools and Git hooks out of the consumer.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.
