// Copied beside the generated service, then compiled and run on each host by check-installed.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  addonCalls,
  joinCalls,
  nativeCalls as ffiCalls,
  offerBuilds,
  openService,
  prefer,
  cachedBinding,
  statelessService,
  wasmCalls,
} from "native-boundary/binding";
// @ts-ignore The import exists only there.
import { wordTools } from "./wordTools.ts";
// @ts-ignore The import exists only there.
import { tokioTools } from "./tokioTools.ts";
// @ts-ignore The import exists only there.
import { cTools } from "./cTools.ts";
// @ts-ignore The import exists only there.
import { fewPlaces } from "./fewPlaces.ts";
// @ts-ignore The import exists only there.
import { eagerSource } from "./eagerSource.ts";
// @ts-ignore The import exists only there.
import { secretTools } from "./secretTools.ts";
// @ts-ignore The import exists only there.
import { shapes } from "./shapes.ts";
// @ts-ignore The import exists only there.
import { textSearch } from "./textSearch.ts";
// @ts-ignore The import exists only there.
import type { TextSearch } from "./textSearch.ts";
// @ts-ignore The import exists only there.
import { documentTools } from "./documentTools.ts";
// @ts-ignore The import exists only there.
import type { DocumentTools } from "./documentTools.ts";
import { checkBridgeShapes } from "./bridge-shapes-client.mts";
import { checkEveryChoice, family } from "./every-choice.mts";
import { checkEveryEnding } from "./every-ending.mts";
import { ends, until } from "./until.mts";
// @ts-ignore The import exists only there.
import { everyForm } from "./everyForm.ts";
// @ts-ignore The import exists only there.
import { lifeCycles } from "./lifeCycles.ts";
// @ts-ignore The import exists only there.
import { strangeNames, type StrangeNames } from "./strangeNames.ts";

// A host can end quietly while something is still awaited. Only the last line clears this.
process.exitCode = 1;

const capacity = textSearch.limit ?? 0;
if (capacity < 2)
  throw Error("The callback fixture needs two concurrent callers and a finite limit.");

const [file, moduleFile, addonFile] = process.argv.slice(2);
assert(file && moduleFile);
// Node.js before 26 has no FFI, and an application there loads the addon.
const ffi = "Bun" in globalThis || "Deno" in globalThis || !!process.getBuiltinModule("node:ffi");
const nativeRoute = ffi ? "FFI" : "Node-API";
const nativeCalls: typeof ffiCalls = (path, table) =>
  ffi || !addonFile
    ? ffiCalls(path, table)
    : addonCalls(path.replace(file, addonFile.slice(0, -5)) + ".node", "callTextSearch", table);
const native = nativeCalls(file, textSearch);
const addon = addonFile && addonCalls(addonFile, "callTextSearch", textSearch);
const moduleBytes = readFileSync(moduleFile);
const wasm = wasmCalls(moduleBytes, textSearch);

const asJson = (value: unknown): unknown => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(asJson);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, asJson(item)]));
};
const same = (numbers: ArrayLike<number>, wanted: ArrayLike<number>) =>
  assert.deepEqual(Array.from(numbers), Array.from(wanted));

function check(service: TextSearch, route: string) {
  // A renamed input reaches Rust and comes back under the name Rust writes.
  const found = service.findLines({ searchFor: "a" }, "ab\ncd\nea");
  assert.deepEqual(found, {
    ok: true,
    value: { lines: ["ab", "ea"], query: { text: "a", limit: null } },
  });
  const empty = service.findLines({ searchFor: "" }, "");
  assert(!empty.ok && empty.error.kind === "emptyQuery");
  const many = service.findLines({ searchFor: "a", limit: 1000 }, "");
  assert(!many.ok && many.error.kind === "tooMany" && many.error.limit === 1000);

  // Text and bytes cross exactly, including what a decoder likes to drop.
  for (const text of ["", "\uFEFFab\0", "ünï😀", "x".repeat(50_000)])
    assert.equal(service.reverse(service.reverse(text)), text);
  assert.throws(() => service.reverse("\uD800"), TypeError);
  for (const size of [0, 3, 50_000]) {
    const bytes = new Uint8Array(size).fill(7).subarray(size ? 1 : 0);
    const masked = service.mask(255, bytes);
    assert.equal(masked.length, bytes.length);
    assert(masked.every((byte: number) => byte === 248) && bytes.every((byte) => byte === 7));
    // The answer belongs to the caller, so a later call must not change it.
    service.reverse("zzzzzz");
    assert(masked.every((byte: number) => byte === 248));
    assert.equal(service.checksum(bytes), 7 * bytes.length);
  }

  // Numbers cross as memory. A plain list works too, and nothing is rounded without a word.
  const odd = [Number.NaN, -0, Infinity, 1.5, 5e-324];
  for (const values of [odd, Float64Array.from(odd), new Float64Array(3000).fill(0.1), []]) {
    const scaled = service.scale(values, 1);
    assert(scaled instanceof Float64Array);
    same(scaled, values);
    service.reverse("zzzzzzzzzzzzzzzz");
    same(scaled, values);
  }
  // An array can start in the middle of its buffer and be another kind of number.
  const middle = new Float64Array([9, 1, 2, 3]).subarray(1);
  const other: ArrayLike<number> = new Uint8Array([1, 10, 100]);
  assert.equal(service.dot(middle, other as Float64Array), 321);
  // Rust adds up nothing to -0, and the sign survives.
  assert.equal(service.dot([], []), -0);
  same(service.shift([-1, 2], 5, new Uint32Array([7, 2 ** 32 - 1])), [4, 7, 12, 4]);
  same(service.shift(new Int16Array(9000), 1, []), new Int32Array(9000).fill(1));
  for (const wrong of [[1.5], [40_000], [Number.NaN], ["1"], Array(2), [1n], "12", null, undefined])
    assert.throws(() => service.shift(wrong as number[], 0, []), TypeError);
  // @ts-expect-error a list of numbers is no byte array
  assert.throws(() => service.checksum([1, 2]), TypeError);
  // Only the underlying typed array decides which bytes Rust may read.
  const disguised = Object.defineProperty(new Uint16Array([257]), Symbol.toStringTag, {
    value: "Uint8Array",
  });
  assert.throws(() => service.checksum(disguised as unknown as Uint8Array), TypeError);
  assert.throws(
    () => service.scale(new DataView(new ArrayBuffer(8)) as unknown as number[], 1),
    TypeError,
  );
  const slice = new Uint8Array([99, 7, 99]).subarray(1, 2);
  Object.defineProperties(slice, { byteOffset: { value: 0 }, byteLength: { value: 3 } });
  assert.equal(service.checksum(slice), 7);
  const converted = Object.defineProperty(new Int16Array([3, 5]), "length", { value: 0 });
  same(service.scale(converted as unknown as number[], 2), [6, 10]);

  // Records cross as columns when they are flat. The caller must see what JSON would have given, and
  // the NaN that JSON has no word for.
  const json = (count: number, change?: "noNote" | "nested" | "notFinite" | "ratio") =>
    JSON.parse(service.listRowsJson(count, change));
  for (const count of [0, 1, 7, 8, 9, 5000])
    for (const change of [undefined, "noNote", "nested", "notFinite", "ratio"] as const) {
      const rows = service.listRows(count, change);
      const wanted = json(count, change);
      if (change === "notFinite" && count)
        wanted.find((row: { score: unknown }) => row.score === null).score = Number.NaN;
      assert.deepStrictEqual(rows, wanted);
      // The order of the fields too.
      assert.equal(JSON.stringify(rows), JSON.stringify(wanted));
    }
  for (const count of [7, 8, 3000]) {
    const groups = service.listGroups(count);
    const wanted = JSON.parse(service.listGroupsJson(count));
    assert.deepStrictEqual(groups, wanted);
    assert.equal(JSON.stringify(groups), JSON.stringify(wanted));
  }
  for (let seed = 0; seed < 400; seed++) {
    // Rust prints null for NaN and infinities here. every-value.mts checks that they arrive.
    const anything = asJson(service.listAnything(seed, seed % 90));
    const wanted = JSON.parse(service.listAnythingJson(seed, seed % 90));
    assert.deepStrictEqual(anything, wanted, "seed " + seed);
    assert.equal(JSON.stringify(anything), JSON.stringify(wanted), "seed " + seed);
    // A short answer makes the next one try columns again.
    service.listAnything(seed, 0);
  }
  // Rust names its functions and arguments freely, also as the generated code does.
  const two = Uint8Array.of(1, 2);
  assert.equal(service.request(two, "é", 3, null, [4], 0.5, true), "[1, 2] é 3 None [4] 0.5 true");
  // Deeper than columns can go. The second answer would be the first to try them.
  for (const _ of [1, 2, 3]) {
    // Rust itself goes one call deeper for each link, and WebAssembly has less room for that.
    const length = route === "Wasm" ? 200 : 4000;
    let links = 0;
    for (let link = service.chain(length); link; link = link.next) links++;
    assert.equal(links, length);
  }
  // The encoding follows earlier answers, so ask in an order that goes through all of them.
  for (const count of [1, 300, 300, 0, 300, 300, 2, 1, 300])
    assert.deepStrictEqual(
      service.readPage(count),
      count ? { total: count, rows: json(count) } : null,
    );
  assert.deepStrictEqual(
    service.storedSpots(200),
    Array.from({ length: 200 }, () => ({ x: 1.5, seen: true })),
  );
  const kept = service.listRows(9);
  service.reverse("z".repeat(9000));
  assert.deepStrictEqual(kept, json(9));
  assert.throws(() => service.listRows(9, "tooLarge"), {
    effect: "uncertain",
    message: /18446744073709551615 is too large/,
  });
  for (const count of [0, 3, 63, 64, 5000]) {
    const words = service.listWords(count);
    const wanted = Array.from({ length: count }, (_, at) => (at % 3 ? "wörd😀" + at : null));
    assert.deepStrictEqual(words, { ok: true, value: wanted });
  }

  // An answer larger than any buffer is collected, never computed again.
  service.resetRuns();
  for (const [run, length] of [1, 16_384, 16_385, 200_000, 5].entries())
    assert.equal(service.countRuns(length), String(run + 1).padStart(length, "0"));

  assert.equal(service.lastWord([]), null);
  assert.equal(service.lastWord([], "f"), "f");
  assert.equal(service.lastWord(["a", "b"] as const), "b");
  assert.equal(service.powerOfTwo(53 - 1), 2 ** 52);

  // A refused call says that nothing ran. A lost answer says that something may have.
  service.resetRuns();
  // @ts-expect-error a string is no length
  assert.throws(() => service.countRuns("1"), { effect: "none", message: /did not run/ });
  // @ts-expect-error the argument is required
  assert.throws(() => service.countRuns(), { effect: "none" });
  // @ts-expect-error there is one argument
  assert.throws(() => service.countRuns(1, 2), TypeError);
  assert.equal(service.countRuns(0), "1");
  assert.throws(() => service.powerOfTwo(60), { effect: "uncertain", message: /too large/ });
  assert.equal(service.reverse("ok"), "ko", route);
}

