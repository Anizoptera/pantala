// A worker can disappear without closing anything. Rust must neither crash nor keep what it held.
import assert from "node:assert/strict";
import { once } from "node:events";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { addonCalls, joinCalls, nativeCalls, openService } from "@anizoptera/pantala/binding";
import { until } from "./until.mts";
// @ts-ignore The import exists only there.
import { fewPlaces } from "./fewPlaces.ts";
// @ts-ignore The import exists only there.
import { textSearch } from "./textSearch.ts";

const [route, file, job] = process.argv.slice(2);
assert(file && (route === "FFI" || route === "Node-API" || route === "own addon"));
// A forwarding function gives Rust no way to run a function of the caller at once.
const direct = route !== "Node-API";
// A frame-sensitive parent must not have to load or pin the library
// for the worker. Exercise natural shutdown before any parent binding.
if (isMainThread) {
  process.exitCode = 1;
  const owner = new Worker(new URL(import.meta.url), { argv: [route, file, "own"] });
  // Send only after readiness or the preceding answer. Listening through
  // exit also catches a worker that disappears without a final reply.
  const jobs = ["ba\nxyz", "dc\nz"];
  const answers: unknown[] = [];
  owner.on("message", (answer) => {
    answers.push(answer);
    if (answers.length <= jobs.length + 1) owner.postMessage(jobs[answers.length - 1] ?? null, []);
  });
  assert.deepEqual(await once(owner, "exit"), [0]);
  assert.deepEqual(
    answers,
    direct ? ["ready", ["ba"], ["dc"]] : ["ready", { ok: true, value: 5 }, { ok: true, value: 3 }],
  );
}
const both = joinCalls({ places: fewPlaces, search: textSearch });
const opened = await openService(
  route === "FFI"
    ? nativeCalls(file, both)
    : direct
      ? addonCalls(file, both)
      : addonCalls(file, "callTextSearch", both),
);
if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
assert.equal(opened.route, route === "FFI" ? "FFI" : "Node-API");
const { places, search } = opened.value;

if (job === "own") {
  const parent = parentPort!;
  parent.postMessage("ready", []);
  for (;;) {
    const [text] = await once(parent, "message");
    if (text === null) break;
    assert(typeof text === "string");
    const document = search.openDocument(text);
    assert(document.ok);
    // Termination alone would pass even if the worker could never receive a reply.
    if (direct) assert.deepEqual(await search.runningTotal([1, 2]), Float32Array.of(1, 3));
    const answer = direct
      ? document.value.keepLines((line) => ["ab", "cd"].includes(search.reverse(line)))
      : await search.sumAnswers(
          text.split("\n").map((line) => line.length),
          (n) => n,
        );
    document.value.close();
    assert.equal(search.openDocuments(), 0);
    parent.postMessage(answer, []);
  }
  opened.value.close();
  // The final once listener is gone. Deno's parent port has no close method.
} else if (!isMainThread) {
  // Rust works for this thread, owes it an answer and holds an object of it.
  void places.block();
  const document = search.openDocument("a\nb");
  assert(document.ok);
  Reflect.set(globalThis, "held", document);
  await until("the worker computes", () => places.inside() > 0);
  // Packages that load native files ask Node.js for this, and it stops every thread this one started.
  if (!("Bun" in globalThis) && !("Deno" in globalThis)) process.report.getReport();
  parentPort!.postMessage("ready", []);
  // The parent terminates this worker while it still owns the document.
  await once(parentPort!, "message");
} else {
  assert.equal(search.openDocuments(), 0, "the first worker left a document behind");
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
    await until("the work of the worker ended", () => places.inside() === 0);
    places.letGo(false);
    // Deno reports the end before the thread has gone.
    await until(
      "the document of the worker went with it, in round " + round,
      () => search.openDocuments() === 1,
    );
    assert.equal(search.lineCount(mine.value), 1);
    assert.equal((await search.listRowsLater(3)).length, 3);
    assert.equal(search.openDocuments(), 1);
  }
  opened.value.close();
  process.exitCode = 0;
}
