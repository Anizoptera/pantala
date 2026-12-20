// A caller can withdraw several requests across independent sharing scopes.
// Subscribe only during a wait. An idle signal must retain no finished opens.
export class Withdrawal {
  private waits: (() => void) | Set<() => void> | undefined;
  private stopped = false;

  // A shared attempt has no caller signal. Its last borrower stops it.
  constructor(private readonly source?: AbortSignal) {}

  get aborted() {
    // The host updates the signal before invoking any reentrant listener.
    return this.source?.aborted ?? this.stopped;
  }

  // abort(reason) accepts any JS value. Keep it opaque through delivery.
  get reason(): unknown {
    return this.source?.reason;
  }

  watch(cancel: () => void) {
    // A group waits on one prerequisite at a time. Only overlapping
    // requests from the same caller need a collection.
    if (!this.waits) {
      this.waits = cancel;
      this.source?.addEventListener("abort", this, { once: true });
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
    this.source?.removeEventListener("abort", this);
  }

  abort() {
    this.stopped = true;
    this.handleEvent();
  }

  // Dispatch directly from the host listener. Each waiter can capture
  // an error stack here, so another frame costs once per withdrawal.
  handleEvent() {
    const waits = this.waits;
    this.waits = undefined;
    if (typeof waits === "function") waits();
    else if (waits) for (const cancel of waits) cancel();
  }
}

// Only discovery can be abandoned. It owns no handle and may still finish
// (or reject) for another reader after this caller leaves.
export function waitForCheck(pending: Promise<string | undefined>, signal: Withdrawal) {
  const { promise, resolve, reject } = Promise.withResolvers<string | undefined>();
  const cancel = () => resolve(undefined);
  pending.then(resolve, reject);
  if (signal.aborted) cancel();
  else signal.watch(cancel);
  return promise.finally(() => signal.forget(cancel));
}
