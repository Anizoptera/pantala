// Only process exit proves that the last delivery left no blocked native waiter.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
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

  // Lose worker access after admission. The forwarding addon can observe
  // Rust's actual port id even when the service never reaches the caller.
  const held = createRequire(addon)(addon);
  const openedPorts: number[] = [];
  const closedPorts: number[] = [];
  const late = cachedBinding(
    addonCalls(addon, "callTextSearch", wordTools, () => {
      process.permission!.drop("worker");
      return {
        callTextSearch(symbol: string, call: number, input: Uint8Array, output: Uint8Array) {
          const result: number = held.callTextSearch(symbol, call, input, output);
          if (call === 0xffd)
            openedPorts.push(JSON.parse(new TextDecoder().decode(output.subarray(0, result / 4))));
          if ((call & 0xfff) === 0xffc) closedPorts.push(call >>> 12);
          return result;
        },
      };
    }),
  );
  const failed = late();
  assert(!failed.ok && failed.error.effect === "uncertain");
  assert.equal(late(), failed);
  assert.equal(openedPorts.length, 1);
  assert.deepEqual(closedPorts, openedPorts);
}
process.exitCode = 0;
