import type { Attempt, Binding, BindingResult, incompatible } from "./binding";
import type { Opening, ReleaseFailure } from "./acquire";
import { acquireFresh, deniedHandoff, failure } from "./acquire";
import { exposeShared, serviceView } from "./ownership";

type Service<T> = T & { close(): void };
type Result<T> = BindingResult<Service<T>>;
type Shared<T extends object> = BindingResult<ReturnType<typeof exposeShared<T>>>;
type Pending<T extends object> = Opening & {
  stop: AbortController | undefined;
  waiting: Set<(result: Published<T>) => void>;
};
type Ready<T extends object> = {
  result: Extract<Shared<T>, { ok: true }>;
  borrowers: number;
  release(): void;
};
type Failure = Extract<BindingResult<never>, { ok: false }>;
type Published<T extends object> = Ready<T> | Failure;

// Keep the shared attempt intact. Permission checks and release can each
// withdraw a borrower, so add its private reason only after cleanup.
function declined(
  steps: readonly Attempt[],
  signal: AbortSignal | undefined,
  denied: Failure | undefined,
  cleanup: ReleaseFailure | undefined,
  causes: unknown[] = [],
) {
  const status = steps.at(-1)?.status;
  const failed =
    cleanup || denied?.error.kind === "failed" || status === "failed" || status === "check failed";
  if (denied) causes.push(...denied.error.causes);
  if (signal?.aborted) causes.push(signal.reason);
  if (cleanup) causes.push(cleanup.cause);
  return failure(
    failed ? "failed" : "cancelled",
    Object.isFrozen(steps) ? steps : steps.slice(),
    causes,
  );
}

// A scope owns one immutable offer order and one authority. Only library
// discovery suspends. Projections are synchronous, so no open waits on another.
export function share<T extends object>(binding: Binding<T>, mismatch: typeof incompatible) {
  let current: Pending<T> | Ready<T> | undefined;
  function release(this: Ready<T>) {
    if (--this.borrowers) return;
    if (current === this) current = undefined;
    this.result.value.close();
  }
  function returnReservation(ready: Ready<T>): ReleaseFailure | undefined {
    try {
      ready.release();
    } catch (cause) {
      return { cause };
    }
  }
  function publish(group: Pending<T>, result: Shared<T>) {
    // One reservation covers publication, including reentrant permission
    // checks. If nobody accepts, every refusal shares the same close outcome.
    const outcome: Published<T> = result.ok ? { result, borrowers: 1, release } : result;
    if (current === group) current = "result" in outcome ? outcome : undefined;
    for (const deliver of group.waiting) deliver(outcome);
    if ("result" in outcome) group.cleanup = returnReservation(outcome);
    if (group.withdrawn) for (const settle of group.withdrawn) settle();
  }

  function reuse(ready: Ready<T>, signal?: AbortSignal): Result<T> {
    // Permission renewal can close the last sibling. Reserve before calling
    // out. Only a failed final release implicates the original startup.
    ready.borrowers++;
    const denied = deniedHandoff(binding, ready.result.steps, "reuse");
    if (!denied && !signal?.aborted) return lease(ready);
    const cleanup = returnReservation(ready);
    if (denied && !signal?.aborted && !cleanup) return denied;
    return declined(cleanup ? ready.result.steps : (denied?.steps ?? []), signal, denied, cleanup);
  }

  return (signal?: AbortSignal): Promise<Result<T>> => {
    if (signal?.aborted) return Promise.resolve(failure("cancelled", [], [signal.reason]));
    if (current && "result" in current) return Promise.resolve(reuse(current, signal));
    // An unsignalled first borrower stays through discovery. Later borrowers
    // can still withdraw, but none can cancel the group's work.
    current ??= {
      steps: [],
      causes: [],
      stop: signal && new AbortController(),
      waiting: new Set(),
    };
    const group = current;
    return new Promise((resolve) => {
      function cancel() {
        // Publication checks each signal before handoff. Aborting discovery
        // now would detach a generation already serving another borrower.
        if (current !== group) return;
        if (group.waiting.size === 1) {
          // The last withdrawal still receives any rollback failure. A new
          // generation may proceed without waiting for the old check to finish.
          current = undefined;
          group.stop?.abort(signal?.reason);
        } else if (group.waiting.delete(deliver)) {
          if (group.entered) (group.withdrawn ??= []).push(withdraw);
          else withdraw();
        }
      }
      let denied: Failure | undefined;
      function withdraw() {
        resolve(declined(group.steps, signal, denied, group.cleanup, group.causes.slice()));
      }
      function deliver(outcome: Published<T>) {
        signal?.removeEventListener("abort", cancel);
        if (!("result" in outcome)) return signal?.aborted ? withdraw() : resolve(outcome);
        if (!signal?.aborted) denied = deniedHandoff(binding, outcome.result.steps, "open");
        if (denied || signal?.aborted) (group.withdrawn ??= []).push(withdraw);
        else {
          outcome.borrowers++;
          resolve(lease(outcome));
        }
      }
      group.waiting.add(deliver);
      signal?.addEventListener("abort", cancel, { once: true });
      if (group.waiting.size === 1)
        void acquireFresh(binding, mismatch, exposeShared, group.stop?.signal, group).then(
          (result) => publish(group, result),
          (cause) => publish(group, failure("failed", [], [cause])),
        );
    });
  };
}

// Capture the shared owner outside delivery so the borrow never retains
// the caller's signal or promise.
function lease<T extends object>(ready: Ready<T>): Result<T> {
  const { keys, live } = ready.result.value;
  const { call, close } = serviceView(live, "Borrow closed. Borrow the service again.", ready);
  const view = Object.create(null);
  let slot = 0;
  for (const key of keys) {
    const index = slot++;
    view[key] = (...args: unknown[]) => call(index, args);
  }
  view.close = () => close();
  return Object.freeze({ ...ready.result, value: Object.freeze(view) });
}
