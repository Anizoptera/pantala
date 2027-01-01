// Copied beside the generated services and run on each host by check-installed.ts.
//
// A program that goes too deep mostly runs out of stack inside this library, because that is its
// deepest place. Whole calls are made here at every depth where the stack can end. The answers after
// them must be right, every promise must settle, and closing must leave nothing in Rust.
import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { addonCalls, nativeCalls, openService, wasmCalls } from "@anizoptera/pantala/binding";
import type { CallTable } from "@anizoptera/pantala/binding";
// @ts-ignore The import exists only there.
import { lifeCycles } from "./lifeCycles.ts";
// @ts-ignore The import exists only there.
import { shapes } from "./shapes.ts";
// @ts-ignore The import exists only there.
import { textSearch } from "./textSearch.ts";
import { atTheEnd, descend } from "./deepest.mts";
import { ends, until } from "./until.mts";

// A host can end quietly while something is still awaited. Only the last line clears this.
process.exitCode = 1;
const [route, file] = process.argv.slice(2);
assert(file);

async function open<Service extends object>(table: CallTable<Service>) {
  const opened = await openService(
    route === "Wasm"
      ? wasmCalls(await readFile(file!), table)
      : route === "Node-API"
        ? addonCalls(file!, "callTextSearch", table)
        : route === "own addon"
          ? addonCalls(file!, table)
          : nativeCalls(file!, table),
  );
  assert(opened.ok);
  assert.equal(opened.route, route === "own addon" ? "Node-API" : route);
  return opened.value;
}

// An engine can reject the promise of a call and then have no stack to hand it out.
process.on("unhandledRejection", (error) => {
  if (!(error instanceof RangeError)) throw error;
});
// The same for what listens to a signal.
process.on("uncaughtException", (error) => {
  if (!(error instanceof RangeError)) throw error;
});

type Later = Promise<unknown>[];
/** Opens a service of its own and gives back one call of it, a check of its answers and its end. */
type Kind = () => Promise<{ call(later: Later): unknown; right(): unknown; close(): void }>;

const searching =
  (
    call: (
      search: Awaited<ReturnType<typeof openSearch>>["search"],
      document: Awaited<ReturnType<typeof openSearch>>["document"],
      later: Later,
    ) => unknown,
  ): Kind =>
  async () => {
    const { search, document } = await openSearch();
    return {
      call: (later) => call(search, document, later),
      right: () => assert.equal(search.reverse("abc"), "cba"),
      close: () => search.close(),
    };
  };
async function openSearch() {
  const search = await open(textSearch);
  const opened = search.openDocument("a\nb");
  assert(opened.ok);
  return { search, document: opened.value };
}

/** What began long before the stack ended, one for each call of many descents. */
const EARLY = route === "Wasm" ? 2000 : 40_000;

