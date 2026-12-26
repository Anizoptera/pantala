import type { Withdrawal } from "./withdrawal";

/** Lets this many calls run at once. The others wait, oldest first. */
export function moduleQueue(limit: number) {
  let running = 0;
  const waiting = new Set<() => void>();
  function leave() {
    // Transfer directly. A fresh call must never see a vacancy ahead of a waiter.
    const [next] = waiting;
    if (next) next();
    else running--;
  }
  function enter(signal?: Withdrawal) {
    if (running < limit) {
      running++;
      return;
    }
    // Reserve before conversion. A getter can submit a younger call or
    // cancel an older one, handing us its place even if conversion throws.
    const { promise, resolve } = Promise.withResolvers<void>();
    let admitted = false;
    function finishWaiting() {
      if (!waiting.delete(grant)) return;
      signal?.forget(finishWaiting);
      resolve();
    }
    function grant() {
      admitted = true;
      finishWaiting();
    }
    waiting.add(grant);
    signal?.watch(finishWaiting);
    return { ready: promise, release: () => (admitted ? leave() : finishWaiting()) };
  }
  return { enter, leave };
}
