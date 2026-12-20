import type { Binding, BindingResult, incompatible } from "./binding";
import type { Opening } from "./acquire";
import { acquireFresh, deniedHandoff, failure } from "./acquire";

type Service<T> = T & { close(): void };
type Result<T> = BindingResult<Service<T>>;
type Group<T> = Opening & {
  stop: AbortController;
  waiting: Set<(result: Result<T>) => void>;
  borrowers: number;
  ready?: Result<T>;
};

// A scope owns one immutable offer order and one authority. Only library
// discovery suspends. Projections are synchronous, so no open waits on another.
export function share<T extends object>(binding: Binding<T>, mismatch: typeof incompatible) {
  let current: Group<T> | undefined;
  function detach(group: Group<T>) {
    if (current === group) current = undefined;
  }
  function release(group: Group<T>, owner: Service<T>) {
    if (--group.borrowers || group.waiting.size) return;
    detach(group);
    owner.close();
  }
  function publish(group: Group<T>, result: Result<T>) {
    if (!result.ok) detach(group);
    group.ready = result;
    for (const deliver of group.waiting) {
      group.waiting.delete(deliver);
      deliver(result);
    }
  }

  return (signal?: AbortSignal): Promise<Result<T>> => {
    if (signal?.aborted) return Promise.resolve(failure("cancelled", [], [signal.reason]));
    const group: Group<T> = (current ??= {
      steps: [],
      stop: new AbortController(),
      waiting: new Set(),
      borrowers: 0,
    });
    return new Promise((resolve) => {
      function cancel() {
        // Publication checks each signal before handoff. Aborting discovery
        // now would detach a generation already serving another borrower.
        if (group.ready) return;
        if (group.waiting.size === 1) {
          // The last withdrawal still receives any rollback failure. A new
          // generation may proceed without waiting for the old check to finish.
          detach(group);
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
      function deliver(result: Result<T>) {
        // Renewing permission can reenter close on the last sibling. Reserve
        // before calling out and give back the same reservation on refusal.
        if (result.ok) group.borrowers++;
        signal?.removeEventListener("abort", cancel);
        if (!result.ok) return resolve(result);
        let declined = signal?.aborted ? undefined : deniedHandoff(binding, result.steps);
        if (signal?.aborted) declined = failure("cancelled", group.steps, [signal.reason]);
        else if (declined && !reused) {
          // A later borrower can be refused without entry. During publication
          // the initializer already ran, even if nobody gets the service.
          declined = failure(
            "failed",
            [...group.steps, ...declined.steps],
            [...declined.error.causes],
          );
        }
        if (declined) {
          try {
            release(group, result.value);
          } catch (cause) {
            return resolve(failure("failed", group.steps, [...declined.error.causes, cause]));
          }
          return resolve(declined);
        }
        resolve(
          Object.freeze({
            ...result,
            value: lease({ owner: result.value, group, release }),
          }),
        );
      }
      const reused = group.ready;
      if (reused) return deliver(reused);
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

// Pass the release inputs directly. A closure created in deliver can keep the
// caller's signal and promise alive long after the handoff.
function lease<T extends object>(loan: {
  owner: Service<T>;
  group: Group<T>;
  release(group: Group<T>, owner: Service<T>): void;
}): Service<T> {
  // The owner is already frozen and guards each call. Capture just the key
  // so a closed borrower cannot keep the owner or its group alive.
  let live: typeof loan | undefined = loan;
  const view = Object.create(null);
  for (const key of Reflect.ownKeys(loan.owner)) {
    if (key === "close") continue;
    view[key] = (...args: unknown[]) => {
      if (!live) throw new Error("Borrow closed. Borrow the service again.");
      const call = Reflect.get(live.owner, key) as (...args: unknown[]) => unknown;
      return call(...args);
    };
  }
  view.close = () => {
    const held = live;
    live = undefined;
    if (held) held.release(held.group, held.owner);
  };
  return Object.freeze(view);
}