const kinds: Record<string, Kind> = {
  // On Wasm this stops the module, and whoever waits for it then has to hear of that.
  async text() {
    const { search, document } = await openSearch();
    const waiting = Array.from({ length: 9 }, () => document.nextLine());
    return {
      call(later) {
        if (waiting.length) later[later.length] = waiting.pop()!;
        search.reverse("ab");
      },
      right: () => assert.equal(search.reverse("abc"), "cba"),
      close: () => search.close(),
    };
  },
  method: searching((_, document) => document.append(new Uint8Array(3))),
  async object() {
    const { search } = await openSearch();
    const before = search.openDocuments();
    const made: { close(): void }[] = [];
    return {
      call() {
        const opened = search.openDocument("x");
        if (opened.ok) made[made.length] = opened.value;
      },
      right() {
        for (const document of made) document.close();
        assert.equal(search.openDocuments(), before);
      },
      close: () => search.close(),
    };
  },
  // Closing that failed there changed nothing, so it can be done again.
  async closing() {
    const { search } = await openSearch();
    const before = search.openDocuments();
    const made = Array.from({ length: EARLY }, () => search.openDocument("x"));
    let next = 0;
    const close = (at: number) => {
      const opened = made[at];
      if (opened?.ok) opened.value.close();
    };
    return {
      call: () => close(next++),
      right() {
        for (const at of made.keys()) close(at);
        assert.equal(search.openDocuments(), before);
      },
      close: () => search.close(),
    };
  },
  function: searching((_, document) => document.keepLines(() => true)),
  // Pushing would be a call too, and could lose the promise.
  later: searching((_, document, later) => (later[later.length] = document.nextLine())),
  asked: searching(
    (search, _, later) => (later[later.length] = search.sumAnswers([1, 2], (one) => one)),
  ),
  // Whoever goes too deep may be the one who aborts what began long before.
  async aborted() {
    const { search, document } = await openSearch();
    const stops = Array.from({ length: EARLY }, () => new AbortController());
    const lines = stops.map((stop) => document.nextLine(stop.signal));
    return {
      call(later) {
        if (lines.length) later[later.length] = lines.pop()!;
        stops.pop()?.abort();
      },
      right: () => assert.equal(search.reverse("abc"), "cba"),
      close: () => search.close(),
    };
  },
  async stream() {
    const { search } = await openSearch();
    const before = search.counted()[1];
    const streams = Array.from({ length: EARLY }, () => {
      const numbers = search.countUp(9);
      assert(numbers.ok);
      return numbers.value;
    });
    let next = 0;
    return {
      call(later) {
        const stream = streams[next++];
        if (!stream) return;
        later[later.length] = stream.next();
        // It answers later, and also where it failed.
        later[later.length] = stream.return!();
      },
      async right() {
        for (const stream of streams) await stream.return!();
        // A read that still ran holds its stream a little longer.
        await until("every stream left Rust", () => search.counted()[1] === before);
      },
      close: () => search.close(),
    };
  },
  // Rust keeps the object of the caller and asks it later.
  async kept() {
    const service = await open(lifeCycles);
    const adviser = { advise: (thing: { close(): void }) => (thing.close(), 2) };
    return {
      call(later) {
        const advised = service.engage(1, adviser);
        later[later.length] = advised.firstAdvice(1);
        advised.close();
      },
      right: () => assert.equal(service.runs(0), 0),
      close: () => service.close(),
    };
  },
  // The call takes only a number, and still Rust runs a function of the caller on this stack.
  async asking() {
    const service = await open(shapes);
    const opened = service.openLibrary({
      load: async () => ({ ok: true, value: null }),
      store: async () => ({ ok: true }),
      opened: async (bird: { close(): void }) => bird.close(),
      label: () => "novels",
    });
    assert(opened.ok);
    let wrong: unknown;
    return {
      call() {
        const length = opened.value.labelLength();
        if (length !== 6) wrong = length;
      },
      right() {
        assert.equal(wrong, undefined);
        assert.equal(opened.value.labelLength(), 6);
      },
      close: () => service.close(),
    };
  },
};

const [texts, cycles] = [await open(textSearch), await open(lifeCycles)];
// A Wasm module has these counts for itself, and they end with it.
const left = () => [texts.openDocuments(), texts.counted()[1], cycles.left()[1]];
for (const [name, begin] of Object.entries(kinds)) {
  // Behind a forwarding function an addon refuses to let Rust run a function while a call waits.
  if (route === "Node-API" && (name === "function" || name === "asking")) continue;
  // A module whose own stack ended has to stop, so each descent there needs another.
  for (let start = 0; start < (route === "Wasm" ? (name === "text" ? 100 : 20) : 1); start++) {
    const before = left();
    const { call, right, close } = await begin();
    const later: Later = [];
    try {
      if (route === "Wasm") descend(() => call(later), start);
      else atTheEnd(() => call(later));
    } catch (cause) {
      throw new Error("spent by " + name, { cause });
    }
    // One after the other, because so many together can need longer than any one may.
    // The last of them can wait behind the receipts of 40,000 cancelled calls, a quarter of a second
    // alone and 4 s beside 70 other clients. So this limit only names a freeze.
    const settled = later.map((one) => Promise.allSettled([one]));
    for (const one of settled)
      await ends(() => "every promise of " + name + " settled", one, 60_000);
    try {
      await right();
    } catch (error) {
      if (route !== "Wasm") throw error;
      // It says so ever after, and never gives a wrong answer.
      assert.match(String(error), /stopped/, name);
    }
    // It takes everything along, but only once it sees that no call is inside any more.
    close();
    await until("closing left nothing after " + name, () =>
      left().every((count, at) => count <= before[at]!),
    );
  }
}
// What already arrived is handed over without asking Rust. Only the first step of a turn arranges the
// end of it, and a turn that never ends would hold back every later answer on this thread.
if (route !== "Wasm")
  for (let start = 0; start < 25; start++) {
    const numbers = texts.countUp(900);
    assert(numbers.ok);
    await numbers.value.next();
    await new Promise((resolve) => setTimeout(resolve, 1));
    descend(() => void numbers.value.next(), start);
    await ends(
      () => "an answer after a buffered stream came",
      texts.sumAnswers([1], (one) => one),
    );
  }
texts.close();
cycles.close();
process.exitCode = 0;
