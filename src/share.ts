import type { Attempt, Binding, BindingResult, Closable, incompatible } from "./binding";
import type { Opening, ReleaseFailure } from "./acquire";
import { acquireFresh, deniedHandoff, failure, openingSignal } from "./acquire";
import { Withdrawal } from "./withdrawal";
import { exposeShared } from "./ownership";

type Service<T> = T & Closable;
type Result<T> = BindingResult<Service<T>>;
type Shared<T extends object> = BindingResult<ReturnType<typeof exposeShared<T>>>;
type Pending<T extends object> = Opening & {
  stop: Withdrawal | undefined;
  waiting: Set<(result: Published<T>) => void>;
  withdrawn?: (() => void)[] | undefined;
  withdrawnSteps?: readonly Attempt[];
};
type Ready<T extends object> = {
  result: Extract<Shared<T>, { ok: true }>;
  borrowers: number;
  release(): void;
};
type Failure = Extract<BindingResult<never>, { ok: false }>;
type Published<T extends object> = Ready<T> | Failure | Opening;

function settleWithdrawals<T extends object>(this: Pending<T>) {
  if (!this.withdrawn) return;
  for (const settle of this.withdrawn) settle();
  this.withdrawn = undefined;
}

// Only shared delivery needs to defer the error until release.
function denial(kind: "refused" | "failed", steps: readonly Attempt[], causes: unknown[]) {
  return { kind, steps, causes };
}
type Denial = ReturnType<typeof denial>;

// Keep the shared attempt intact. Permission checks and release can each
// withdraw a borrower, so add its private reason only after cleanup.
function declined(
  steps: readonly Attempt[],
  signal: Withdrawal | undefined,
  denied: Denial | undefined,
  cleanup: ReleaseFailure | undefined,
  causes: unknown[] = [],
) {
  const status = steps.at(-1)?.status;
  const failed =
    cleanup || denied?.kind === "failed" || status === "failed" || status === "check failed";
  if (denied) causes.push(...denied.causes);
  if (signal?.aborted) causes.push(signal.reason);
  if (cleanup) causes.push(cleanup.cause);
  return failure(failed ? "failed" : "cancelled", steps, causes);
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
  function publish(group: Pending<T>, result: Shared<T> | Opening) {
    // One reservation covers publication, including reentrant permission
    // checks. If nobody accepts, every refusal shares the same close outcome.
    const outcome = "ok" in result && result.ok ? { result, borrowers: 1, release } : result;
    if (current === group) current = "result" in outcome ? outcome : undefined;
    for (const deliver of group.waiting) deliver(outcome);
    if ("result" in outcome) group.cleanup = returnReservation(outcome);
    group.settleWithdrawals();
  }

  function reuse(ready: Ready<T>, signal?: Withdrawal): Result<T> {
    // Permission renewal can close the last sibling. Reserve before calling
    // out. Only a failed final release implicates the original startup.
    ready.borrowers++;
    const denied = deniedHandoff(binding, ready.result.steps, "reuse", denial);
    if (!denied && !signal?.aborted) return lease(ready);
    const cleanup = returnReservation(ready);
    if (denied && !signal?.aborted && !cleanup)
      return failure(denied.kind, denied.steps, denied.causes);
    return declined(cleanup ? ready.result.steps : (denied?.steps ?? []), signal, denied, cleanup);
  }

  return (source?: AbortSignal): Promise<Result<T>> => {
    const cancellation = openingSignal(source);
    if (cancellation && "error" in cancellation) return Promise.resolve(cancellation);
    const signal = cancellation;
    if (current && "result" in current) return Promise.resolve(reuse(current, signal));
    // An unsignalled first borrower stays through discovery. Later borrowers
    // can still withdraw, but none can cancel the group's work.
    current ??= {
      steps: [],
      causes: [],
      stop: signal && new Withdrawal(),
      waiting: new Set(),
      settleWithdrawals,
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
          group.stop?.abort();
        } else if (group.waiting.delete(deliver)) {
          if (group.awaitingCheck) withdraw();
          else (group.withdrawn ??= []).push(withdraw);
        }
      }
      let denied: Denial | undefined;
      function withdraw() {
        // Attempts only append. Borrowers leaving at the same point can
        // share one frozen prefix while a sibling tries the next route.
        const { steps } = group;
        if (group.withdrawnSteps?.length !== steps.length)
          group.withdrawnSteps = Object.isFrozen(steps) ? steps : steps.slice();
        resolve(
          declined(group.withdrawnSteps, signal, denied, group.cleanup, group.causes.slice()),
        );
      }
      function deliver(outcome: Published<T>) {
        signal?.forget(cancel);
        if (!("result" in outcome))
          return "error" in outcome && !signal?.aborted ? resolve(outcome) : withdraw();
        if (!signal?.aborted) denied = deniedHandoff(binding, outcome.result.steps, "open", denial);
        if (denied || signal?.aborted) (group.withdrawn ??= []).push(withdraw);
        else {
          outcome.borrowers++;
          resolve(lease(outcome));
        }
      }
      group.waiting.add(deliver);
      signal?.watch(cancel);
      if (group.waiting.size === 1)
        void acquireFresh(binding, mismatch, exposeShared, group.stop, group).then(
          (result) => publish(group, result),
          (cause) => publish(group, failure("failed", [], [cause])),
        );
    });
  };
}

function lease<T extends object>(ready: Ready<T>): Result<T> {
  return Object.freeze({ ...ready.result, value: ready.result.value.borrow(ready) });
}
