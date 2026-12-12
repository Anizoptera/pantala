// Refuses a commit whose staged files name a private token: every tracked file here is public, and a
// private project name or local path in one cannot be taken back once pushed. Tokens live in the
// gitignored `.private/leak-tokens`, one per line (`#` starts a comment).
const tokensFile = Bun.file(".private/leak-tokens");
if (!(await tokensFile.exists())) {
  console.error("leak-check: .private/leak-tokens is missing; create it before committing.");
  process.exit(1);
}
const tokens = (await tokensFile.text())
  .split("\n")
  .map((line) => line.trim().toLowerCase())
  .filter((line) => line !== "" && !line.startsWith("#"));
const staged = Bun.spawnSync([
  "git",
  "diff",
  "--cached",
  "--name-only",
  "--diff-filter=ACMR",
  "-z",
]);
const files = staged.stdout.toString().split("\0").filter(Boolean);
let hits = 0;
for (const file of files) {
  const text = (await Bun.file(file).text()).toLowerCase();
  for (const token of tokens) {
    if (text.includes(token)) {
      console.error(`leak-check: ${file} contains a private token; move that text to .private/.`);
      hits++;
    }
  }
}
process.exit(hits === 0 ? 0 : 1);
