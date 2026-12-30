import { discardUnread } from "./calls-values";
import { turnSpent } from "./calls-port";
import { nextTurn } from "./turns";

/** What Rust offers of a stream. */
export type Source = {
  next(
    signal: AbortSignal,
  ): Promise<{ ok: true; value: unknown[] | ArrayBufferView } | { ok: false; error: null }>;
  close(): void;
};

export function stream(
  source: Source,
  holdRead: () => (() => void) | undefined,
  requireOpen: () => void,
): AsyncIterableIterator<unknown, undefined> {
  const stop = new AbortController();
  let ready: unknown[] = [];
  let at = 0;
  let open = true;
  let last: Promise<unknown> | undefined;
  let reading = 0;
  function close() {
    // It refuses where too little stack is left. Then nothing has changed, and it can be repeated.
    source.close();
    open = false;
  }
  function pop(): Promise<IteratorResult<unknown, undefined>> {
    // Take it out last. Where the stack ends before, the next pull still finds it.
    const item = Promise.resolve({ done: false as const, value: ready[at] });
    ready[at++] = undefined;
    return item;
  }
  async function take(release?: () => void): Promise<IteratorResult<unknown, undefined>> {
    try {
      // Only a new poll passes through the port's delivery budget. A batch or
      // cancellation can settle a chain of pulls entirely in microtasks.
      // Another reader may spend the next turn before this one resumes.
      if (!open || at < ready.length) {
        while (turnSpent(false)) await new Promise<void>(nextTurn);
      } else {
        try {
          // A pre-close admission may still poll. Later reads can only drain a batch.
          if (!release) requireOpen();
          const answer = await source.next(stop.signal);
          if (!answer.ok) close();
          else {
            // An array of numbers is one value, whatever its length.
            ready = ArrayBuffer.isView(answer.value) ? [answer.value] : answer.value;
            at = 0;
          }
        } catch (error) {
          // Leaving the loop stops a read on purpose.
          if (open) {
            close();
            throw error;
          }
        }
      }
      if (!open) {
        // A reply may have settled just before return() cancelled the read.
        if (at < ready.length) {
          discardUnread(ready, at);
          ready = [];
        }
        return { done: true, value: undefined };
      }
      return pop();
    } finally {
      // The settled promise owns the delivered item. An idle iterator must not pin
      // its last chunk (or a native handle) until the caller asks for another one.
      if (!--reading) last = undefined;
      release?.();
    }
  }
  return {
    // Reserve in request order. Waiting for the previous poll first loses reads on service close.
    next: () => {
      // Most items already arrived. An async function costs more than handing one over.
      if (open && !reading && at < ready.length && !turnSpent(false)) return pop();
      const release = open ? holdRead() : undefined;
      const pull = () => take(release);
      reading++;
      const taken = last ? last.then(pull, pull) : pull();
      // A buffered or closed reader can finish inside pull(). Only outstanding
      // reads need a successor to wait for them.
      if (reading) last = taken;
      return taken;
    },
    async return() {
      if (open) {
        close();
        stop.abort();
        const unread = ready;
        ready = [];
        discardUnread(unread, at);
      }
      return { done: true, value: undefined };
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}
