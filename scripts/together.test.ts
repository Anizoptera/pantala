import { $ } from "bun";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withoutSurvivors } from "./together";

const running = async (dir: string) => (await $`pgrep -f ${dir}`.quiet().nothrow().text()).trim();

test("a frozen client is named and ended with its run", async () => {
  const dir = await mkdtemp(join(tmpdir(), "native-boundary-frozen-"));
  try {
    const client = Bun.spawn(["tail", "-f", "/dev/null", join(dir, "client")], {
      stderr: "ignore",
    });
    const outcome = withoutSurvivors(dir, client.exited, 50);
    await expect(outcome).rejects.toThrow(/Frozen after 0.05 s[^]*client/);
    await client.exited;
    expect(await running(dir)).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a passing run leaves no helper behind", async () => {
  const dir = await mkdtemp(join(tmpdir(), "native-boundary-helper-"));
  try {
    const helper = Bun.spawn(["tail", "-f", "/dev/null", join(dir, "helper")], {
      stderr: "ignore",
    });
    await withoutSurvivors(dir, Promise.resolve());
    await helper.exited;
    expect(await running(dir)).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
