import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

// Check the index by default. Only pre-commit prepares it. Reading the working
// copy instead can both miss a staged leak and publish an unstaged edit.
function refuse(reason: string): never {
  console.error(`leak-check: ${reason}`);
  process.exit(1);
}

function git(args: string[], stdin?: Buffer, index?: string) {
  const result = Bun.spawnSync(["git", ...args], {
    stdin: stdin ?? "ignore",
    env: index ? { ...process.env, GIT_INDEX_FILE: index } : process.env,
  });
  if (result.exitCode !== 0) refuse(`git ${args[0]} failed: ${result.stderr}`);
  return result.stdout;
}

const tokensFile = Bun.file(".private/leak-tokens");
if (!(await tokensFile.exists()))
  refuse("Create .private/leak-tokens with one private name per line.");
const tokens = (await tokensFile.text())
  .split("\n")
  .map((line) => line.trim().toLowerCase())
  .filter((line) => line !== "" && !line.startsWith("#"));

if (!tokens.length)
  refuse("Add private names to .private/leak-tokens, one per line. Comments start with #.");

const leaks = new Set<string>();
function check(label: string, text: string) {
  const lower = text.toLowerCase();
  if (tokens.some((token) => lower.includes(token))) leaks.add(label);
}

function rejectLeaks() {
  if (leaks.size)
    refuse(
      `Private tokens in ${[...leaks].join(", ")}. Move private details to .private/ and remove them from the commit.`,
    );
}

const [, , action, message] = Bun.argv;
if (action === "--message") {
  if (!message) refuse("--message needs the commit message file path.");
  check("the commit message", await Bun.file(message).text());
  rejectLeaks();
  process.exit(0);
}
if (action && action !== "--prepare")
  refuse("Use --prepare, --message <file> or no arguments to check the index.");

// With rename detection off, each raw header has exactly one NUL-delimited
// path. Removing a private path must work, including by renaming it.
const changes = git([
  "diff",
  "--cached",
  "--raw",
  "--no-abbrev",
  "--no-renames",
  "--diff-filter=AMT",
  "-z",
]);
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const fields = utf8.decode(changes).split("\0");
const staged = [];
for (let i = 0; i < fields.length - 1; i += 2) {
  const [, mode, , hash] = fields[i]!.split(" ");
  const path = fields[i + 1];
  if (!path || !mode || !hash)
    refuse("Cannot identify a staged path. Inspect git diff --cached --raw.");
  if (path.toLowerCase().split("/").includes(".private")) {
    refuse(`${path} is private. Unstage it and keep it outside the public tree.`);
  }
  check(`The path ${path}`, path);
  if (mode === "160000") continue; // A gitlink names a commit and carries no blob.
  staged.push({ path, mode, hash });
}
if (!staged.length) {
  rejectLeaks();
  process.exit(0);
}

// One Git process reads the candidate. A blob may contain any delimiter,
// so advance by byte length and verify each reply against the requested ID.
const hashes = staged.map(({ hash }) => hash).join("\n") + "\n";
const blobs = git(["cat-file", "--batch"], Buffer.from(hashes));
let offset = 0;
// Read the candidate's formatting rules too. A local editor change must not alter a commit.
const rules = mkdtempSync(join(tmpdir(), "native-boundary-format-"));
process.on("exit", () => rmSync(rules, { recursive: true, force: true }));
const config = join(rules, ".oxfmtrc.json");
const ruled = git(["ls-files", "-z", "--", ".oxfmtrc.json"]).length;
writeFileSync(config, ruled ? git(["show", ":.oxfmtrc.json"]) : "{}");
// `bun fmt --staged` refuses a file with unstaged edits, and a path commit leaves its fix staged in reverse.
function format(path: string, text: Buffer) {
  const args = ["fmt", "--no-script", `--config=${config}`, `--stdin-filepath=${path}`];
  const result = Bun.spawnSync([process.execPath, ...args], { stdin: text });
  if (result.exitCode !== 0) refuse(`Cannot format staged ${path}: ${result.stderr}`);
  return result.stdout;
}
const fixes = new Map<string, { before: Buffer; after: Buffer; mode: string }>();
for (const { path, mode, hash } of staged) {
  const newline = blobs.indexOf(10, offset);
  const [id, type, size] = blobs.toString("utf8", offset, newline).split(" ");
  const end = newline + 1 + Number(size);
  if (newline < 0 || id !== hash || type !== "blob" || blobs[end] !== 10)
    refuse(`Cannot read staged ${path}. Check the index with git diff --cached --raw.`);
  const before = blobs.subarray(newline + 1, end);
  offset = end + 1;
  const prepare =
    action === "--prepare" &&
    mode.startsWith("100") &&
    (path.endsWith(".ts") || path.endsWith(".json"));
  check(path, prepare ? utf8.decode(before) : before.toString());
  if (!prepare) continue;
  const after = format(path, before);
  if (after.equals(before)) continue;
  check(path, after.toString());
  fixes.set(path, { before, after, mode });
}
rejectLeaks();
if (fixes.size) {
  let updates = "";
  for (const [path, { mode, after }] of fixes) {
    const hash = git(["hash-object", "-w", "--stdin"], after).toString().trim();
    updates += `${mode} ${hash}\t${path}\0`;
  }
  const input = Buffer.from(updates);
  const stage = ["update-index", "-z", "--index-info"];
  git(stage, input);
  // A path commit uses a temporary index for HEAD and installs the held
  // index.lock afterwards. Updating just the former stages a reverse edit.
  if (basename(process.env.GIT_INDEX_FILE ?? "").startsWith("next-index-")) {
    const held = `${git(["rev-parse", "--git-dir"]).toString().trim()}/index.lock`;
    if (existsSync(held)) git(stage, input, held);
  }
  for (const [path, { before, after }] of fixes) {
    // A deletion, symlink or partial edit belongs to the working copy alone.
    if (lstatSync(path, { throwIfNoEntry: false })?.isFile() && readFileSync(path).equals(before)) {
      writeFileSync(path, after);
    }
  }
}
