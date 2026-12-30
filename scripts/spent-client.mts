// Copied beside the generated service and run on each host by check-installed.ts.
//
// A program that goes too deep mostly runs out of stack inside this library, because that is its
// deepest place. Whole calls are made here at every depth where the stack can end. The answers after
// them must be right, every promise must settle, and closing must leave nothing in Rust.
import { strict as assert } from "node:assert";
import { addonCalls, nativeCalls, openService } from "native-boundary/binding";
// @ts-ignore The import exists only there.
import { textSearch, type Document, type TextSearch } from "./textSearch.ts";
import { atTheEnd } from "./deepest.mts";
import { ends, until } from "./until.mts";

// A host can end quietly while something is still awaited. Only the last line clears this.
process.exitCode = 1;
const [route, file] = process.argv.slice(2);
assert(file);

async function open() {
  const opened = await openService(
    route === "Node-API"
      ? addonCalls(file!, "callTextSearch", textSearch)
      : nativeCalls(file!, textSearch),
  );
  assert(opened.ok);
  return opened.value;
}

// An engine can reject the promise of a call and then have no stack to hand it out.
process.on("unhandledRejection", (error) => {
  if (!(error instanceof RangeError)) throw error;
});

type Call = (search: TextSearch, document: Document, later: Promise<unknown>[]) => unknown;
const calls: Record<string, Call> = {
  text: (search) => search.reverse("ab"),
  method: (_, document) => document.append(new Uint8Array(3)),
  open(search) {
    const opened = search.openDocument("x");
    if (opened.ok) opened.value.close();
  },
  function: (_, document) => document.keepLines(() => true),
  // Pushing would be a call too, and could lose the promise.
  later: (_, document, later) => (later[later.length] = document.nextLine()),
  asked: (search, _, later) => (later[later.length] = search.sumAnswers([1, 2], (one) => one)),
};

const watch = await open();
for (const [name, call] of Object.entries(calls)) {
  // An addon refuses to lend a function to a call that answers at once.
  if (name === "function" && route === "Node-API") continue;
  const before = watch.openDocuments();
  const search = await open();
  const opened = search.openDocument("a\nb");
  assert(opened.ok);
  const document = opened.value;
  const later: Promise<unknown>[] = [];
  atTheEnd(() => call(search, document, later));
  await ends(() => "every " + name + " settled", Promise.allSettled(later));
  assert.equal(search.reverse("abc"), "cba", name);
  // It takes the document along, but only once it sees that no call is inside any more.
  search.close();
  await until("closing left nothing after " + name, () => watch.openDocuments() <= before);
}
watch.close();
process.exitCode = 0;
