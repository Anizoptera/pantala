import { isPromise } from "./brands";

export { isPromise };

// A promise where the contract says the work is done may still use the library's memory. Give it the
// right to unload, before throwing. A failed release then has no caller left and surfaces as an
// unhandled rejection.
export function pendingWork(value: Promise<unknown>, finish: () => void = () => {}): never {
  Promise.prototype.then.call(value, finish, finish);
  throw new TypeError("Expected a synchronous answer. Do not repeat the call: it still runs.", {
    cause: value,
  });
}

/** Undo a setup that failed. The caller learns why it failed, and whether undoing it did too. */
export function rollBack(failure: unknown, release: () => void): never {
  try {
    release();
  } catch (cleanup) {
    // oxlint-disable-next-line eslint/preserve-caught-error -- `errors` has it. The cause is what came first.
    throw new AggregateError([failure, cleanup], "Setup and cleanup failed.", { cause: failure });
  }
  throw failure;
}
