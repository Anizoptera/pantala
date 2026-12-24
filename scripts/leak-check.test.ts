import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

test("the hooks publish only the formatted candidate and keep private material out", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "native-boundary-index-"));
  // Never inherit a parent hook's index, signing settings or repository.
  const env = {
    HOME: cwd,
    PATH: [dirname(process.execPath), process.env.PATH].join(delimiter),
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const write = (path: string, text: string) => writeFileSync(join(cwd, path), text);
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(["git", ...args], { cwd, env });
    if (result.exitCode !== 0) throw new Error(`git ${args[0]}: ${result.stderr}`);
    return result.stdout.toString();
  };
  const refuse = (message: string, reason: string) => {
    const result = Bun.spawnSync(["git", "commit", "-qm", message], { cwd, env });
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toString()).toContain(`leak-check: ${reason}`);
  };
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    git("config", "core.hooksPath", ".githooks");
    for (const path of [".githooks", ".gitignore", ".tool-versions"]) {
      cpSync(resolve(import.meta.dir, "..", path), join(cwd, path), { recursive: true });
    }
    cpSync(join(import.meta.dir, "leak-check.ts"), join(cwd, "scripts/leak-check.ts"));
    symlinkSync(resolve(import.meta.dir, "../node_modules"), join(cwd, "node_modules"), "dir");
    const tokens = join(cwd, ".private/leak-tokens");
    await Bun.write(tokens, "hiddenword\n");
    // Both the source and its formatting rules can have unstaged edits.
    write(".oxfmtrc.json", '{"semi":false}');
    write("first.ts", "const value=1");
    git("add", "first.ts", ".oxfmtrc.json");
    write(".oxfmtrc.json", '{"semi":true}');
    write("first.ts", "const value=2");
    git("commit", "-qm", "partial");
    expect(git("show", "HEAD:first.ts")).toBe("const value = 1\n");
    expect(await Bun.file(join(cwd, "first.ts")).text()).toBe("const value=2");

    write("next file.json", "{}");
    git("add", "next file.json");
    git("commit", "-qm", "selected", "--only", "--", "next file.json");
    expect(git("show", "HEAD:next file.json")).toBe("{}\n");
    expect(git("status", "--porcelain", "--", "next file.json")).toBe("");

    write("first.ts", 'const value="HiddenWord"');
    // A previous file can contain both binary separators and multibyte text.
    write("binary", "λ\0\n");
    git("add", "binary", "first.ts");
    write("first.ts", "const value=3");
    refuse("staged only", "Private tokens in first.ts");
    git("add", "first.ts");
    refuse("HIDDENWORD", "Private tokens in the commit message");
    write(".private/note", "unlisted");
    git("add", "-f", ".private/note");
    refuse("forced", ".private/note is private");
    git("rm", "--cached", ".private/note");
    write(".private/leak-tokens", "# empty\n");
    refuse("no rules", "Add private names");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
  // Each commit starts the real hooks. The limit only ends a hang, never a slow machine.
}, 60_000);
