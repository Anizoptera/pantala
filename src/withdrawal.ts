import { requireStack } from "./stack";

/**
 * What one abort signal has to stop. Opens and calls can overlap on it, so the signal gets one
 * listener, and only while something waits.
 */
export class Withdrawal {
  private waits: (() => void) | Set<() => void> | undefined;

  constructor(private readonly source: AbortSignal) {}

  get aborted() {
    // The host updates the signal before invoking any reentrant listener.
    return this.source.aborted;
  }

  // abort(reason) accepts any JS value. Keep it opaque through delivery.
  get reason(): unknown {
    return this.source.reason;
  }

  watch(cancel: () => void) {
    // Only overlapping requests from the same caller need a collection.
    if (!this.waits) {
      this.waits = cancel;
      this.source.addEventListener("abort", this, { once: true });
    } else if (typeof this.waits === "function") this.waits = new Set([this.waits, cancel]);
    else this.waits.add(cancel);
  }

  forget(cancel: () => void) {
    if (!this.waits) return;
    if (typeof this.waits !== "function") {
      this.waits.delete(cancel);
      if (this.waits.size) return;
    } else if (this.waits !== cancel) return;
    this.waits = undefined;
    this.source.removeEventListener("abort", this);
  }

  // Detach first so reentrant cleanup cannot change which waiters receive the abort.
  handleEvent() {
    try {
      requireStack(true);
    } catch {
      // Whoever aborts so deep cannot be told that it failed, so do it once the stack is free.
      queueMicrotask(() => this.handleEvent());
      return;
    }
    const waits = this.waits;
    this.waits = undefined;
    if (typeof waits === "function") waits();
    else if (waits) for (const cancel of waits) cancel();
  }
}

// Only discovery can be abandoned. It owns nothing yet, so it may finish after its caller left.
export function waitForCheck(check: Promise<string | undefined>, signal?: Withdrawal) {
  if (!signal) return check;
  const { promise, resolve, reject } = Promise.withResolvers<string | undefined>();
  const cancel = () => resolve(undefined);
  check.then(
    (result) => {
      signal.forget(cancel);
      resolve(result);
    },
    (cause) => {
      signal.forget(cancel);
      reject(cause);
    },
  );
  if (signal.aborted) cancel();
  else signal.watch(cancel);
  return promise;
}