const settled = (promise: Promise<unknown>) =>
  promise.then(
    () => assert.fail("expected a rejection"),
    (error: unknown) => error as Error & { effect: string },
  );

// Deno grants a file to load without granting native code a function to call.
type Permissions = {
  querySync(what: { name: "ffi" }): { state: string };
  revoke(what: { name: "ffi"; path: string }): Promise<unknown>;
};
const deno: { permissions: Permissions } | undefined = Reflect.get(globalThis, "Deno");
const scoped =
  deno !== undefined && deno.permissions.querySync({ name: "ffi" }).state !== "granted";
// Rust can ask JavaScript during a call only through an address, which FFI alone can make.
const answersAtOnce = ffi && !scoped;
// Only the file-only run lacks access to the second library. A dropped
// launcher argument would silently skip every addon case on that host.
assert(addonFile || scoped, "Pass the service addon after the native and Wasm files.");

async function checkLater(service: TextSearch, route: string) {
  const opened = service.openDocument("a\nb\nc");
  assert(opened.ok);
  const document = opened.value;
  assert.equal(service.lineCount(document), 3);
  assert.equal(service.lineCount(document, document), 6);
  assert.equal(service.lineCount(document, null), 3);
  assert.equal(document.append(new Uint8Array(4)), 7);
  const read: string[] = [];
  for (let line; (line = await document.nextLine()) !== null;) read.push(line);
  assert.deepEqual(read, ["a", "b", "c"]);

  const own = new Error("mine");
  const opaque = Object.create(null) as object;
  // A function can call back into the service without disturbing the call it runs in.
  if ((scoped && route === "FFI") || route === "Node-API") {
    assert.throws(() => document.keepLines(() => true), { effect: "none", message: /refused/ });
  } else {
    const kept = document.keepLines((line, index) => service.reverse(line) === line && index !== 1);
    assert.deepEqual(kept, ["a", "c"]);
    assert.throws(
      () =>
        document.keepLines(() => {
          throw own;
        }),
      (error) => error === own,
    );
    assert.throws(
      () =>
        document.keepLines(() => {
          throw opaque;
        }),
      (error) => error instanceof Error && error.cause === opaque,
    );
    const ran = { name: "TypeError", effect: "uncertain" };
    // @ts-expect-error Rust cannot wait for a promise here
    assert.throws(() => document.keepLines(async () => true), ran);
    // A refusal inside the function proves nothing about the call around it, which ran.
    // @ts-expect-error a number is no text
    const inner = () => service.reverse(1) === "";
    assert.throws(inner, { effect: "none" });
    assert.throws(() => document.keepLines(inner), { effect: "uncertain" });
  }

  // The answer of an async function lies in the middle of an event, whatever its size.
  for (const length of [0, 1, 4093, 20_000]) {
    const total = await service.runningTotal(new Float32Array(length).fill(0.5));
    assert(total instanceof Float32Array && total.length === length);
    if (length) assert.equal(total[length - 1], length / 2);
  }

  assert.deepStrictEqual(await service.listRowsLater(5000), service.listRows(5000));
  assert.equal(
    await service.reply(Uint8Array.of(1, 2), "é", 3, 9, Float64Array.of(1.5), Uint32Array.of(6)),
    "[1, 2] é 3 Some(9) [1.5] [6] false",
  );

  // The younger call must finish first. Distinct answers expose crossed recipients.
  let releaseOlder!: (answer: number) => void;
  const delayed = new Promise<number>((resolve) => (releaseOlder = resolve));
  const older = service.sumAnswers([1], () => delayed);
  const younger = await service.sumAnswers([2, 3], (n) => n * 2);
  releaseOlder(7);
  assert.deepEqual(younger, { ok: true, value: 10 });
  assert.deepEqual(await older, { ok: true, value: 7 });
  const failed = await service.sumAnswers([1], () => Promise.reject(own));
  assert(!failed.ok && failed.error.includes("mine"));
  const rejected = await service.sumAnswers([1], () => Promise.reject(opaque));
  assert(!rejected.ok && rejected.error.includes("callback"));

  // Cancelling says whether the function ran. The answer it was waiting for changes nothing.
  const early = await settled(document.nextLine(AbortSignal.abort("no")));
  assert.deepEqual([early.name, early.effect, early.cause], ["AbortError", "none", "no"]);
  const controller = new AbortController();
  controller.signal.addEventListener("abort", (event) => event.stopImmediatePropagation());
  let printed = 0;
  const late = settled(
    service.sumAnswers(
      [1],
      () => {
        controller.abort("stop");
        throw { toString: () => String(++printed) };
      },
      controller.signal,
    ),
  );
  assert.deepEqual([(await late).name, (await late).effect], ["AbortError", "uncertain"]);
  assert.equal(printed, 0, "A withdrawn callback printed its exception");
  // Resolving a callback after cancellation must not execute a second user operation
  // just to serialize an answer that no recipient can use.
  for (const fails of [false, true]) {
    const stop = new AbortController();
    let started!: () => void;
    const entered = new Promise<void>((resolve) => (started = resolve));
    let finish!: () => void;
    let reads = 0;
    const reply = new Promise<number>((resolve, reject) => {
      finish = () => {
        if (fails) reject({ toString: () => String(++reads) });
        // @ts-expect-error A late answer from JS could have a printer even for a numeric result.
        else resolve({ toJSON: () => ++reads });
      };
    });
    const waiting = service.sumAnswers(
      [1],
      () => {
        started();
        return reply;
      },
      stop.signal,
    );
    await entered;
    stop.abort();
    await assert.rejects(waiting, { name: "AbortError" });
    finish();
    // Let pending promise reactions run and show the same service can answer another question.
    assert.deepEqual(await service.sumAnswers([2], (n) => n), { ok: true, value: 2 });
    assert.equal(reads, 0);
  }
  // Work that lets go gives its place back. One lost notice here would leave the next call waiting.
  const everyone = new AbortController();
  const silence = new Promise<never>(() => {});
  const abandoned = Array.from({ length: capacity }, () =>
    settled(service.sumAnswers([1], () => silence, everyone.signal)),
  );
  const behind = service.runningTotal([1, 2]);
  everyone.abort();
  for (const error of await Promise.all(abandoned)) assert.equal(error.name, "AbortError");
  same(await behind, [1, 3]);
  const live = new AbortController();
  const ordinary = service.runningTotal([1, 2], live.signal);
  live.signal.dispatchEvent(new Event("abort"));
  same(await ordinary, [1, 3]);

  // An abort during conversion has already fired by the time a waiter could subscribe.
  let entered = 0;
  const abortOnRead = () => {
    const stop = new AbortController();
    const values = Object.defineProperty([1], 0, {
      get() {
        stop.abort("during conversion");
        return 1;
      },
    });
    return service.sumAnswers(values, () => ++entered, stop.signal).catch((error) => error);
  };
  const immediate = await abortOnRead();

  // Calls above the limit wait with the arguments they were given.
  let release!: (value: number) => void;
  const gate = new Promise<number>((resolve) => (release = resolve));
  let admitOne!: (value: number) => void;
  const firstPlace = new Promise<number>((resolve) => (admitOne = resolve));
  let full!: () => void;
  const saturated = new Promise<void>((resolve) => (full = resolve));
  let asked = 0;
  const ask = () => {
    if (++asked === capacity) full();
    return asked === 1 ? firstPlace : gate;
  };
  const held = Array.from({ length: capacity }, () => service.sumAnswers([1], ask));
  const cancelledWhileFull = abortOnRead();
  // A throw after reserving a position must not consume the next vacancy.
  const invalid = assert.rejects(service.sumAnswers([1.5], ask), TypeError);
  // Only one place will circulate. Worker scheduling cannot reorder these callbacks.
  const order: number[] = [];
  const record = (n: number) => order.push(n);
  const outer = service.sumAnswers(
    Object.defineProperty([1], 0, {
      get() {
        held.push(service.sumAnswers([2], record));
        return 1;
      },
    }),
    record,
  );
  const mine = new Float32Array([1, 2]);
  const queued = service.runningTotal(mine, live.signal);
  live.signal.dispatchEvent(new Event("abort"));
  mine.fill(9);
  const leaving = new AbortController();
  leaving.signal.addEventListener("abort", (event) => event.stopImmediatePropagation());
  const left = settled(service.runningTotal(mine, leaving.signal));
  leaving.abort();
  assert.equal((await left).effect, "none");
  await saturated;
  // Neither cancellation may depend on one of the running calls finishing.
  const [queuedFailure] = await Promise.all([cancelledWhileFull, invalid]);
  assert.equal(asked, capacity);
  admitOne(1);
  await outer;
  same(await queued, [1, 3]);
  release(1);
  await Promise.all(held);
  assert.deepEqual(order, [1, 2]);
  assert.equal(entered, 0);
  for (const error of [immediate, queuedFailure])
    assert.deepEqual(
      [error.name, error.effect, error.cause],
      ["AbortError", "none", "during conversion"],
    );

  // A bulk conversion must observe changes made by earlier getters,
  // refuse coercion and never reread the caller after submission.
  const bulk = Array<number>(8192).fill(1);
  let visits = 0;
  Object.defineProperty(bulk, 0, {
    get() {
      visits++;
      bulk[1] = 7;
      return 3;
    },
  });
  const sums = service.runningTotal(bulk);
  Reflect.set(bulk, 7999, "2");
  assert.equal((await sums)[8191], 8200);
  assert.equal(visits, 1);
  await assert.rejects(service.runningTotal(bulk), { effect: "none" });

  // Rust has its own copy once a call is made, so the caller can give its buffer away at once.
  const given = new Float32Array([1, 2]);
  const total = service.runningTotal(given);
  structuredClone(given.buffer, { transfer: [given.buffer] });
  same(await total, [1, 3]);
  // What the caller gave away looks empty, and must not pass for an empty list.
  assert.equal(given.length, 0);
  assert.equal((await settled(service.runningTotal(given))).name, "TypeError");
  assert.throws(() => service.scale(given as unknown as number[], 1), TypeError);
  // A view that follows its buffer is measured when it is passed.
  // Newer than the library this client compiles against.
  const growing: ArrayBuffer & { resize(size: number): void } = Reflect.construct(ArrayBuffer, [
    2,
    { maxByteLength: 100_000 },
  ]);
  const following = new Uint8Array(growing);
  const fixed = new Uint8Array(growing, 0, 2);
  assert.equal(service.checksum(following.fill(1)), 2);
  growing.resize(100_000);
  assert.equal(service.checksum(following.fill(1)), 100_000);
  growing.resize(1);
  assert.equal(service.checksum(following), 1);
  // Both report length zero. Only the tracking view is still valid.
  growing.resize(0);
  assert.equal(service.checksum(following), 0);
  assert.throws(() => service.checksum(fixed), { name: "TypeError", effect: "none" });
  growing.resize(2);
  assert.equal(service.checksum(fixed.fill(3)), 6);
  // The longer one does not fit where short requests are copied to.
  for (const length of [3, 100_000])
    assert.equal(
      service.checksum(new Uint8Array(new SharedArrayBuffer(length)).fill(2)),
      2 * length,
    );

  // A stream works only for its reader, and leaving the loop ends it.
  assert.deepEqual(service.countUp(0), { ok: false, error: "nothing to count" });
  const count = (end: number) => {
    const counting = service.countUp(end);
    assert(counting.ok);
    return counting.value;
  };
  const all: number[] = [];
  for await (const number of count(500)) all.push(number);
  same(all, Array.from(Array(500).keys()));
  // Only the first item guarantees one pull. A slow poll can end a batch early.
  for await (const number of count(500)) {
    assert.equal(number, 0);
    break;
  }
  const made = service.counted()[0]!;
  assert(made >= 1 && made <= 64, `${route} made ${made} on one pull`);
  // What Rust made before it failed still arrives.
  const failing = count(2000);
  all.length = 0;
  const stopped = (async () => {
    for await (const number of failing) all.push(number);
  })();
  // A panic ends a WebAssembly module, so only native code goes on from here.
  if (route !== "Wasm") {
    const { effect, message } = await settled(stopped);
    assert.equal(effect, "uncertain");
    assert.match(message, /stopped on purpose/);
    assert.deepEqual(await failing.next(), { done: true, value: undefined });
    same(all, Array.from(Array(1000).keys()));
  } else await failing.return!();
  const powers: number[] = [];
  const tooLarge = settled(
    (async () => {
      for await (const power of service.powersOfTwo()) powers.push(power);
    })(),
  );
  assert.match((await tooLarge).message, /9007199254740992 is too large/);
  same(
    powers,
    Array.from({ length: 53 }, (_, exponent) => 2 ** exponent),
  );
  // Two reads at once get two values in order, and a read can be given up.
  const pair = count(2);
  assert.deepEqual(await Promise.all([pair.next(), pair.next(), pair.next()]), [
    { done: false, value: 0 },
    { done: false, value: 1 },
    { done: true, value: undefined },
  ]);
  const observer = service.observeRead();
  const silent = service.staySilent(observer);
  const waiting = silent.next();
  await observer.polled();
  // No later native event will pace these reads. The host still needs
  // a turn while the promises behind the cancelled poll are settling.
  let settledReads = 0;
  const reads = 32_768;
  const backlog = Promise.all(
    Array.from({ length: reads }, (_, index) =>
      silent.next().then(({ done }) => {
        assert(done);
        assert.equal(settledReads++, index);
      }),
    ),
  );
  const progress = new Promise<number>((resolve) => setImmediate(() => resolve(settledReads)));
  await silent.return!();
  assert.deepEqual(await waiting, { done: true, value: undefined });
  assert((await progress) < reads, route + " drained cancelled reads in one turn");
  await backlog;
  // On Wasm any later call would drive the release itself. Without one it may take a turn of the host.
  if (route !== "Wasm") await observer.released();
  else await new Promise((resolve) => setImmediate(resolve));
  assert.equal(service.counted()[1], 0);
  observer.close();
  const rows: unknown[] = [];
  for await (const row of await service.streamRows(300)) rows.push(row);
  assert.deepStrictEqual(rows, service.listRows(300));
  const sizes: number[] = [];
  for await (const chunk of service.readChunks(4)) {
    assert(chunk instanceof Uint8Array && chunk.every((byte: number) => byte === sizes.length));
    sizes.push(chunk.length);
  }
  assert.deepEqual(sizes, [20_000, 20_000, 0, 20_000]);

  // A function that has to clean up is told to stop. Its own answer arrives, and nothing leaks.
  const stop = new AbortController();
  const kept = await service.readUntilStopped("x\ny", () => stop.abort(), stop.signal);
  assert(kept.ok && service.lineCount(kept.value) === 2);
  kept.value.close();
  const never = settled(service.readUntilStopped("x", () => {}, AbortSignal.abort()));
  assert.equal((await never).effect, "none");

  document.close();
  document.close();
  assert.throws(() => document.append(new Uint8Array()), { effect: "none" });
  assert.throws(() => service.lineCount(document), { effect: "none" });
  assert.equal((await settled(document.nextLine())).effect, "none");
  assert.equal(service.openDocuments(), 0);
}

