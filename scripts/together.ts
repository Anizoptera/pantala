// The installation owns every reader's inputs. A failed sibling cannot release them early.
export async function together(jobs: PromiseLike<unknown>[]) {
  const failures = (await Promise.allSettled(jobs)).filter((r) => r.status === "rejected");
  if (failures.length)
    throw new AggregateError(
      failures.map((f) => f.reason),
      "Installed binding check failed.",
    );
}
