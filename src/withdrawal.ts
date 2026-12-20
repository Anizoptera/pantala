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

  // Detach first so reentrant cleanup cannot change which waiters receive the abort.
  handleEvent() {
    const waits = this.waits;
    this.waits = undefined;
    if (typeof waits === "function") waits();
    else if (waits) for (const cancel of waits) cancel();
  }
}

type Check = Promise<string | undefined>;
type Waiter = { resolve(result: string | undefined): void; reject(cause: unknown): void };
type SharedCheck = { promise: Check; waits?: Set<Waiter> | null };
export type Discovery = Check | SharedCheck;
export type DiscoveryState = { awaitingCheck?: boolean };

// A .then per open retains cancelled requests until compilation finishes.
// Subscribe once while pending. Settled checks must keep normal promise order.
export function shareCheck(promise: Check) {
  const check: SharedCheck = { promise };
  promise.then(
    (result) => {
      if (check.waits) for (const wait of check.waits) wait.resolve(result);
      check.waits = null;
    },
    (cause) => {
      if (check.waits) for (const wait of check.waits) wait.reject(cause);
      check.waits = null;
    },
  );
  return check;
}

// Only discovery can be abandoned. It owns no handle and may still finish
// (or reject) for another reader after this caller leaves.
export function waitForCheck(check: Discovery, signal?: Withdrawal, opening?: DiscoveryState) {
  if (opening) opening.awaitingCheck = true;
  const shared = "promise" in check;
  const pending = shared ? check.promise : check;
  if (!signal) return pending;
  const waits = shared && check.waits !== null ? (check.waits ??= new Set<Waiter>()) : undefined;
  const { promise, resolve, reject } = Promise.withResolvers<string | undefined>();
  const wait: Waiter = {
    resolve(result) {
      signal.forget(cancel);
      resolve(result);
    },
    reject(cause) {
      // An abort can run before the opener resumes. Every borrower still
      // here must see this failure, even if a sibling keeps the open alive.
      if (opening) opening.awaitingCheck = false;
      signal.forget(cancel);
      reject(cause);
    },
  };
  const cancel = () => {
    waits?.delete(wait);
    resolve(undefined);
  };
  if (waits) waits.add(wait);
  else pending.then(wait.resolve, wait.reject);
  if (signal.aborted) cancel();
  else signal.watch(cancel);
  return promise;
}