for (const [binding, route] of [
  ...(addon ? ([[addon, "Node-API"]] as const) : []),
  [native, nativeRoute],
  [prefer(wasm, native), "Wasm"],
] as const) {
  const opened = await openService(binding);
  if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
  assert.equal(opened.route, route);
  check(opened.value, route);
  await checkLater(opened.value, route);
  const draining = await openService(binding);
  assert(draining.ok);
  const owned = draining.value.openDocument("a");
  assert(owned.ok);
  const { append, nextLine } = owned.value;
  assert.equal(append(new Uint8Array(1)), 2);
  const admitted = draining.value.runningTotal([1, 2]);
  // Byte chunks never share a batch. Each queued read needs a separate poll after close.
  const chunks = draining.value.readChunks(4);
  const beforeClose = Promise.all([chunks.next(), chunks.next(), chunks.next()]);
  draining.value.close();
  const late = settled(chunks.next());
  assert.deepEqual(
    (await beforeClose).map(({ done, value }) => [done, value?.length, value?.[0]]),
    [
      [false, 20_000, 0],
      [false, 20_000, 1],
      [false, 0, undefined],
    ],
  );
  assert.equal((await late).effect, "none");
  assert.throws(() => append(new Uint8Array(1)), { effect: "none" });
  assert.equal((await settled(nextLine())).effect, "none");
  same(await admitted, [1, 3]);
  // A panic stays inside Rust natively. WebAssembly cannot recover, so its instance is finished.
  assert.throws(() => opened.value.powerOfTwo(64), { effect: "uncertain" });
  if (route !== "Wasm") assert.equal(opened.value.reverse("ab"), "ba");
  else assert.throws(() => opened.value.reverse("ab"), { effect: "none", message: /new service/ });
  opened.value.close();
}

