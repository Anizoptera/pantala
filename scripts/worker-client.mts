// A worker can disappear without closing anything. Rust must neither crash nor keep what it held.
import assert from "node:assert/strict";
import { once } from "node:events";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { addonCalls, joinCalls, nativeCalls, openService } from "native-boundary/binding";
// @ts-ignore The import exists only there.
import { fewPlaces } from "./fewPlaces.ts";
// @ts-ignore The import exists only there.
import { textSearch } from "./textSearch.ts";

const [route, file] = process.argv.slice(2);
assert(file && (route === "FFI" || route === "Node-API"));
const both = joinCalls({ places: fewPlaces, search: textSearch });
const opened = await openService(
  route === "FFI" ? nativeCalls(file, both) : addonCalls(file, "callTextSearch", both),
);
if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
assert.equal(opened.route, route);
const { places, search } = opened.value;

if (!isMainThread) {
  // Rust works for this thread, owes it an answer and holds an object of it.
  void places.block();
  const document = search.openDocument("a\nb");
  assert(document.ok);
  Reflect.set(globalThis, "held", document);
  while (!places.inside()) await new Promise((resolve) => setTimeout(resolve, 1));
  parentPort!.postMessage("ready", []);
  setInterval(() => {}, 1000);
} else {
  process.exitCode = 1;
  const mine = search.openDocument("one");
  assert(mine.ok);
  for (let round = 0; round < 6; round++) {
    const worker = new Worker(new URL(import.meta.url), { argv: [route, file] });
    await once(worker, "message");
    assert.equal(search.openDocuments(), 2);
    // Its work ends after it, when Rust has nobody left to tell, or right in the middle.
    const ended = worker.terminate();
    if (round % 2) await ended;
    places.letGo(true);
    await ended;
    while (places.inside()) await new Promise((resolve) => setTimeout(resolve, 1));
    places.letGo(false);
    // Deno reports the end before the thread has gone.
    const patience = Date.now() + 10_000;
    while (search.openDocuments() > 1 && Date.now() < patience)
      await new Promise((resolve) => setTimeout(resolve, 1));
    assert.equal(search.lineCount(mine.value), 1);
    assert.equal((await search.listRowsLater(3)).length, 3);
    assert.equal(search.openDocuments(), 1, "a document outlived its worker in round " + round);
  }
  opened.value.close();
  process.exitCode = 0;
}
