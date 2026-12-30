import { $ } from "bun";
import { copyFile } from "node:fs/promises";

/** Build an example of the workspace without its symbols and copy what Cargo made to `file`. */
export async function buildExample(
  name: string,
  file: string,
  options: string[],
  env: Record<string, string> = {},
) {
  // Chrome starts no module above 8 MB on the thread of a page. The checks for overflow stay.
  const small = options.some((option) => option.startsWith("wasm32"))
    ? ["-Copt-level=1", "-Cdebug-assertions=on"]
    : [];
  const lines =
    await $`cargo rustc ${options} --example ${name} --message-format=json -- -C strip=symbols ${small}`
      .cwd("rust")
      .env({ ...process.env, ...env })
      .quiet()
      .text();
  // Only Cargo knows where the target, the profile and a shared build folder put it.
  const built = lines
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { target?: { name: string }; filenames?: string[] })
    .findLast((message) => message.target?.name === name)?.filenames?.[0];
  if (!built) throw new Error(`Cargo built no ${name}.`);
  await copyFile(built, file);
}