// Catching a nested trap in JS cannot repair the enclosing Wasm call.
// The producer would ask about both lines if the first failure were lost.
for (const recover of [false, true]) {
  const opened = await openService(wasm);
  assert(opened.ok);
  const service = opened.value;
  const document = service.openDocument("a\nb");
  assert(document.ok);
  let trap: unknown;
  let calls = 0;
  assert.throws(
    () =>
      document.value.keepLines(() => {
        calls++;
        try {
          service.powerOfTwo(64);
        } catch (error) {
          trap = error;
          if (!recover) throw error;
        }
        return true;
      }),
    (error) => error === trap && (error as { effect?: string }).effect === "uncertain",
  );
  assert.equal(calls, 1);
  assert.throws(() => service.reverse("a"), { effect: "none" });
  service.close();
}

// A function that calls itself through Wasm runs out of stack, sometimes inside our own import. The
// service then works on or says that it stopped. Hiding that failure made every later function answer
// as if it had said no. The stack ends at a chance place, so try several depths.
for (let depth = 0; depth < 16; depth++) {
  const opened = await openService(wasm);
  assert(opened.ok);
  const document = opened.value.openDocument("a");
  assert(document.ok);
  const deeper = (n: number): boolean =>
    n ? deeper(n - 1) : document.value.keepLines(() => deeper(depth)).length > 0;
  assert.throws(() => deeper(0));
  let kept: string[] | undefined;
  try {
    kept = document.value.keepLines(() => true);
  } catch (error) {
    assert.match((error as Error).message, /stopped/);
  }
  if (kept) assert.deepEqual(kept, ["a"]);
  opened.value.close();
}

// Charge a slow caller to the same turn as a second port it wakes. The
// deliberate stall models user work. Only event order decides the test.
{
  const [first, second] = await Promise.all([openService(wasm), openService(wasm)]);
  assert(first.ok && second.ok);
  const order: string[] = [];
  const outer = first.value.sumAnswers([1], async (n) => {
    setImmediate(() => order.push("host"));
    const inner = second.value.sumAnswers([2], (m) => {
      order.push("second");
      return m;
    });
    second.value.close();
    const start = performance.now();
    while (performance.now() - start < 4) {
      // Spend the frame after scheduling the second port.
    }
    assert.deepEqual(await inner, { ok: true, value: 2 });
    return n;
  });
  first.value.close();
  assert.deepEqual(await outer, { ok: true, value: 1 });
  assert.deepEqual(order, ["host", "second"]);
}

