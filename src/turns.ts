/** Go on after everything else that is due. Pages have no `setImmediate`. */
export function nextTurn(work: () => void) {
  if (typeof setImmediate === "function") setImmediate(work);
  else setTimeout(work, 0);
}

/** Go on after timers too. Immediates that follow an I/O event run before any timer. */
export const afterTimers =
  typeof setImmediate === "function"
    ? (work: () => void) => nextTurn(() => nextTurn(work))
    : nextTurn;
