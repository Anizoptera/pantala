// What the README promises a consumer: name the files, call the functions. Nothing here opens a
// service, orders builds, unwraps a result or knows a host, and it runs on each of them.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
// @ts-ignore The import exists only there.
import { connect, library } from "./service-library.ts";
import {
  addonCalls,
  connectLibrary,
  nativeCalls,
  openService,
  prefer,
} from "@anizoptera/pantala/binding";
import type { Attempt, Platform } from "@anizoptera/pantala/binding";

// A host can end quietly while something is still awaited. Only the last line clears this.
process.exitCode = 1;

// Only who chose the machine knows its C library without asking what is tested here.
const [native, module, cLibrary = "gnu"] = process.argv.slice(2);
if (!native || !module) throw Error("Pass the library and the module.");
const wasm = () => readFileSync(module);

async function use({ textSearch, documentTools, wordTools }: ReturnType<typeof connect>) {
  // Taken off before anything is open, as a program does at its start.
  const { countWords } = wordTools;
  assert.equal(countWords("a b c"), 3);
  assert.equal(countWords("a b"), 2);
  const found = textSearch.findLines({ searchFor: "a" }, "ab\ncd");
  assert(found.ok && found.value.lines[0] === "ab");
  assert.equal(await wordTools.longestWord("one three"), "three");
  // An object of one module in the call of another.
  const document = textSearch.openDocument("a\nb\nc");
  assert(document.ok);
  const { parts, ticket } = documentTools.cutDocument(document.value, true);
  assert(parts.length && documentTools.readTicket(ticket) > 0);
  // Also where Deno may open this one library only.
  assert.deepEqual(
    document.value.keepLines((line) => line !== "b"),
    ["a", "c"],
  );
  document.value.close();
  const counted: number[] = [];
  const upTo = textSearch.countUp(3);
  assert(upTo.ok);
  for await (const number of upTo.value) counted.push(number);
  assert.deepEqual(counted.length, 3);
}

const passed: Attempt[][] = [];
const heard = (steps: readonly Attempt[]) => void passed.push([...steps]);

// An order of its own keeps the ready functions.
await use(connect(prefer(addonCalls(native, library), nativeCalls(native, library))));

// The file by itself, and as a program names it beside its own source.
await use(connect({ native }));
await use(connect({ native: pathToFileURL(native) }));
await use(connect({ native: pathToFileURL(native).href }));

// Every later call goes straight to the function of the opened service.
const ready = connect({ native });
const before = ready.wordTools.countWords;
ready.wordTools.countWords("a");
assert.notEqual(ready.wordTools.countWords, before);
assert(Object.isFrozen(ready.wordTools));

// One file for each platform. Only the right one is touched: the others are not there.
const platforms: Platform[] = [
  "darwin-arm64",
  "darwin-x64",
  "linux-arm64-gnu",
  "linux-arm64-musl",
  "linux-x64-gnu",
  "linux-x64-musl",
  "win32-arm64",
  "win32-x64",
];
const elsewhere = (platform: string) => `/nowhere/${platform}/library.so`;
const isHere = (platform: string) => {
  const { arch, platform: system } = process;
  if (!platform.startsWith(`${system}-${arch}`)) return false;
  return system !== "linux" || platform.endsWith(cLibrary);
};
const each = Object.fromEntries(
  platforms.map((platform) => [platform, isHere(platform) ? native : elsewhere(platform)]),
);
await use(connect({ native: each }, heard));
// A launch can forbid one of the two ways into the same file.
assert(passed.splice(0).every((steps) => steps.at(-1)?.route !== "Wasm"));

// Without one for this platform the module answers, and a caller who asked hears why.
const others = Object.fromEntries(Object.entries(each).filter(([platform]) => !isHere(platform)));
const portable = connect({ native: others, wasm }, heard);
assert.equal(portable.wordTools.countWords("a b"), 2);
assert.equal(passed.length, 1);
const [first, second] = passed[0]!;
assert(first?.status === "blocked" && /^no file for \w+-/.test(first.reason), first?.status);
assert(second?.route === "Wasm" && second.status === "ready");
// That build has no module for the C library, and says so where it is needed.
assert.throws(
  () => portable.cTools.divide(7, 2),
  (error: Error & { effect?: string }) =>
    error.effect === "none" && /no module cTools/.test(error.message),
);
await assert.rejects(portable.cTools.accessError("/"), /no module cTools/);
await use(portable);

// Nothing loads before the first call. Then the caller learns what is wrong with each build.
const nowhere = connect({ native: elsewhere("x"), wasm: undefined });
for (const call of [
  () => nowhere.wordTools.countWords("a"),
  () => nowhere.wordTools.countWords("a"),
])
  assert.throws(call, (error: Error & { effect?: string }) => {
    assert.equal(error.effect, "none");
    // Deno asks for the grant first, and that may cover the library alone.
    assert.match(error.message, /file unavailable|permission denied/);
    // The message may go anywhere. The developer finds the file in the causes.
    const { causes } = error as Error & { causes: unknown[] };
    assert(
      causes.some((cause) => String(cause).includes(elsewhere("x"))) ||
        /denied/.test(error.message),
    );
    return !error.message.includes("/nowhere/");
  });
await assert.rejects(nowhere.wordTools.longestWord("a"), { kind: "refused", effect: "none" });

// A file that no system loads is not called outdated, and the words of the system are kept.
assert.throws(
  () => connect({ native: module }).wordTools.countWords("a"),
  (error: Error & { causes: Error[] }) => {
    if (/denied/.test(error.message)) return true;
    assert.match(error.message, /for this system and processor/);
    return error.causes.some((cause) => cause.message.includes(module) && !!cause.cause);
  },
);
// A mistake in how the builds are named keeps the promise about effects too.
assert.throws(() => connect({ native: "library.so" }).wordTools.countWords("a"), {
  name: "TypeError",
  effect: "none",
});

// A library that has the module but other calls in it was built from other source.
const stale = {
  ...library,
  parts: library.parts?.map((part) =>
    part.name === "wordTools" ? { ...part, symbol: "pantala_old" } : part,
  ),
};
assert.throws(
  () => connectLibrary(stale, { native }).textSearch.reverse("a"),
  /(other|current) source/,
);
assert.throws(() => connectLibrary(stale, { wasm }).textSearch.reverse("a"), /missing Wasm export/);
// One that lacks the module still serves the rest.
const partial = {
  ...library,
  parts: library.parts?.map((part) =>
    part.name === library.parts?.[0]?.name
      ? { ...part, symbol: "pantala_none", marker: "pantala_module_none" }
      : part,
  ),
};
const rest = connectLibrary(partial, { native });
await use(rest);
assert.throws(() => rest.cTools.divide(1, 1), /no module cTools/);

// The same file as a service that its owner closes.
const opened = await openService(nativeCalls(native, library));
if (opened.ok) opened.value.close();
process.exitCode = 0;