// Two instances share the compiled code and no objects. One that stopped leaves the other working.
{
  const shared = wasmCalls(moduleBytes, { ...textSearch, limit: 1 });
  const [first, second] = await Promise.all([openService(shared), openService(shared)]);
  assert(first.ok && second.ok);
  const kept = second.value.openDocument("a\nb");
  assert(kept.ok);
  // No reply can wake the first instance. The trap alone must settle
  // both the submitted call and the one still waiting in JavaScript.
  let started!: () => void;
  const entered = new Promise<void>((resolve) => (started = resolve));
  const blocked = settled(
    first.value.sumAnswers([1], () => {
      started();
      return new Promise<number>(() => {});
    }),
  );
  const queued = settled(first.value.runningTotal([1]));
  await entered;
  const answer = second.value.sumAnswers([1, 2], async (n) => n);
  assert.throws(() => first.value.powerOfTwo(64), { effect: "uncertain" });
  assert.throws(() => first.value.reverse("ab"), { effect: "none" });
  const [entry, waiter] = await ends(
    () => "a Wasm trap ended the calls it stranded",
    Promise.all([blocked, queued]),
  );
  assert.equal(entry.effect, "uncertain");
  assert.equal(waiter.effect, "none");
  assert.deepEqual(await answer, { ok: true, value: 3 });
  assert.equal(second.value.lineCount(kept.value), 2);
  first.value.close();
  second.value.close();
}

// Refuse impossible queues before loading. A joined service can hide the broken
// module until a caller first submits to that group.
for (const options of [{ limit: 0 }, { limit: 1.5 }, { inputLimit: NaN }, { inputLimit: -1 }]) {
  const invalid = { ...textSearch, ...options };
  assert.throws(() => offerBuilds(invalid, { native: file }), RangeError);
  assert.throws(() => offerBuilds(joinCalls({ wordTools, invalid }), { native: file }), RangeError);
}

// Calls that have not ended hold their arguments. Past the bound the next one is refused before it
// runs, whether it would wait for a place or not, and room comes back once they end.
for (const binding of [
  nativeCalls(file, { ...textSearch, inputLimit: 100_000 }),
  ...(addonFile
    ? [addonCalls(addonFile, "callTextSearch", { ...textSearch, inputLimit: 100_000 })]
    : []),
  wasmCalls(moduleBytes, { ...textSearch, inputLimit: 100_000 }),
]) {
  const opened = await openService(binding);
  assert(opened.ok);
  const service = opened.value;
  const large = new Float32Array(50_000);
  // Alone it may be larger than the bound.
  assert.equal((await service.runningTotal(large)).length, large.length);
  let answer!: (value: number) => void;
  const asked = new Promise<number>((resolve) => (answer = resolve));
  const running = service.sumAnswers([1], () => asked);
  if (opened.route === "Wasm") {
    // Neither task can be polled until this stack returns. The first
    // still owns its input even though the function will never run.
    const stop = new AbortController();
    const input = new Float32Array(16_384);
    const queued = service.runningTotal(input, stop.signal);
    stop.abort();
    const competing = service.runningTotal(input);
    await Promise.all([
      assert.rejects(queued, { name: "AbortError", effect: "none" }),
      assert.rejects(competing, { effect: "none", message: /inputLimit/ }),
    ]);
  }
  // The target byte count is known from the list length, even when the elements
  // are getters. Admission after copying would run them for a request that cannot fit.
  let reads = 0;
  const tooMany = Object.defineProperty(Array(large.length).fill(1), 0, {
    get: () => ++reads,
  });
  await assert.rejects(service.runningTotal(tooMany), { effect: "none", message: /inputLimit/ });
  assert.equal(reads, 0);
  await assert.rejects(service.runningTotal(large), { effect: "none", message: /inputLimit/ });
  answer(1);
  await running;
  const outcomes = await Promise.all(
    Array.from({ length: 40 }, () =>
      service.runningTotal(new Float32Array(1000)).then(
        () => "ran",
        (error) => error.effect,
      ),
    ),
  );
  assert.deepEqual(outcomes, [...Array(19).fill("ran"), ...Array(21).fill("none")]);
  assert.equal((await service.runningTotal(large)).length, large.length);
  service.close();
}

const turn = () => new Promise((resolve) => setTimeout(resolve, 1));

