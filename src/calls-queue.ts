import type { Withdrawal } from "./withdrawal";

type Turn = { readonly ready: Promise<void> | undefined; release(): void };

// A Set scans deleted entries on each new iterator. Keeping the iterator
// instead can retain old tables while a stalled queue receives withdrawals.
type Waiter = Turn & {
  previous: Waiter | undefined;
  next: Waiter | undefined;
  grant(): void;
};

/** What a call holds besides its arguments: its promise, its turn and its task in Rust. About. */
const OVERHEAD = 1024;

/**
 * Charge one unfinished call as its encoded size becomes known. A getter can start
 * another call mid-conversion, so checking available space without reserving it lets
 * both spend the same bytes. Only the sole reservation may exceed the budget.
 */
export function inputBudget(most = 256 * 1024 * 1024) {
  let held = 0;
  return {
    resize(previous: number | undefined, bytes: number) {
      const others = held - (previous === undefined ? 0 : previous + OVERHEAD);
      if (others && others + bytes + OVERHEAD > most) return false;
      held = others + bytes + OVERHEAD;
      return true;
    },
    give(bytes: number) {
      held -= bytes + OVERHEAD;
    },
  };
}

/** Lets this many calls run at once. The others wait, oldest first. */
export function moduleQueue(limit: number) {
  let running = 0;
  let first: Waiter | undefined;
  let last: Waiter | undefined;
  function leave() {
    // Transfer directly. A fresh call must never see a vacancy ahead of a waiter.
    if (first) first.grant();
    else running--;
  }
  // Immediate calls need no per-call allocation. Only the queue can hand
  // out a release action, so callers never infer ownership from a wait.
  const immediate = { ready: undefined, release: leave };
  return function reserve(signal?: Withdrawal): Turn {
    if (running < limit) {
      running++;
      return immediate;
    }
    // Reserve before conversion. A getter can submit a younger call or
    // cancel an older one, handing us its place even if conversion throws.
    const { promise, resolve } = Promise.withResolvers<void>();
    const turn: Waiter = {
      ready: promise,
      release: finishWaiting,
      previous: last,
      next: undefined,
      grant() {
        turn.release = leave;
        finishWaiting();
      },
    };
    function finishWaiting() {
      const { previous, next } = turn;
      if (previous) previous.next = next;
      else if (first === turn) first = next;
      else return; // Withdrawal already unlinked this call before conversion failed.
      if (next) next.previous = previous;
      else last = previous;
      turn.previous = turn.next = undefined;
      signal?.forget(finishWaiting);
      resolve();
    }
    if (last) last.next = turn;
    else first = turn;
    last = turn;
    signal?.watch(finishWaiting);
    return turn;
  };
}
