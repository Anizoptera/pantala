// A program that goes too deep mostly runs out of stack inside this library, because that is its
// deepest place. This makes calls at every depth where the stack can end.
import { strict as assert } from "node:assert";

/**
 * This many calls in a row that threw nothing show that the end is behind. A promise only rejects,
 * so go on for longer than anything here asks for: the last trouble is where that is just met.
 */
const ROOM = 1500;
/** One frame of the descent can be larger than the place that matters, so start at other depths. */
const DESCENTS = 25;

/**
 * Go down until the stack ends, then call once from every frame on the way back. Searching for a
 * depth instead never comes to an end, because an engine needs less stack for a function it has
 * seen often. What a call has to say about its answer it keeps for later, as all it throws counts as
 * the end. Tells how many calls ended and how many had room at last.
 */
export function descend(call: () => unknown, start: number) {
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
  // Every argument takes eight bytes of the stack.
  Reflect.apply(below, undefined, Array(2 * start).fill(0));
  return { ended, fitted };
}

/** Descend many times. Whatever ended must leave the next calls working. */
export function atTheEnd(call: () => unknown) {
  let all = 0;
  for (let start = 0; start < DESCENTS; start++) {
    const { ended, fitted } = descend(call, start);
    assert(fitted >= ROOM, "no call had room again");
    all += ended;
  }
  assert(all, "no call met the end of the stack");
}
