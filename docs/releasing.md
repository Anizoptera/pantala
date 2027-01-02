# Releasing

One version covers the npm package and both crates. A pushed tag `v<version>` starts [the release workflow](../.github/workflows/release.yml), which runs [every check](../.github/workflows/check.yml) on that commit and then `bun run release`. That script publishes what a registry lacks, so a release that stopped halfway goes on when the workflow runs again. A version can never be used twice.

1. Write the version into `package.json` and, twice, into `rust/Cargo.toml`. Run `cargo check` in `rust`, so that the lock file follows. The script refuses to publish when they or the tag differ.
2. Run `bun run check`, `bun run check:installed` and `bun run check:linux`, and what [the rules](../AGENTS.md#rules) name for the change.
3. Commit, push `main` and wait for its check.
4. `git tag -a v<version> -m v<version>` and `git push origin v<version>`.

A version with a hyphen, such as `0.2.0-rc.1`, goes to the npm tag `next`, so nobody gets it without asking.

[publish-clean](https://github.com/Anizoptera/publish-clean) packs the npm package, takes the tools and scripts out of its manifest, checks the archive and uploads exactly that file. `bun run pack:local <folder>` makes the same archive without publishing it, and every check runs against that one.

## A name that is new

Both registries accept the workflow in place of a token, but only for a package that exists. So the workflow publishes the first version with two tokens that live for a day, as [secrets of the repository](https://github.com/Anizoptera/pantala/settings/secrets/actions):

1. `CRATES_IO_BOOTSTRAP_TOKEN` is a [crates.io token](https://crates.io/settings/tokens/new) that may `publish-new` the new names.
2. `NPM_BOOTSTRAP_TOKEN` is a [granular npm token](https://www.npmjs.com/settings/~/tokens/granular-access-tokens/new) that may read and write the scope `@anizoptera`, publish directly and bypass the second factor. npm [stops accepting these for publishing in January 2027](https://docs.npmjs.com/about-access-tokens).
3. Push the tag. A run that stopped halfway goes on with `gh run rerun <id> --failed`.
4. On crates.io, open Settings → Trusted Publishing of each crate and add the GitHub repository `Anizoptera/pantala` with the workflow `release.yml` and no environment. Then delete both secrets and revoke both tokens, or a broken trust stays hidden behind them.
5. Add the same repository and workflow as a trusted publisher on npmjs.com, allowed to `npm publish`, shortly before the second release. npm [drops one that publishes nothing within two days](https://docs.npmjs.com/trusted-publishers/).
