# native-boundary

`native-boundary` is a TypeScript package and Rust crate in development. Its goal is one typed call across JavaScript and Rust that chooses a route, recovers safely and releases resources with the least total work.

Applications define the [answer and allowed effects](HLD.md). The library should improve each Bun and Node caller by replacing [repeated fallback decisions](docs/boundary.md#what-to-share) while preserving ownership of live handles. There are no usable package exports yet.

Use `bench/` only to reproduce [measurements](docs/measurements.md). Check [known wrong answers](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark) and `git check-attr deprecated -- <file>` before reusing a result. A successful benchmark can silently omit failed cases.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.
