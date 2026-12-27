// Only process exit proves that the last delivery left no blocked native waiter.
import assert from "node:assert/strict";
import { addonCalls, cachedBinding, nativeCalls } from "native-boundary/binding";
import { cLibrary, copyMemory } from "native-boundary/c";
// @ts-ignore Generated beside the installed client.
import { wordTools } from "./wordTools.ts";

process.exitCode = 1;
const [file, addon] = process.argv.slice(2);
assert(file && addon && process.permission);
const read = cachedBinding(nativeCalls(file, wordTools));
if (!process.permission.has("worker")) {
  let entries = 0;
  const load = cachedBinding(
    addonCalls(addon, "callTextSearch", wordTools, () => {
      entries++;
      throw Error("entered without a worker");
    }),
  );
  for (const result of [load(), read()]) {
    assert(!result.ok && result.error.effect === "none");
    assert.match(String(result.error.causes[0]), /worker/i);
  }
  assert.equal(entries, 0);
} else {
  const opened = read();
  assert(opened.ok);
  const { longestWord, countWords } = opened.value;
  // Reuse after idle and drain overlapping calls before dropping the grant.
  assert.equal(await longestWord("a bb"), "bb");
  assert.deepEqual(await Promise.all([longestWord("c"), longestWord("d")]), ["c", "d"]);
  // Functions and variables of a C library need the same grant, also after it was given once.
  const c = cachedBinding(
    cLibrary(file, { address: { symbol: wordTools.symbol, data: "address" } }),
  );
  assert(c().ok);
  process.permission.drop("ffi");
  assert(!read().ok);
  const lost = c();
  assert(!lost.ok && lost.error.effect === "none");
  assert.throws(() => copyMemory(1n, 1), /permission/i);
  assert.throws(() => countWords("x"), /permission denied/i);
}
process.exitCode = 0;
