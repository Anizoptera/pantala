# native-boundary

Give a JavaScript or Rust caller the answer it needs with as little work as possible on both sides. The same typed call should automatically use the best available combination of transport, representation and execution for its runtime, recover where safe and release what it owns.

The [design](HLD.md) covers a TypeScript package and Rust crate. Bun and Node are the initial hosts. There are no usable package exports yet. Track implementation in the [roadmap](ROADMAP.md).

Use `bench/` only to reproduce [measurements](docs/measurements.md). Check [known wrong answers](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark) and `git check-attr deprecated -- <file>` before reusing a result. A successful benchmark can silently omit failed cases.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.
