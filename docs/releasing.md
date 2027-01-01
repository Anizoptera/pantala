# Releasing

One version covers the npm package and both crates. A pushed tag `v<version>` starts [the release workflow](../.github/workflows/release.yml), which runs [every check](../.github/workflows/check.yml) on that commit and then `bun run release`. That script publishes what a registry lacks, so a release that stopped halfway goes on when the workflow runs again. A version can never be used twice.

1. Write the version into `package.json` and, twice, into `rust/Cargo.toml`. Run `cargo check` in `rust`, so that the lock file follows. The script refuses to publish when they or the tag differ.
2. Run `bun run check`, `bun run check:installed` and `bun run check:linux`, and what [the rules](../AGENTS.md#rules) name for the change.
3. Commit, push `main` and wait for its check.
4. `git tag -a v<version> -m v<version>` and `git push origin v<version>`.

A version with a hyphen, such as `0.2.0-rc.1`, goes to the npm tag `next`, so nobody gets it without asking.

[publish-clean](https://github.com/Anizoptera/publish-clean) packs the npm package, takes the tools and scripts out of its manifest, checks the archive and uploads exactly that file. `bun run pack:local <folder>` makes the same archive without publishing it, and every check runs against that one.

## A name that is new

Both registries accept the workflow in place of a token, but only for a package that exists. So a maintainer publishes the first version from a clean checkout of the checked commit:

1. Sign in with `bunx npm login` and `cargo login`, then run `bun run release`. npm asks for the second factor in the browser.
2. On crates.io, open Settings → Trusted Publishing of `pantala` and of `pantala-derive` and add the GitHub repository `Anizoptera/pantala` with the workflow `release.yml` and no environment.
3. Push the tag. The workflow finds everything published and only makes the GitHub release. It needs step 2, because it asks crates.io for its token first.
4. Revoke the token of `cargo login`.
5. Add the same repository and workflow as a trusted publisher on npmjs.com shortly before the second release. npm [drops one that publishes nothing within two days](https://docs.npmjs.com/trusted-publishers/).

Only what the workflow publishes carries a signed statement of its origin, so the first version has none.
