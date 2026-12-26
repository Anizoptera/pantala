import type { Withdrawal } from "./withdrawal";

/** Lets this many calls run at once. The others wait, oldest first. */
export function moduleQueue(limit: number) {
  let running = 0;
  // The argument says whether a place is free for it.
  const waiting = new Set<(admitted: boolean) => void>();
  return {
    isFull: () => running >= limit,
    enter: () => void running++,
    /** Give the place of a finished call to the one that waits longest. */
    leave() {
      const [next] = waiting;
      if (next) next(true);
      else running--;
    },
    untilAdmitted(signal: Withdrawal | undefined) {
      return new Promise<boolean>((resolve) => {
        const abort = () => settled(false);
        function settled(admitted: boolean) {
          waiting.delete(settled);
          signal?.forget(abort);
          resolve(admitted);
        }
        waiting.add(settled);
        signal?.watch(abort);
      });
    },
  };
}
