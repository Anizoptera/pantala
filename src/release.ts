import { isPromise } from "node:util/types";
import { stopRetry } from "./retry";

export { isPromise };

// A contract violation cannot prove last access. Hand the reservation to
// the promise before throwing, including when a callback already closed us.
export function pendingWork(value: Promise<unknown>, finish?: () => void): never {
  const error = new TypeError("Expected synchronous completion. Do not retry pending work.", {
    cause: value,
  });
  let releaseFailure: unknown;
  Object.defineProperty(error, "cleanup", { get: () => releaseFailure });
  function settled() {
    try {
      finish?.();
    } catch (cleanup) {
      releaseFailure = cleanup;
    }
  }
  try {
    Promise.prototype.then.call(value, settled, settled);
  } catch (observation) {
    // A broken species leaves the borrow outstanding. Never guess a safe time.
    throw stopRetry(
      new AggregateError(
        [error, observation],
        "Cannot observe completion. Keep the library loaded.",
        { cause: observation },
      ),
    );
  }
  throw stopRetry(error);
}

export function synchronous(value: unknown): void {
  if (isPromise(value)) pendingWork(value);
}

export function releaseOnce(release: () => void): void {
  const result = release();
  synchronous(result);
  if (result !== undefined) throw new TypeError("Release must return void. Cleanup is uncertain.");
}
