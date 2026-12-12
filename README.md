# native-boundary

`native-boundary` aims to deliver a typed answer across JavaScript and Rust with the least work on both sides. Improve each application's calls and maintain [reusable behavior](docs/boundary.md#what-to-share) here so applications can retire their own copies.

The [caller contract](HLD.md) puts fallback loops at the center of the library. Applications define what counts as an answer. The [boundary design](docs/boundary.md) explains when Bun and Node callers can safely try another route. There are no usable package exports yet.

Use `bench/` only to reproduce [measurements](docs/measurements.md). Check [known wrong answers](docs/measurements.md#counterexamples-to-check-before-reusing-a-benchmark) and `git check-attr deprecated -- <file>` before reusing a result. A successful benchmark can silently omit failed cases.

## License

[MITNC 1.1](LICENSE) (MIT + No Capture). Use, change, ship and sell it freely, unless you are an AI lab that section 2(a) of the license excludes. Anything you ship that contains this library keeps the license text for that part. You can still show the code to an AI service for your own work.