// Many answers can arrive at once. The first turn of the host must come before the last of them.
const unlimited = { ...textSearch, limit: undefined };
for (const binding of [nativeCalls(file, unlimited), wasmCalls(moduleBytes, unlimited)]) {
  const opened = await openService(binding);
  assert(opened.ok);
  const { listRowsLater, close } = opened.value;
  if (opened.route === "Wasm") {
    // Both calls share one executor. Yielding only in the JS decoder
    // leaves the small reply behind the entire first event.
    const stop = new AbortController();
    const large = listRowsLater(10_000, stop.signal);
    const small = listRowsLater(1);
    const first = await Promise.race([large, small]);
    assert.equal(first.length, 1, "Wasm packed the entire large reply before polling its sibling");
    stop.abort();
    await assert.rejects(large, { name: "AbortError", effect: "uncertain" });
    assert.equal((await listRowsLater(1)).length, 1);
  }
  let left = 400;
  const answers = Array.from({ length: left }, async () => {
    const rows = await listRowsLater(200);
    left--;
    return rows.length;
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert(left > 0, opened.route + " delivered every answer in one turn");
  assert((await Promise.all(answers)).every((count) => count === 200));
  close();
}

// Modules of one library open together. Objects and bytes cross at any depth, and between modules.
const both = joinCalls({ search: textSearch, documents: documentTools });
async function checkJoined(service: { search: TextSearch; documents: DocumentTools }) {
  const { search, documents } = service;
  assert.equal(search.reverse("ab"), "ba");
  const opened = search.openDocument("a\nb\nc");
  assert(opened.ok);
  const cut = documents.cutDocument(opened.value, true);
  assert.equal(cut.count, 3);
  assert.deepEqual(cut.note, [Infinity, 0, 1]);
  assert.deepEqual(await Promise.all(cut.parts.map((part) => part.nextLine())), ["a", "b", "c"]);
  assert.equal(documents.readTicket(cut.ticket), 3);
  const joined = await documents.joinDocuments(cut.parts, opened.value, cut.ticket);
  assert(joined.ok && search.lineCount(joined.value) === 6);
  const refused = await documents.joinDocuments([cut.parts[1]!], null, cut.ticket);
  assert(!refused.ok);
  assert.deepEqual(refused.error, [new Uint8Array([98])]);
  // A ticket is no document, whatever a caller without types passes.
  const wrong = cut.ticket as unknown as typeof opened.value;
  assert.throws(() => search.lineCount(wrong), { effect: "none", message: /another class/ });
  joined.value.close();
  await assert.rejects(documents.joinDocuments([], joined.value, cut.ticket), { effect: "none" });
  // An answer that was lost keeps no object behind.
  assert.throws(() => documents.cutDocument(opened.value, false), { effect: "uncertain" });
  for (const part of cut.parts) part.close();
  cut.ticket.close();
  assert.equal(search.openDocuments(), 1);

  for (const size of [0, 5, 60_000]) {
    const data = new Uint8Array(size + 2).fill(7).subarray(1, size + 1);
    const files = [
      { name: "ünï", data, more: [data, new Uint8Array()], left: opened.value },
      { name: "", data: Buffer.from("a"), more: null },
    ];
    const changed = documents.changeFiles(files, new Uint8Array([1]));
    search.reverse("zzzzzzzzzzzz");
    assert.deepEqual(changed[0]!.data, new Uint8Array(size).fill(8));
    assert.deepEqual(changed[0]!.more, [new Uint8Array(size).fill(8), new Uint8Array()]);
    assert.equal(search.lineCount(changed[0]!.left!), 3);
    assert.deepEqual([changed[1]!.data, changed[1]!.left], [new Uint8Array([98]), null]);
    assert(data.every((byte) => byte === 7));
    changed[0]!.left!.close();
    assert.deepEqual(documents.firstBytes([data, data]), new Uint8Array(size).fill(7));
  }
  assert.equal(documents.firstBytes([]), null);
  const names = ["text", new Uint8Array([255, 0])] as const;
  assert.deepEqual(documents.sameNames(names), names);
  // @ts-expect-error a list of numbers is no byte array
  assert.throws(() => documents.firstBytes([[1, 2, 3]]), { effect: "none" });
  assert.match(documents.printBytes(), /only be part of an answer/);
  assert.throws(() => documents.copiedBytes(), { effect: "uncertain", message: /only be part/ });

  // Keep the iterator reachable. Neither finalizers nor service shutdown may
  // stand in for releasing the unclaimed part of a native batch.
  const before = search.openDocuments();
  const prefix = documents.streamFiles(70);
  const first = await prefix.next();
  assert(!first.done && first.value.left);
  // As with a generator, an item that is already here goes to whoever asked before leaving. A read
  // that still waits for Rust is cancelled instead.
  const asked = prefix.next();
  await prefix.return!();
  const second = await asked;
  if (!second.done) {
    assert.equal(second.value.name, "1");
    second.value.left!.close();
  }
  assert.deepEqual(await prefix.next(), { done: true, value: undefined });
  await prefix.return!();
  // Rust may still be filling the batch that leaving cancelled. It frees those items when it ends.
  await until(
    "the unread documents of a stream went with it",
    () => search.openDocuments() === before + 1,
  );
  assert.equal(search.lineCount(first.value.left), 1);
  first.value.left.close();
  assert.equal(search.openDocuments(), before);

  let at = 0;
  for await (const { name, data, left } of documents.streamFiles(70)) {
    assert.deepEqual([name, data], [String(at), new Uint8Array(at).fill(at)]);
    at++;
    left!.close();
  }
  assert.equal(at, 70);
  const traded = await documents.trade(
    { name: "x", data: new Uint8Array([1]) },
    ({ name, data }, gift) => {
      assert.deepEqual(data, new Uint8Array([1]));
      return { name: name + "y", data: new Uint8Array([2, 3]), left: gift };
    },
  );
  assert(traded.ok && traded.value.name === "xy" && search.lineCount(traded.value.left!) === 1);
  assert.deepEqual(traded.value.data, new Uint8Array([2, 3]));
  opened.value.close();
}
for (const binding of [
  ...(addonFile ? [addonCalls(addonFile, "callTextSearch", both)] : []),
  nativeCalls(file, both),
  wasmCalls(moduleBytes, both),
]) {
  const opened = await openService(binding);
  if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
  await checkJoined(opened.value);
  // Each module keeps its own limit.
  const { search, documents } = opened.value;
  const held: Promise<unknown>[] = [];
  // Only the other module's answer can release the held calls.
  let finish!: () => void;
  const answer = new Promise<number>((resolve) => {
    finish = () => resolve(1);
  });
  for (let call = 0; call <= capacity; call++) held.push(search.sumAnswers([1], () => answer));
  try {
    const trade = documents.trade({ name: "", data: new Uint8Array() }, (f) => f);
    const traded = await ends(() => "a full module let another one work", trade);
    assert.equal(traded.ok, true);
  } finally {
    finish();
  }
  await Promise.all(held);
  opened.value.close();
}
assert.throws(() => joinCalls({ a: textSearch, b: textSearch }), /both export Document/);
assert.throws(() => joinCalls({ close: textSearch }), /close/);

// Exports the program already holds are used as they are.
if (addonFile) {
  const held = createRequire(addonFile)(addonFile);
  const opened = await openService(addonCalls(addonFile, "callTextSearch", textSearch, () => held));
  assert(opened.ok);
  assert.equal(opened.value.reverse("ab"), "ba");
  opened.value.close();
}

// No host passes floats after `...` or reads `errno` safely, and Node passes no struct by value. One
// Rust function per C function does all of it.
{
  const opened = await openService(nativeCalls(file, cTools));
  assert(opened.ok);
  const { printNumbers, divide, accessError } = opened.value;
  assert.equal(printNumbers(-7, 0.5), "-7: 0.5 1.5 2.5 3.5 4.5 5.5 6.5 7.5 8.5 9.5");
  assert.deepEqual(divide(-7, 2), [-3, -1]);
  assert.equal(divide(1, 0), null);
  // Different failures run at once on several threads. A shared or late read would mix them.
  const paths = ["/", "/missing-native-boundary", file + "/inside"];
  const answers = await Promise.all(
    Array.from({ length: 3000 }, (_, at) => accessError(paths[at % 3]!)),
  );
  // Success, no such file, and a file where a folder is needed, which Windows calls a missing path.
  const codes = [0, 2, process.platform === "win32" ? 3 : 20];
  for (const [at, answer] of answers.entries())
    assert.deepEqual(answer, { ok: true, value: codes[at % 3] });
  opened.value.close();
}

// An executor of the crate's own runs the function, and cancelling still reaches it.
{
  const opened = await openService(nativeCalls(file, tokioTools));
  assert(opened.ok);
  const answers = Promise.all([1, 2, 3].map((n) => opened.value.double(n)));
  assert.deepEqual(await answers, [2, 4, 6]);
  const stop = new AbortController();
  const waiting = settled(opened.value.waitForever(stop.signal));
  const stopping = opened.value.finishFirst("work", stop.signal);
  // This executor starts calls in order, so both run by the time a later one has answered.
  await opened.value.double(1);
  stop.abort();
  assert.equal((await waiting).effect, "uncertain");
  assert.equal(await stopping, "work finished");
  opened.value.close();
}

// One blocked call fills the input budget but leaves a worker place free. A second call would
// finish immediately if cancelling the first gave its bytes back before Rust let go.
for (const limit of [fewPlaces.limit, undefined]) {
  const opened = await openService(nativeCalls(file, { ...fewPlaces, limit, inputLimit: 1 }));
  assert(opened.ok);
  const { block, letGo, inside, insideLater } = opened.value;
  const stop = new AbortController();
  const blocked = settled(block(stop.signal));
  await until("the call runs", () => inside() > 0);
  try {
    stop.abort();
    assert.equal((await blocked).effect, "uncertain");
    await assert.rejects(insideLater(), { effect: "none", message: /inputLimit/ });
  } finally {
    letGo(true);
    await until("the cancelled work ended", () => inside() === 0);
    // Rust releases the work after leaving the function. Wait for its receipt, not a delay.
    for (;;) {
      try {
        assert.equal(await insideLater(), 0);
        break;
      } catch (error) {
        assert.match(String(error), /inputLimit/);
        await turn();
      }
    }
    letGo(false);
    opened.value.close();
  }
}

// Cancelling rejects at once, but work that cannot stop keeps its place until it ends. Otherwise a
// limit of two would let a third run beside them.
{
  const opened = await openService(nativeCalls(file, fewPlaces));
  assert(opened.ok);
  const { block, letGo, inside, insideLater } = opened.value;
  const stop = new AbortController();
  const blocked = [settled(block(stop.signal)), settled(block(stop.signal))];
  await until("both calls run", () => inside() === 2);
  const third = insideLater();
  stop.abort();
  for (const error of await Promise.all(blocked)) assert.equal(error.effect, "uncertain");
  // Both workers are still blocked. A younger withdrawal must confirm
  // no effect while the older waiter keeps its place in line.
  const younger = new AbortController();
  const waiting = settled(insideLater(younger.signal));
  younger.abort();
  try {
    assert.equal((await waiting).effect, "none");
  } finally {
    letGo(true);
  }
  assert((await third) < 2, "A call ran beside two that had not ended.");
  // Nobody waits for this place, so work that never ends must not keep the process alive.
  await until("every work ended", () => inside() === 0);
  letGo(false);
  const abandoned = settled(block(stop.signal));
  assert.equal((await abandoned).effect, "none");
  const leave = new AbortController();
  const stuck = settled(block(leave.signal));
  await until("the last call runs", () => inside() > 0);
  leave.abort();
  assert.equal((await stuck).effect, "uncertain");
}

// A producer with a thread of its own waits for its reader. Whichever way the reader leaves, that
// thread ends, what was read before still arrives, and no other stream notices.
for (const binding of [
  nativeCalls(file, eagerSource),
  ...(addonFile ? [addonCalls(addonFile, "callTextSearch", eagerSource)] : []),
]) {
  const [first, second] = await Promise.all([openService(binding), openService(binding)]);
  assert(first.ok && second.ok);
  const { makeNumbers, made } = first.value;
  const running = (count: number) =>
    until(count + " producers are left", () => made()[1] === count);
  const before = made()[0]!;
  const room = 8;
  const stalled = makeNumbers(1e6, room);
  const sibling = makeNumbers(200, room);
  assert.deepEqual(await stalled.next(), { done: false, value: 0 });
  // Let both producers fill their initial room and replace the item read.
  await until("both producers filled their room", () => made()[0]! - before > 2 * room);
  await stalled.return!();
  await running(1);
  // The first read takes 64 at most. Behind it only the producer's own room can fill, in both streams.
  assert(made()[0]! - before <= 64 + 2 * room, "The producer ran ahead of its reader.");
  // The whole service closes while one reader stalls, one waits and one has just asked.
  const left = second.value.makeNumbers(1e6, room);
  assert.equal((await left.next()).value, 0);
  const asked = second.value.makeNumbers(1e6, room).next();
  second.value.close();
  assert.deepEqual(await asked, { done: false, value: 0 });
  const rest: number[] = [];
  const ended = await settled(
    (async () => {
      for await (const number of left) rest.push(number);
    })(),
  );
  assert.equal(ended.effect, "none");
  same(
    rest,
    Array.from(rest, (_, at) => at + 1),
  );
  await running(1);

  // The last number arrives although its producer ended long before.
  const all: number[] = [];
  for await (const number of sibling) all.push(number);
  same(all, Array.from(Array(200).keys()));
  assert.equal(made()[1], 0);
  first.value.close();
}

// Closing refuses new calls at once, lets an accepted one answer and then drops what is left.
{
  const [first, second] = await Promise.all([openService(native), openService(native)]);
  assert(first.ok && second.ok);
  const left = first.value.openDocument("left");
  assert(left.ok && second.value.openDocuments() === 1);
  // Both services number their objects alike, so this one could pass for another.
  const other = second.value.openDocument("a\nb\nc");
  assert(other.ok);
  assert.throws(() => second.value.lineCount(left.value), {
    effect: "none",
    message: /another opened service/,
  });
  other.value.close();
  const accepted = Array.from({ length: capacity }, () =>
    first.value.sumAnswers([1, 2], async (n) => n),
  );
  // It still waits for its turn, but it was accepted too.
  const queued = first.value.runningTotal([1, 2]);
  first.value.close();
  assert.throws(() => first.value.reverse("a"));
  for (const answer of accepted) assert.deepEqual(await answer, { ok: true, value: 3 });
  same(await queued, [1, 3]);
  // The final accepted turn releases the first port. Its sibling observes the same native count.
  assert.equal(second.value.openDocuments(), 0);
  // A panic on another thread reaches its caller alone.
  assert.equal((await settled(second.value.stopAfterStart())).effect, "uncertain");
  assert.equal(second.value.reverse("ab"), "ba");
  // Left open on purpose. An idle service must not keep the process alive.
}

// A library built from other source fails to open instead of misreading a call.
const staleNative = nativeCalls(file, { ...textSearch, symbol: "nb_text_search_old" });
const staleAddon =
  addonFile && addonCalls(addonFile, "callTextSearch", { ...textSearch, symbol: "nb_old" });
for (const binding of [
  ...(staleAddon ? [staleAddon] : []),
  staleNative,
  wasmCalls(moduleBytes, { ...textSearch, symbol: "nb_text_search_old" }),
]) {
  const stale = await openService(binding);
  assert(!stale.ok);
  if (binding === staleNative || binding === staleAddon)
    assert.match(String(stale.error.causes[0]), /\brebuild\b/i);
}
// The same signatures with another field inside a type. Every host refuses that too.
{
  const renamed = { ...textSearch, types: textSearch.types / 2 };
  // What a runtime meets when only the Rust side was upgraded and the tables regenerated.
  const newer = { ...textSearch, types: textSearch.types - 1 };
  for (const [table, reason] of [
    [renamed, /different source/],
    [newer, /speaks protocol \d+ and this JavaScript package protocol \d+/],
  ] as const)
    for (const binding of [
      nativeCalls(file, table),
      wasmCalls(moduleBytes, table),
      ...(addonFile ? [addonCalls(addonFile, "callTextSearch", table)] : []),
    ]) {
      const stale = await openService(binding);
      assert(!stale.ok && reason.test(stale.error.message));
    }
  const joined = await openService(nativeCalls(file, joinCalls({ documentTools, renamed })));
  assert(!joined.ok && /renamed/.test(String(joined.error.causes[0])));
}

await checkBridgeShapes(ffi ? file : undefined, moduleBytes, addonFile, Boolean(scoped));
// Every form serde can give a type goes out and comes back, and Rust compares.
const nativeForms = nativeCalls(file, everyForm);
for (const binding of [
  nativeForms,
  ...(addonFile ? [addonCalls(addonFile, "callTextSearch", everyForm)] : []),
  wasmCalls(moduleBytes, everyForm),
]) {
  const opened = await openService(binding);
  assert(opened.ok);
  const all = opened.value.allForms();
  // Built that way, serde_json cannot read a fraction inside a tagged or flattened form itself.
  if (binding === nativeForms && file?.includes("service-exact")) {
    assert.throws(() => opened.value.isAllForms(all), { effect: "none" });
    opened.value.close();
    continue;
  }
  assert(opened.value.isAllForms(all));
  assert(!opened.value.isAllForms({ ...all, letter: "x" }));
  assert(await opened.value.areAllForms([all, all]));
  opened.value.close();
}
// Names that are keywords, or that hide what generated code uses.
const strangeFfi = nativeCalls(file, strangeNames);
const strangeAddon = addonFile && addonCalls(addonFile, "callTextSearch", strangeNames);
for (const binding of [
  strangeFfi,
  ...(strangeAddon ? [strangeAddon] : []),
  wasmCalls(moduleBytes, strangeNames),
]) {
  const opened = await openService(binding);
  assert(opened.ok);
  type List = Parameters<StrangeNames["delete"]>[1];
  const all: List[] = [];
  for await (const list of opened.value.each()) all.push(list);
  const promise = { async: null, bool: true, function: ["when"] };
  assert.deepEqual(all.at(-1), { else: promise });
  assert.deepEqual(await opened.value.throw(promise), promise);
  const given = { return: (list: List) => list, wait: () => 0 };
  for (const value of all) {
    // An addon has no address that Rust could call before the answer, and Deno makes none under a file scope.
    if (binding === strangeAddon || (binding === strangeFfi && !answersAtOnce))
      assert.throws(() => opened.value.delete(given, value), { effect: "none" });
    else assert.deepEqual(opened.value.delete(given, value), { ok: true, value });
  }
  assert.equal(opened.value.present(), 1);
  const thing = opened.value.final(0.5);
  assert.equal(await thing.while([thing.hashCode()]), 1);
  opened.value.close();
}
await checkEveryEnding(nativeCalls(file, lifeCycles));
if (addonFile) await checkEveryEnding(addonCalls(addonFile, "callTextSearch", lifeCycles));
await checkEveryEnding(wasmCalls(moduleBytes, lifeCycles), 10);

// One stale module refuses the whole library.
{
  const old = { ...documentTools, symbol: "nb_old" };
  const stale = await openService(nativeCalls(file, joinCalls({ textSearch, old })));
  assert(!stale.ok && /\brebuild\b/i.test(stale.error.message));
}

// The same interface must survive fallback. A native unwind leaves the
// service alive, while a Wasm trap ends the instance and loses the reply.
for (const build of [
  nativeCalls(file, secretTools),
  wasmCalls(moduleBytes, secretTools),
  ...(addonFile ? [addonCalls(addonFile, "callTextSearch", secretTools)] : []),
]) {
  assert(!/secret/i.test(secretTools.symbol));
  const opened = await openService(build);
  assert(opened.ok);
  const { value } = opened;
  assert.deepEqual(
    [value.half(4), value.half(3), await value.halfLater(4)],
    [{ ok: true, value: 2 }, { ok: false, error: "three" }, 2],
  );
  // Only Rust can refuse this one, and its reason names a type.
  assert.throws(() => value.half(1.5), { effect: "none", message: /: the arguments do not fit$/ });
  const lost = { effect: "uncertain", message: /: the function failed$/ };
  if (opened.route === "Wasm") {
    await assert.rejects(value.halfLater(1), { effect: "uncertain", message: /was interrupted/ });
    assert.throws(() => value.half(4), { effect: "none" });
  } else {
    assert.throws(() => value.half(1), lost);
    await assert.rejects(value.halfLater(1), lost);
  }
  value.close();
}

async function routeOf(binding: Parameters<typeof openService>[0]) {
  const opened = await openService(binding);
  if (!opened.ok) throw opened.error;
  opened.value.close();
  return opened.route;
}

// The library knows the best order, so the caller names only the files.
{
  const node = !("Bun" in globalThis) && !("Deno" in globalThis);
  const addonBuild = addonFile ? { file: addonFile, serve: "callTextSearch" } : undefined;
  let reads = 0;
  const readModule = () => (reads++, moduleBytes);
  // A file grant alone cannot create a native callback on Deno.
  const all = { native: file, addon: addonBuild, wasm: readModule };
  assert.equal(await routeOf(offerBuilds(wordTools, all)), node && addonBuild ? "Node-API" : "FFI");
  assert.equal(reads, 0, "a module nobody needs is never read");
  assert.equal(await routeOf(offerBuilds(shapes, all)), answersAtOnce ? "FFI" : "Wasm");
  const joined = joinCalls({ shapes, wordTools });
  const opened = await openService(offerBuilds(joined, all));
  if (!opened.ok) throw opened.error;
  assert.deepEqual(
    opened.value.shapes.askJson(() => 42),
    { ok: true, value: 42 },
  );
  assert.equal(opened.value.wordTools.countWords("a b"), 2);
  opened.value.close();
  assert.equal(reads, answersAtOnce ? 0 : 2);
  reads = 0;
  const portable = offerBuilds(wordTools, {
    native: file + ".missing",
    addon: undefined,
    wasm: readModule,
  });
  assert.equal(await routeOf(portable), "Wasm");
  assert.equal(await routeOf(portable), "Wasm");
  assert.equal(reads, 1);
  // Rust built for `wasm32-wasip1` reaches the clock, random bytes and the console by itself.
  const system = moduleBytes.includes("wasi_snapshot_preview1");
  const { log, error } = console;
  const said: unknown[] = [];
  console.log = console.error = (...line: unknown[]) => void said.push(...line);
  try {
    const [first, second] = [portable, portable].map((binding) =>
      statelessService(wordTools, binding).machine(),
    );
    assert.equal(Boolean(first && second), system);
    if (first && second) {
      assert(Math.abs(Date.now() - first[0]) < 60_000);
      assert.notEqual(first[1], second[1]);
      assert(first[2]);
      // Nobody gave it a folder, so there is nothing to find.
      assert.equal(first[3], "entity not found");
      assert.deepEqual(said.slice(0, 3), ["half ü line", "and another", "said"]);
    }
  } finally {
    Object.assign(console, { log, error });
  }
  // One composed binding keeps every route for each call.
  const words = statelessService(wordTools, portable);
  assert.throws(() => words.countWords("stop"));
  assert.equal(words.countWords("a b"), 2);
  const either = statelessService(
    wordTools,
    offerBuilds(wordTools, { native: file, addon: addonBuild, wasm: readModule }),
  );
  assert.equal(either.build(), family);
  assert.throws(() => offerBuilds(wordTools, {}), TypeError);
  // Unreadable bytes fail this open and name the file. Deno can refuse before it looks.
  const unread = await openService(
    offerBuilds(wordTools, { wasm: () => readFileSync(moduleFile + ".missing") }),
  );
  assert(!unread.ok && /\.missing/.test(String(unread.error.causes[0])));
}

// Deno can be told to read and open these files only. It must not ask for others.
if (!scoped) await checkEveryChoice(file, moduleFile, addonFile, ffi ? [] : ["FFI"]);

// Each call finds a route that can run it.
{
  const words = nativeCalls(file, wordTools);
  const module = wasmCalls(moduleBytes, wordTools);
  const tools = statelessService(wordTools, prefer(words, module));
  assert.equal(tools.build(), family);
  assert.equal(await tools.longestWord("a bbb cc"), "bbb");
  // A clean native refusal permits Wasm. A trap requires a fresh instance on the next call.
  const portable = statelessService(wordTools, nativeCalls(file + ".missing", wordTools), module);
  const interrupted = settled(portable.longestWord("a bbb"));
  assert.throws(() => portable.countWords("stop"));
  assert.equal((await interrupted).effect, "uncertain");
  assert.equal(portable.countWords("a b"), 2);
  assert.throws(() => portable.countWords("stop"));
  assert.equal(await portable.longestWord("a bbb cc"), "bbb");
  // The function reports that another service stopped. Its own call ran, so it must not run again.
  const spent = cachedBinding(module)();
  assert(spent.ok);
  assert.throws(() => spent.value.countWords("stop"), { effect: "uncertain" });
  const asking = statelessService({ ...shapes, stateless: true }, wasmCalls(moduleBytes, shapes));
  let asked = 0;
  const ask = () => {
    // Without this a replay would go on until the memory is full.
    if (asked++) throw new Error("The call ran again.");
    return spent.value.countWords("a");
  };
  assert.throws(() => asking.askJson(ask), { effect: "uncertain" });
  assert.equal(asked, 1);
  // A getter can throw the very same refusal as a dead instance. Reading it again is a replay.
  let reads = 0;
  const input = {
    get value() {
      return ++reads === 1 ? spent.value.countWords("a") : 42;
    },
  };
  assert.throws(() => asking.sameJson(input), { effect: "none" });
  assert.equal(reads, 1);
  // A wrong argument is wrong everywhere, so it goes to one route only.
  // @ts-expect-error a number is no text
  assert.throws(() => tools.countWords(1), TypeError);
  const nowhere = statelessService(wordTools, nativeCalls(file + ".missing", wordTools));
  assert.throws(() => nowhere.countWords(""), {
    effect: "none",
    message: /(FFI|Node-API) blocked \((file unavailable|permission denied)\)/,
  });
  // @ts-expect-error Rust did not promise that this module is stateless
  assert.throws(() => statelessService(textSearch, native), TypeError);
  if (deno && scoped) {
    const held = await openService(native);
    assert(held.ok);
    const document = held.value.openDocument("a");
    assert(document.ok);
    const { append } = document.value;
    assert.equal(append(new Uint8Array(1)), 2);
    const chunks = held.value.readChunks(2);
    // Losing a permission moves the next call, not the process.
    await deno.permissions.revoke({ name: "ffi", path: file });
    assert.throws(() => append(new Uint8Array(1)), { effect: "none", message: /permission/i });
    await assert.rejects(document.value.nextLine(), { effect: "none", message: /permission/i });
    await assert.rejects(chunks.next(), { effect: "none", message: /permission/i });
    held.value.close();
    assert.notEqual(tools.build(), family);
    assert.equal(await tools.longestWord("a bbb cc"), "bbb");
  }
}

process.exitCode = 0;
