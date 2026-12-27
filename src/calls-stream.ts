import { discardUnread } from "./calls-values";

/** What Rust offers of a stream. */
export type Source = {
  next(
    signal: AbortSignal,
  ): Promise<{ ok: true; value: unknown[] | ArrayBufferView } | { ok: false; error: null }>;
  close(): void;
};

export function stream(source: Source): AsyncIterableIterator<unknown, undefined> {
  const stop = new AbortController();
  let ready: unknown[] = [];
  let at = 0;
  let open = true;
  let last: Promise<unknown> = Promise.resolve();
  let reading = 0;
  function close() {
    open = false;
    source.close();
  }
  async function take(): Promise<IteratorResult<unknown, undefined>> {
    try {
      return await read();
    } finally {
      reading--;
    }
  }
  async function read(): Promise<IteratorResult<unknown, undefined>> {
    if (open && at === ready.length) {
      try {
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
    // Readers can ask again before they were answered. Rust would run both reads at once. The first
    // goes out now, so closing the service right after it does not refuse it.
    next: () => {
      const taken = reading++ ? last.then(take, take) : take();
      last = taken;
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
          last = Promise.resolve();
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
