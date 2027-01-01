import { $ } from "bun";

// The installation owns every reader's inputs. A failed sibling cannot release them early.
export async function together(jobs: PromiseLike<unknown>[]) {
  const failures = (await Promise.allSettled(jobs)).filter((r) => r.status === "rejected");
  if (failures.length)
    throw new AggregateError(
      failures.map((f) => f.reason),
      "Installed binding check failed.",
    );
}

// Far above the slowest complete run, so reaching it means that a client stopped moving.
const frozen = 30 * 60_000;

/**
 * Run a check on its own folder and leave no process behind. A client that hangs would otherwise
 * keep the check waiting for ever and hide what the others found. Every client names the folder in
 * its command, so the folder finds exactly the processes of this run.
 */
export async function withoutSurvivors(dir: string, check: Promise<unknown>, limit = frozen) {
  const freeze = Promise.withResolvers<never>();
  const guard = setTimeout(async () => {
    // Each system has another letter for showing the whole command, which alone names the client.
    const whole = process.platform === "linux" ? "-fa" : "-fl";
    const found = await $`pgrep ${whole} ${dir}`.quiet().nothrow();
    // Without the program an empty list would read as "every client ended".
    const clients = found.exitCode > 1 ? `unknown: ${found.stderr}` : found.stdout || "nothing";
    freeze.reject(new Error(`Frozen after ${limit / 1000} s. Still running:\n${clients}`));
  }, limit);
  try {
    await Promise.race([check, freeze.promise]);
  } finally {
    clearTimeout(guard);
    await $`pkill -KILL -f ${dir}`.quiet().nothrow();
  }
}
