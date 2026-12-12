// Refuses a commit that would publish a private token: every tracked file here is public, and a private
// project name or local path cannot be taken back once pushed. Tokens live in the gitignored
// `.private/leak-tokens`, one per line (`#` starts a comment), matched case-insensitively.
//
// Usage: `bun scripts/leak-check.ts` (pre-commit: staged paths and staged contents) or
// `bun scripts/leak-check.ts --message <file>` (commit-msg: the message text).
//
// Why the staged blob (`git show :<path>`), not the file on disk: a commit publishes the index, and a
// file edited after `git add` would otherwise be judged on bytes the commit does not carry.
// Why paths too: a file NAME holding a private name is published just like its contents.
const tokensFile = Bun.file(".private/leak-tokens");
if (!(await tokensFile.exists())) {
  console.error(
    "leak-check: .private/leak-tokens is missing, so nothing can be checked; create it before committing.",
  );
  process.exit(1);
}
const tokens = (await tokensFile.text())
  .split("\n")
  .map((line) => line.trim().toLowerCase())
  .filter((line) => line !== "" && !line.startsWith("#"));

const leaks = (label: string, text: string): string[] => {
  const lower = text.toLowerCase();
  return tokens.filter((token) => lower.includes(token)).map(() => label);
};

const found: string[] = [];
const messageAt = Bun.argv.indexOf("--message");
if (messageAt !== -1) {
  const path = Bun.argv[messageAt + 1];
  if (path === undefined) {
    console.error("leak-check: --message needs the commit message file path.");
    process.exit(1);
  }
  found.push(...leaks("the commit message", await Bun.file(path).text()));
} else {
  const staged = Bun.spawnSync([
    "git",
    "diff",
    "--cached",
    "--name-only",
    "--diff-filter=ACMR",
    "-z",
  ]);
  if (staged.exitCode !== 0) {
    console.error(`leak-check: git diff failed: ${staged.stderr.toString()}`);
    process.exit(1);
  }
  for (const path of staged.stdout.toString().split("\0").filter(Boolean)) {
    found.push(...leaks(`the path ${path}`, path));
    const blob = Bun.spawnSync(["git", "show", `:${path}`]);
    if (blob.exitCode !== 0) {
      console.error(`leak-check: cannot read the staged ${path}: ${blob.stderr.toString()}`);
      process.exit(1);
    }
    found.push(...leaks(path, blob.stdout.toString()));
  }
}
for (const where of new Set(found)) {
  console.error(
    `leak-check: ${where} names a private token. Every tracked file and message here is public: move that text to .private/.`,
  );
}
process.exit(found.length === 0 ? 0 : 1);
