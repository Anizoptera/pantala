import type { Binding, BindingResult } from "./binding";
import { deniedHandoff, failure } from "./acquire";

type Service<T> = T & { close(): void };
type Result<T> = BindingResult<Service<T>>;
type Group<T> = {
  stop: AbortController;
  waiting: Set<(result: Result<T>) => void>;
  borrowers: number;
  ready?: Result<T>;
};

// A scope owns one immutable offer order and one authority. Only library
// discovery suspends. Projections are synchronous, so no open waits on another.
export function share<T extends object>(
  binding: Binding<T>,
  open: (signal: AbortSignal) => Promise<Result<T>>,
) {
  let current: Group<T> | undefined;
  function detach(group: Group<T>) {
    if (current === group) current = undefined;
  }
  function release(group: Group<T>, owner: Service<T>) {
    if (--group.borrowers) return;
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
      stop: new AbortController(),
      waiting: new Set(),
      borrowers: 0,
    });
    return new Promise((resolve) => {
      function cancel() {
        if (group.waiting.size === 1) {
          // The last withdrawal still receives any rollback failure. A new
          // generation may proceed without waiting for the old check to finish.
          detach(group);
          group.stop.abort();
        } else if (group.waiting.delete(deliver)) {
          resolve(failure("cancelled", [], [signal?.reason]));
        }
      }
      function deliver(result: Result<T>) {
        signal?.removeEventListener("abort", cancel);
        if (!result.ok) return resolve(result);
        const denied = deniedHandoff(binding, result.steps);
        const declined = signal?.aborted ? failure("cancelled", [], [signal.reason]) : denied;
        if (declined) {
          if (!group.borrowers && !group.waiting.size) {
            detach(group);
            try {
              result.value.close();
            } catch (cause) {
              return resolve(
                failure("failed", [{ route: result.route, status: "failed" }], [cause]),
              );
            }
          }
          return resolve(declined);
        }
        group.borrowers++;
        resolve(
          Object.freeze({
            ...result,
            value: lease(result.value, () => release(group, result.value)),
          }),
        );
      }
      if (group.ready) return deliver(group.ready);
      group.waiting.add(deliver);
      signal?.addEventListener("abort", cancel, { once: true });
      if (group.waiting.size === 1)
        void open(group.stop.signal).then(
          (result) => publish(group, result),
          (cause) => publish(group, failure("failed", [], [cause])),
        );
    });
  };
}

function lease<T extends object>(owner: Service<T>, release: () => void): Service<T> {
  // The owner is already frozen and guards each call. Capture just the key
  // so a closed borrower cannot keep the owner or its group alive.
  let live: { owner: Service<T>; release(): void } | undefined = { owner, release };
  const view = Object.create(null);
  for (const key of Reflect.ownKeys(owner)) {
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
    held?.release();
  };
  return Object.freeze(view);
}
