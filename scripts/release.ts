import { $ } from "bun";
import { name, version } from "../package.json";
import crates from "../rust/Cargo.toml";

// Publishes what the registries lack, so a release that stopped halfway continues when it runs again.
// Only the release workflow runs this, because npm signs the origin of a package on GitHub alone.
const tag = process.env.GITHUB_REF_NAME;
const versions = {
  tag: tag ?? "v" + version,
  npm: "v" + version,
  crates: "v" + crates.workspace.package.version,
};
if (new Set(Object.values(versions)).size !== 1)
  throw new Error("These name different versions: " + JSON.stringify(versions));

/** Only a clear "not found" allows a publication. A registry that is down has not said that. */
async function lacks(url: string) {
  const answer = await fetch(url, { headers: { "user-agent": "pantala release script" } });
  if (answer.status !== 404 && !answer.ok) throw new Error(`${url} answered ${answer.status}.`);
  return answer.status === 404;
}

const missing: string[] = [];
for (const crate of ["pantala-derive", "pantala"])
  if (await lacks(`https://crates.io/api/v1/crates/${crate}/${version}`)) missing.push(crate);
// `check:rust` built both from their packed files. Code of other crates must not run beside the token.
if (missing.length)
  await $`cargo publish --locked --no-verify ${missing.flatMap((crate) => ["-p", crate])}`.cwd(
    "rust",
  );

if (await lacks(`https://registry.npmjs.org/${name.replace("/", "%2f")}/${version}`))
  await $`publish-clean -- --access public --provenance --tag ${version.includes("-") ? "next" : "latest"}`;
