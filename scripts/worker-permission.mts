// Only process exit proves that the last delivery left no blocked native waiter.
import assert from "node:assert/strict";
import { addonCalls, cachedBinding, nativeCalls } from "@anizoptera/pantala/binding";
import { cLibrary, copyMemory } from "@anizoptera/pantala/c";
// @ts-ignore Generated beside the installed client.
import { wordTools } from "./wordTools.ts";
// @ts-ignore Generated beside the installed client.
import { labels } from "./labels.ts";

process.exitCode = 1;
const [file, addon, shapes] = process.argv.slice(2);
assert(file && addon && shapes && process.permission);
const echo = { args: ["i8"], returns: "i8" } as const;
const delayed = cachedBinding(cLibrary(shapes, { echo_i8: { ...echo, later: true } }));
const read = cachedBinding(nativeCalls(file, wordTools));
if (!process.permission.has("worker")) {
  let entries = 0;
  const load = cachedBinding(
    addonCalls(addon, "callTextSearch", wordTools, () => {
      entries++;
      throw Error("entered without a worker");
    }),
  );
  for (const result of [load(), read(), delayed()]) {
    assert(!result.ok && result.error.effect === "none");
    assert.match(String(result.error.causes[0]), /worker/i);
  }
  assert.equal(entries, 0);
  const own = cachedBinding(addonCalls(file, wordTools))();
  assert(own.ok, "The library as its own addon must not ask for a worker");
  assert.deepEqual(await Promise.all(["a bb", "c"].map((text) => own.value.longestWord(text))), [
    "bb",
    "c",
  ]);
  for (const binding of [nativeCalls(file, labels), addonCalls(addon, "callTextSearch", labels)]) {
    const opened = cachedBinding(binding)();
    assert(opened.ok, "A synchronous handle must work without worker access");
    const label = opened.value.label("kept");
    assert.equal(label.text(), "kept");
    label.close();
    assert.throws(() => label.text(), { effect: "none" });
  }
  const direct = cachedBinding(cLibrary(shapes, { echo_i8: echo }))();
  assert(direct.ok && direct.value.echo_i8(-5) === -5);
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
  // Opening a mixed service must not reserve a worker for direct use.
  const idle = [nativeCalls(file, wordTools), addonCalls(addon, "callTextSearch", wordTools)].map(
    (binding) => {
      const service = cachedBinding(binding)();
      assert(service.ok);
      assert.equal(service.value.countWords("direct only"), 2);
      return service.value;
    },
  );
  const pending = delayed();
  assert(pending.ok);
  process.permission.drop("worker");
  assert.equal(await longestWord("still running"), "running");
  for (const service of idle) {
    await assert.rejects(service.longestWord("never submitted"), { effect: "none" });
    assert.equal(service.countWords("still direct"), 2);
  }
  await assert.rejects(pending.value.echo_i8(5), { effect: "none" });
  process.permission.drop("ffi");
  assert(!read().ok);
  const lost = c();
  assert(!lost.ok && lost.error.effect === "none");
  assert.throws(() => copyMemory(1n, 1), /permission/i);
  assert.throws(() => countWords("x"), /permission denied/i);
}
process.exitCode = 0;
