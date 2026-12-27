import { discardUnread } from "./calls-values";
import { nextTurn, turnSpent } from "./calls-port";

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
    open = false;
    source.close();
  }
  async function take(release?: () => void): Promise<IteratorResult<unknown, undefined>> {
    try {
      // Only a new poll passes through the port's delivery budget. A batch or
      // cancellation can settle a chain of pulls entirely in microtasks.
      // Another reader may spend the next turn before this one resumes.
      if (!open || at < ready.length) {
        while (turnSpent(false)) await new Promise<void>(nextTurn);
        if (!open) return { done: true, value: undefined };
      }
      return await read(release !== undefined);
    } finally {
      // The settled promise owns the delivered item. An idle iterator must not pin
      // its last chunk (or a native handle) until the caller asks for another one.
      if (!--reading) last = undefined;
      release?.();
    }
  }
  async function read(admitted: boolean): Promise<IteratorResult<unknown, undefined>> {
    if (open && at === ready.length) {
      try {
        // After shutdown only previously requested reads may poll. Anyone can drain a batch
        // already delivered to JS, including one that arrived while this pull was queued.
        if (!admitted) requireOpen();
        const answer = await source.next(stop.signal);
        if (!answer.ok) close();
        // An array of numbers is one value, whatever its length.
        else [ready, at] = [ArrayBuffer.isView(answer.value) ? [answer.value] : answer.value, 0];
      } catch (error) {
        // Leaving the loop stops a read on purpose.
        if (open) {
          close();
          throw error;
        }
      }
    }
    // A reply may have settled just before return() cancelled the read.
    if (!open) {
      discardUnread(ready, at);
      ready = [];
      return { done: true, value: undefined };
    }
    const value = ready[at];
    ready[at++] = undefined;
    return { done: false, value };
  }
  return {
    // Reserve in request order. Waiting for the previous poll first loses reads on service close.
    next: () => {
      const release = open ? holdRead() : undefined;
      const pull = () => take(release);
      reading++;
      const taken = last ? last.then(pull, pull) : pull();
      // A closed reader can finish inside pull(). Only outstanding
      // reads need a successor to wait for them.
      if (reading) last = taken;
      return taken;
    },
    async return() {
      if (open) {
        try {
          close();
        } finally {
          stop.abort();
          const unread = ready;
          ready = [];
          discardUnread(unread, at);
        }
      }
      return { done: true, value: undefined };
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}
