// An engine pushes every argument, eight bytes each.
const pushes = (bytes: number): readonly unknown[] => Array.from({ length: bytes / 8 }, () => 0);
const SOME = pushes(8 << 10);
/** What a host, Rust and the function it runs here need together, and a fifth more. */
const MUCH = pushes(96 << 10);
/** So far below a place with plenty there is still much. */
const NEAR = 256 << 10;
let plenty: readonly unknown[] | undefined;
function nothing() {}

/**
 * Throws where the stack is nearly spent, before anything has changed. A program that goes too deep
 * mostly runs out inside a call, its deepest place. Without this the stack could end between
 * noting a call and clearing that up.
 *
 * `much` takes 3 µs. A function that Rust runs on this stack needs it: where such a function cannot
 * start, Node ends the process, and where its answer cannot go back, the service has to stop. A
 * Rust function that itself needs a lot of stack before it calls back can still get there.
 */
export function requireStack(much: boolean) {
  Reflect.apply(nothing, undefined, much ? MUCH : SOME);
}

/**
 * The same as `requireStack(true)` in a tenth of a microsecond, for whoever can ask how many bytes
 * are `left`. That number alone would not do, because an engine stops long before the system does,
 * and only the engine knows where. So see once that there is plenty at some depth.
 */
export function stackGuard(left: () => number) {
  // Nothing is above it, also where `left` never knows.
  let enough = Number.NaN;
  return () => {
    const now = left();
    if (now >= enough) return;
    requireStack(true);
    if (!Number.isNaN(enough)) return;
    plenty ??= pushes((96 << 10) + NEAR);
    try {
      Reflect.apply(nothing, undefined, plenty);
      enough = now - NEAR;
    } catch {
      // Too deep to tell. A call from higher up will.
    }
  };
}
