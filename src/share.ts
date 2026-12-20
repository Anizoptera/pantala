import type { Binding, BindingResult, incompatible } from "./binding";
import type { Opening } from "./acquire";
import { acquireFresh, deniedHandoff, failure, withdrawal } from "./acquire";

type Service<T> = T & { close(): void };
type Result<T> = BindingResult<Service<T>>;
type Pending<T> = Opening & {
  stop: AbortController;
  waiting: Set<(result: Published<T>) => void>;
};
type Ready<T> = {
  result: Extract<Result<T>, { ok: true }>;
  keys: (string | symbol)[];
  borrowers: number;
  release(): void;
};
type Published<T> = Ready<T> | Extract<Result<T>, { ok: false }>;

// A scope owns one immutable offer order and one authority. Only library
// discovery suspends. Projections are synchronous, so no open waits on another.
export function share<T extends object>(binding: Binding<T>, mismatch: typeof incompatible) {
  let current: Pending<T> | Ready<T> | undefined;
  function release(this: Ready<T>) {
    if (--this.borrowers) return;
    if (current === this) current = undefined;
    this.result.value.close();
  }
  function publish(group: Pending<T>, result: Result<T>) {
    // Reserve all handoffs before the first permission check can reenter.
    // The live owner needs neither the waiter list nor its abort controller.
    const outcome: Published<T> = result.ok
      ? { result, keys: Reflect.ownKeys(result.value), borrowers: group.waiting.size, release }
      : result;
    if (current === group) current = "result" in outcome ? outcome : undefined;
    for (const deliver of group.waiting) deliver(outcome);
  }

  function handoff(
    ready: Ready<T>,
    signal: AbortSignal | undefined,
    phase: "open" | "reuse",
  ): Result<T> {
    const { result } = ready;
    const denied = signal?.aborted ? undefined : deniedHandoff(binding, result.steps, phase);
    if (!denied && !signal?.aborted) return Object.freeze({ ...result, value: lease(ready) });
    // Both permission checks and release can withdraw the borrower. Read
    // its reason only after returning the reservation, even when close fails.
    let cleanup: { cause: unknown } | undefined;
    try {
      ready.release();
    } catch (cause) {
      cleanup = { cause };
    }
    if (denied && !signal?.aborted && !cleanup) return denied;
    const causes = denied ? [...denied.error.causes] : [];
    if (signal?.aborted) causes.push(signal.reason);
    if (cleanup) {
      causes.push(cleanup.cause);
      return failure("failed", result.steps, causes);
    }
    // A withdrawn reuse did not run the original startup.
    const steps = denied?.steps ?? (phase === "open" ? result.steps : []);
    return failure(denied?.error.kind === "failed" ? "failed" : "cancelled", steps, causes);
  }

  return (signal?: AbortSignal): Promise<Result<T>> => {
    if (signal?.aborted) return Promise.resolve(failure("cancelled", [], [signal.reason]));
    if (current && "result" in current) {
      current.borrowers++;
      return Promise.resolve(handoff(current, signal, "reuse"));
    }
    current ??= { steps: [], causes: [], stop: new AbortController(), waiting: new Set() };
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
          group.stop.abort(signal?.reason);
        } else if (group.waiting.delete(deliver)) {
          if (group.entering) (group.withdrawn ??= []).push(withdraw);
          else withdraw();
        }
      }
      function withdraw() {
        resolve(withdrawal(group, signal?.reason));
      }
      function deliver(outcome: Published<T>) {
        signal?.removeEventListener("abort", cancel);
        if ("result" in outcome) resolve(handoff(outcome, signal, "open"));
        else if (signal?.aborted) withdraw();
        else resolve(outcome);
      }
      group.waiting.add(deliver);
      signal?.addEventListener("abort", cancel, { once: true });
      if (group.waiting.size === 1)
        void acquireFresh(binding, mismatch, group.stop.signal, group).then(
          (result) => publish(group, result),
          (cause) => publish(group, failure("failed", [], [cause])),
        );
    });
  };
}

// Capture the shared owner outside delivery so the borrow never retains
// the caller's signal or promise.
function lease<T extends object>(ready: Ready<T>): Service<T> {
  // The owner is already frozen and guards each call. Capture just the key
  // so a closed borrower cannot keep the owner or its group alive.
  let live: Ready<T> | undefined = ready;
  const view = Object.create(null);
  for (const key of ready.keys) {
    if (key === "close") continue;
    view[key] = (...args: unknown[]) => {
      if (!live) throw new Error("Borrow closed. Borrow the service again.");
      const call = Reflect.get(live.result.value, key) as (...args: unknown[]) => unknown;
      return call(...args);
    };
  }
  view.close = () => {
    const held = live;
    live = undefined;
    held?.release();
  };
  return Object.freeze(view);
}
