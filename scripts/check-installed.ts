import { $ } from "bun";
import { mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { name } from "../package.json";
import { checkServerless } from "./check-serverless";
import { fillClientFolder } from "./client-folder";
import { clientFiles, firstUses, installedClients } from "./installed-clients";
import { checkOldestRust, useOldestHosts } from "./oldest-hosts";
import { together, withoutSurvivors } from "./together";

const [mode] = process.argv.slice(2);
if (process.argv.length > 3 || (mode !== undefined && mode !== "oldest"))
  throw new Error("Use bun run check:installed [oldest].");

// Keep the importer outside this package's self-reference and path aliases.
// A hard kill skips finally. Identify the owner so abandoned installs can be
// distinguished from concurrent checks between reads.
// Node.js refuses a permitted folder that is reached through a link, as the one of macOS is.
const dir = await realpath(await mkdtemp(join(tmpdir(), `pantala-install-${process.pid}-`)));
try {
  await fillClientFolder(dir);
  const client = (of: string) => join(dir, of + "-client.mts");
  const { serviceWasi, bloodModule } = clientFiles(dir);
  // The types of an outside program, and programs that are no host of ours.
  const outside = () => [
    $`tsc --ignoreConfig --strict --declaration --emitDeclarationOnly --target es2022 --module nodenext --lib es2023 --types node --typeRoots node_modules/@types --allowImportingTsExtensions ${["connect", "service", "c", "blood", "worker", "withheld"].map(client)} ${join(dir, "worker-permission.mts")}`,
    $`tsc --ignoreConfig --strict --noEmit --target es2022 --module nodenext --lib es2023,dom,dom.iterable --types node --typeRoots node_modules/@types --allowImportingTsExtensions ${["browser", "wasm"].map(client)}`,
    checkServerless(dir, join(dir, "node_modules", name), serviceWasi, bloodModule),
  ];
  async function clients() {
    const oldest = mode && (await useOldestHosts(dir));
    const first = firstUses(dir, mode !== undefined);
    await first.catch(() => {});
    const others = oldest ? [checkOldestRust(dir)] : outside();
    await together([first, ...others, ...installedClients(dir, oldest)]);
  }
  await withoutSurvivors(dir, clients());
} finally {
  await rm(dir, { recursive: true, force: true }).catch(async (cause) => {
    // Windows keeps a file that a process still has open, and its error names only the folder.
    throw new Error(`Still in use: ${await readdir(dir, { recursive: true })}`, { cause });
  });
}
