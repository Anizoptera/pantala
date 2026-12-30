// A program that goes too deep mostly runs out of stack inside this library, because that is its
// deepest place. This makes calls at every depth where the stack can end.
import { strict as assert } from "node:assert";

/** This many calls in a row that had room show that the end is behind. */
const ROOM = 100;
/** One frame of the descent can be larger than the place that matters, so start at other depths. */
const DESCENTS = 200;

/**
 * Go down until the stack ends, then call once from every frame on the way back. Searching for a
 * depth instead never comes to an end, because an engine needs less stack for a function it has
 * seen often. What a call has to say about its answer it keeps for later, as all it throws counts as
 * the end.
 */
export function atTheEnd(call: () => unknown) {
  let ended = 0;
  let fitted = 0;
  function below() {
    try {
      below();
    } catch {
      // The end itself. Every frame above it goes on from here.
    }
    if (fitted >= ROOM) return;
    try {
      call();
      fitted++;
    } catch {
      fitted = 0;
      ended++;
    }
  }
  for (let descent = 0; descent < DESCENTS; descent++) {
    fitted = 0;
    // Every argument takes eight bytes of the stack.
    Reflect.apply(below, undefined, Array(2 * descent).fill(0));
    assert(fitted >= ROOM, "no call had room again");
  }
  assert(ended, "no call met the end of the stack");
}
