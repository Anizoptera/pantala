import type { Binding, BindingResult, incompatible } from "./binding";
import type { Opening } from "./acquire";
import { acquireFresh, deniedHandoff, failure } from "./acquire";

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
    let declined = signal?.aborted ? undefined : deniedHandoff(binding, result.steps);
    if (signal?.aborted) declined = failure("cancelled", [...result.steps], [signal.reason]);
    else if (declined && phase === "open") {
      // Only a later borrower can be refused without entry. During
      // publication startup has already run, even if nobody gets access.
      declined = failure(
        "failed",
        [...result.steps, ...declined.steps],
        [...declined.error.causes],
      );
    }
    if (!declined) return Object.freeze({ ...result, value: lease(ready) });
    try {
      ready.release();
      return declined;
    } catch (cause) {
      return failure("failed", [...result.steps], [...declined.error.causes, cause]);
    }
  }

  return (signal?: AbortSignal): Promise<Result<T>> => {
    if (signal?.aborted) return Promise.resolve(failure("cancelled", [], [signal.reason]));
    if (current && "result" in current) {
      current.borrowers++;
      return Promise.resolve(handoff(current, signal, "reuse"));
    }
    current ??= { steps: [], stop: new AbortController(), waiting: new Set() };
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
          // A synchronous startup callback can cancel just this borrower.
          // Snapshot before settlement so its siblings can finish the open.
          const steps = group.steps.slice();
          if (group.entering !== undefined)
            steps.push({ route: group.entering, status: "cancelled" });
          resolve(failure("cancelled", steps, [signal?.reason]));
        }
      }
      function deliver(outcome: Published<T>) {
        signal?.removeEventListener("abort", cancel);
        resolve("result" in outcome ? handoff(outcome, signal, "open") : outcome);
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
