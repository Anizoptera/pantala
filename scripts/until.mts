// How a check waits for what another thread does. A check that measures time blames the library when
// the machine stood still, so these ask whether the program itself could run and still never got
// there.
import { strict as assert } from "node:assert";

/** Look until it holds. Each look counts once, however long the machine takes over it. */
export async function until(what: string, holds: () => boolean) {
  for (let looks = 0; !holds(); looks++) {
    assert(looks < 10_000, "frozen before " + what);
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

/**
 * Wait for a promise. Looking at it again and again would keep waking the event loop and so hide an
 * answer that forgot to wake it. One timer hides nothing. When even that comes late, the whole
 * program stood still, and it starts again.
 */
export async function ends<T>(what: () => string, promise: Promise<T>, patience = 10_000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const frozen = new Promise<never>((_, reject) => {
    const arm = () => {
      const due = performance.now() + patience;
      timer = setTimeout(() => {
        if (performance.now() - due > patience / 10) arm();
        else reject(new Error("frozen before " + what()));
      }, patience);
    };
    arm();
  });
  try {
    return await Promise.race([promise, frozen]);
  } finally {
    clearTimeout(timer);
  }
}
