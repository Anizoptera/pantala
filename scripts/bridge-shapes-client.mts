// What the examples of napi-rs, wasm-bindgen, UniFFI and Neon do, asked of one generated service.
// Where a value comes back differently from theirs, docs/other-bridges.md tells it too.
import { strict as assert } from "node:assert";
import {
  addonCalls,
  nativeCalls,
  offerBuilds,
  openService,
  wasmCalls,
} from "native-boundary/binding";
import type { CallTable } from "native-boundary/binding";
import { checkClosedInside, checkKeptObjects } from "./bridge-shapes-kept.mts";
import { checkEveryValue } from "./every-value.mts";
import { checkOtherJson } from "./other-json-client.mts";
// @ts-ignore The import exists only there.
import { otherJson } from "./otherJson.ts";
// @ts-ignore The import exists only there.
import { shapes } from "./shapes.ts";
// @ts-ignore The import exists only there.
import type { Shapes } from "./shapes.ts";

/** Every way into the example that this host has, and whether Rust can run a function at once there. */
export function waysIn<T extends object>(
  table: CallTable<T>,
  /** A browser has none. */
  file: string | undefined,
  module: Parameters<typeof wasmCalls>[0],
  addonFile: string | undefined,
  scoped: boolean,
) {
  const node = file && !("Bun" in globalThis) && !("Deno" in globalThis);
  return [
    ...(addonFile
      ? ([[addonCalls(addonFile, "callTextSearch", table), "Node-API", false]] as const)
      : []),
    // There the library is an addon by itself, and Rust can do everything it can through FFI.
    ...(node ? ([[offerBuilds(table, { native: file }), "Node-API", true]] as const) : []),
    ...(file && (!node || process.getBuiltinModule("node:ffi"))
      ? ([[nativeCalls(file, table), "FFI", !scoped]] as const)
      : []),
    [wasmCalls(module, table), "Wasm", true],
  ] as const;
}

export async function checkBridgeShapes(
  file: string | undefined,
  module: Parameters<typeof wasmCalls>[0],
  addonFile?: string,
  /** Deno may open only this library. */
  scoped = false,
) {
  for (const [binding, route, direct] of waysIn(shapes, file, module, addonFile, scoped)) {
    const opened = await openService(binding);
    if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
    assert.equal(opened.route, route);
    checkValues(opened.value);
    await checkEveryValue(opened.value, direct);
    checkCallback(opened.value, !direct);
    checkObjects(opened.value);
    await checkLater(opened.value, route);
    const open = await checkKeptObjects(opened.value, route, !direct);
    assert(!open?.aborted);
    opened.value.close();
    assert.equal(open?.aborted, route === "Wasm" ? undefined : true);
    if (!direct) continue;
    const another = await openService(binding);
    assert(another.ok);
    checkClosedInside(another.value);
  }
  for (const [binding, , direct] of waysIn(otherJson, file, module, addonFile, scoped))
    await checkOtherJson(binding, direct);
}

function checkValues(service: Shapes) {
  const labelled = ["a", 1, null] as const;
  assert.equal(service.addTuple([1, "text", 2] as const), 3);
  assert.deepEqual(service.mergeLabelled(labelled, ["b", 2, { merge: true }]), [
    "ab",
    3,
    { merge: true },
  ]);
  assert.deepEqual(service.mergeLabelled(labelled, labelled), labelled);
  assert.equal(service.gradient({ from: [0, 0], to: [2, 1] }), 0.5);
  assert.equal(service.gradient({ from: [0, 0], to: [0, 1] }), null);
  assert.equal(service.join(["a", "", "b"], "-"), "a--b");
  assert.deepEqual(service.sameNothing({}), {});
  assert.equal(service.halfEmpty([1, null, 0]) + service.halfEmpty(), 2);
  // JSON writes these numbers and collections as null and {}, which Rust would read as nothing given.
  for (const lost of [Number.NaN, Infinity])
    assert.throws(() => service.halfEmpty([1, lost]), {
      name: "TypeError",
      message: /JSON would lose this (NaN|Infinity)/,
    });
  // @ts-expect-error a Map is no plain object
  assert.throws(() => service.sameMap(new Map([["a", 1]])), TypeError);
  assert.throws(() => service.sameJson({ a: [new Set(["a"])] } as never), TypeError);
  // @ts-expect-error a Date is no text
  assert.throws(() => service.halfEmpty([new Date(Number.NaN)]), TypeError);
  assert.deepEqual([service.addOrOne(1), service.addOrOne(1, 5)], [2, 6]);
  // A function crosses as a number, which Rust must never take for one of the caller.
  // @ts-expect-error a function is no number
  assert.throws(() => service.addOrOne(() => 1), /lose this function/);
  // @ts-expect-error a number is no function
  assert.throws(() => service.catch(1), {
    effect: "none",
    message: /Pass a function to catch as argument 1/,
  });
  assert.throws(() => service.sameJson(Promise.resolve(1) as never), /Await it first/);
  assert.deepEqual(service.nestedNumbers(), [[[1]], [[1]]]);

  // Keys stay data, whatever they mean to JavaScript or C.
  const map = JSON.parse('{"":1,"__proto__":3,"a\\u0000c":2}');
  const sameMap = service.sameMap(map);
  assert.deepEqual(Object.entries(sameMap), Object.entries(map));
  assert.equal(Object.getPrototypeOf(sameMap), Object.prototype);
  assert.deepEqual(service.numberKeys({ [-1]: true, 7: false }), { [-1]: true, 7: false });
  assert.deepEqual(service.sameSet(["b", "a", "b"]), ["a", "b"]);
  // @ts-expect-error a Set is no list
  assert.throws(() => service.sameSet(new Set(["a"])), TypeError);

  const mixed = [1, "a", true, { v: { v: "b" } }];
  assert.deepEqual(service.sameMixed(mixed), mixed);
  assert.equal(service.which({ foo: 1 }) + service.which({ bar: 1 }), "AB");
  // @ts-expect-error neither variant has this field
  assert.throws(() => service.which({ baz: 1 }), { effect: "none" });
  assert.deepEqual(service.sameOccasion({ type2: "hello" }), { type2: "hello" });
  assert.deepEqual(service.sameOccasion({ type2: "optional" }), { type2: "optional", name: null });
  const birthday = { type2: "birthday", name: "a", age: 3 } as const;
  assert.deepEqual(service.sameOccasion(birthday), birthday);
  assert.throws(() => service.sameOccasion({ ...birthday, age: 256 }), { effect: "none" });
  const places = [{ kind: "Nowhere" }, { kind: "Point", at: [1, 2] }] as const;
  assert.deepEqual(service.samePlaces(places), places);
  for (const count of [0, 1, 7, 300]) {
    const samples = service.samples(count);
    assert.equal(samples.length, count);
    assert.deepEqual(service.sameSamples(samples), samples);
  }
  // Whole numbers, because one of the builds turns on `arbitrary_precision`. serde_json then refuses a
  // fraction in a choice like this.
  const areas = [{ radius: 3 }, { radius: 2 }, { width: 1, height: 255 }, { radius: 1 }];
  for (const some of [areas, areas.slice(0, 2)]) assert.deepEqual(service.sameAreas(some), some);
  assert.equal(service.nextStep(service.nextStep(1)), 6);
  // @ts-expect-error not a member
  assert.throws(() => service.nextStep(3), { effect: "none", message: /3 is no step/ });
  const odd = { "vite:import-glob": true, "\0virtual": "a" };
  assert.deepEqual(service.sameOddNames(odd), { ...odd, where: 2 });

  const json = { a: [null, true, -0.5, "ü", { b: [] }], c: 2 ** 53 - 1 };
  assert.deepEqual(service.sameJson(json), json);
  let depth = 0;
  for (let at = service.deepJson(100); at; at = (at as { a: typeof at }).a) depth++;
  assert.equal(depth, 100);

  // Dates are text, so the caller builds a Date where it wants one. Time zones and nanoseconds survive.
  const at = new Date(0);
  const until = "2026-02-28T23:59:59.123456789+05:45";
  const times = service.later({ at: at.toISOString(), until, took: [90, 0] });
  assert.equal(new Date(times.at).getTime(), 90_000);
  assert.deepEqual([times.until, times.took], [until, [90, 0]]);
  // Node.js on Windows would separate it with a backslash, as Rust does there.
  assert.match(service.joinPath("a", "b"), /^a[/\\]b$/);
  assert.equal(service.upper("b"), "B");
  assert.throws(() => service.upper("bc"), { effect: "none" });

  assert.deepEqual(service.addExactly(1, 2), { ok: true, value: 3 });
  // An answer that JavaScript would round is refused instead.
  assert.throws(() => service.addExactly(2 ** 53 - 1, 2), {
    effect: "uncertain",
    message: /too large/,
  });
  assert.throws(() => service.addExactly(-1, 1), { effect: "none" });
  // @ts-expect-error a bigint is no number
  assert.throws(() => service.addExactly(1n, 1), TypeError);
  // Exercise both the scalar width boundary and nested signed balances.
  const largest = 2n ** 64n - 1n;
  for (const id of [0n, 5n, 2n ** 53n + 1n, largest]) assert.equal(service.sameId(id), id);
  for (const id of [-1n, largest + 1n])
    assert.throws(() => service.sameId(id), { effect: "none", message: /n does not fit/ });
  // @ts-expect-error a number is no bigint
  assert.throws(() => service.sameId(1), { effect: "none", message: /pass a bigint/ });
  const debt = -(2n ** 127n);
  const account = { id: largest, balances: [debt, 0n], parent: null, logins: 3 } as const;
  const paid = service.pay(account, 1n);
  assert.deepEqual(paid, { ok: true, value: { ...account, balances: [debt + 1n, 1n] } });
  assert.deepEqual(service.pay({ ...account, parent: 1n }, -1n), { ok: false, error: debt });
  assert.equal(service.total({ add: [{ value: 1 }, { add: [{ value: 2 }, { value: -5 }] }] }), -2);
  const small = service.smallNumbers(new Int8Array([-128, 127]), new Uint16Array([300]));
  assert.deepEqual([...small], [-128, 127, 300]);
  const large = [-(2 ** 53 - 1), 0, 2 ** 53 - 1];
  assert.deepEqual(service.largeNumbers(large), large);

  // A domain error preserves its cause as a value. Transport failures can still throw.
  const inner = { code: "inner", message: "Inner\0Error", cause: null };
  const error = { code: "outer", message: "Manual Error", cause: inner };
  assert.deepEqual(service.refuse(), { ok: false, error });
}

function checkCallback(service: Shapes, refused: boolean) {
  // Neither a forwarding function nor Deno with one permitted library lets Rust call it directly.
  if (refused)
    return assert.throws(() => service.catch(() => 1), {
      effect: "none",
      message: /refused to let Rust call a function directly/,
    });
  const seen: unknown[] = [];
  const answer = service.catch((...given) => (seen.push(given), 3));
  assert.deepEqual([answer, seen], ["Some(3)", [[null, "World"]]]);
  assert.equal(
    service.catch(() => null),
    "None",
  );
  // An answer that JSON would turn into nothing fails instead.
  assert.throws(() => service.catch(() => Number.NaN), /JSON would lose this NaN/);
  const ids: bigint[] = [];
  const asked = service.askId((id) => (ids.push(id), -(2n ** 63n)));
  assert.deepEqual([asked, ids], [{ ok: true, value: -(2n ** 63n) }, [2n ** 64n - 1n]]);
  const bird = { name: () => "Bob", greet: (name: string) => "Hello, " + name };
  assert.equal(service.introduce(bird.name, bird.greet), "Hello, Bob");
  // Rust sees the failure and can clean up. The caller gets the very error that was thrown.
  const thrown = new Error("from JavaScript");
  const fail = () => {
    throw thrown;
  };
  assert.throws(
    () => service.catch(fail),
    (error) => error === thrown,
  );
  // A call inside the callback has an outcome of its own and leaves the outer one alone.
  const inside = (then: () => number) => () => {
    assert.throws(() => service.catch(fail), /from JavaScript/);
    assert.equal(
      service.catch(() => null),
      "None",
    );
    return then();
  };
  assert.equal(service.catch(inside(() => 4)), "Some(4)");
  assert.throws(
    () => service.catch(inside(fail)),
    (error) => error === thrown,
  );
}

function checkObjects(service: Shapes) {
  const bird = service.hatch("Carolyn");
  bird.rename("Bob");
  const child = bird.child();
  bird.close();
  // The new object does not need the one it came from.
  assert.equal(child.name(), "Bob junior");
  assert.throws(() => bird.name(), { effect: "none" });
  if (Symbol.dispose) {
    // A block closes what it opened, and closing twice changes nothing.
    const kept = (() => {
      using brief = service.hatch("brief");
      assert.equal(brief.name(), "brief");
      return brief;
    })();
    assert.throws(() => kept.name(), { effect: "none" });
    kept.close();
  }
  assert.equal(service.hatchMaybe(), null);
  assert.equal(service.hatchMaybe("a")!.name(), "a");

  // An error can be an object with methods.
  const hatched = service.hatchNamed("a");
  const refused = service.hatchNamed("");
  assert(hatched.ok && hatched.value.name() === "a");
  assert(!refused.ok && refused.error.name() === "");
  service.setFavourite(hatched.value);
  hatched.value.close();
  assert.equal(service.favourite()!.name(), "a");
  service.setFavourite(null);
  assert.equal(service.favourite(), null);

  // One Rust object, but each answer gives JavaScript its own handle for it.
  const first = service.nationalBird();
  const second = service.nationalBird();
  assert.notEqual(first, second);
  assert(service.sameBird(first, second) && !service.sameBird(first, child));
  first.rename("robin 2");
  first.close();
  assert.equal(second.name(), "robin 2");
  second.rename("robin");

  const aviary = service.buildAviary();
  assert.deepEqual([aviary.bird.name(), aviary.spare], ["Carolyn", null]);
  assert.equal(service.visit({ bird: aviary.bird }).name(), "Carolyn");
  assert.equal(service.visit({ bird: aviary.bird, others: [child] }).name(), "Bob junior");

  // A child keeps its parent alive, and the parent does not keep the child.
  const repository = service.openRepository("/tmp");
  const remote = service.openRemote(repository, "origin");
  assert.deepEqual(repository.remotes(), ["origin"]);
  remote.close();
  assert.deepEqual(repository.remotes(), []);
  const kept = service.openRemote(repository, "origin");
  repository.close();
  assert.equal(kept.address(), "/tmp/origin");
  // @ts-expect-error a bird is no repository
  assert.throws(() => service.openRemote(child, "a"), { effect: "none" });

  // What a generator's `next(value)` steers is a method here.
  const numbers = service.fibonacci();
  assert.deepEqual([numbers.next(), numbers.next(), numbers.next(7), numbers.next()], [1, 1, 7, 8]);
  // A caller that wants the iterator protocol wraps the object. Leaving early releases it.
  const steps = steer(numbers);
  assert.deepEqual([steps.next().value, steps.next(20).value, steps.next().value], [15, 20, 21]);
  assert.deepEqual(steps.return(), { done: true, value: undefined });
  assert.throws(() => numbers.next(), { effect: "none" });
}

function* steer(numbers: ReturnType<Shapes["fibonacci"]>): Generator<number, void, number> {
  try {
    let given: number | undefined;
    for (;;) given = yield numbers.next(given);
  } finally {
    numbers.close();
  }
}

const greetLater = async (name: string) => "Hello, " + name;

async function checkLater(service: Shapes, route: string) {
  // Rust would end the whole program where its stack ends. A module is stopped by its engine instead.
  if (route !== "Wasm") {
    const tooDeep = { effect: "uncertain", message: /goes too deep/ };
    assert.throws(() => service.nested(1_000_000), tooDeep);
    await assert.rejects(service.nestedLater(1_000_000), tooDeep);
  }
  assert.deepEqual(await service.nestedLater(2), service.nested(2));
  assert.deepEqual(service.nested(2), { a: { a: { a: null } } });

  const later = await service.hatchLater("later");
  assert.equal(await later.nameLater(), "later");

  assert.deepEqual(await service.introduceLater(async () => "Bob", greetLater), {
    ok: true,
    value: "Hello, Bob",
  });

  // Rust, which waits for a later answer, learns of a failure and decides what the caller gets.
  const cyclic: { self?: object } = {};
  cyclic.self = cyclic;
  for (const [answer, reason] of [
    [async () => new Map() as never, /JSON would lose this Map/],
    [async () => cyclic as never, /contains itself/],
    [() => Promise.reject(new Error("no name")), /no name/],
  ] as const) {
    const failed = await service.introduceLater(answer, greetLater);
    assert(!failed.ok);
    assert.match(failed.error, reason);
  }

  const numbers: number[] = [];
  for await (const number of service.allFibonacci()) {
    if (number > 5) break;
    numbers.push(number);
  }
  assert.deepEqual(numbers, [1, 1, 2, 3, 5]);
  // A stream that fails says so in an item, after everything it already produced.
  const chunks = [];
  for await (const chunk of service.failingChunks()) chunks.push(chunk);
  assert.deepEqual(chunks, [{ Ok: new TextEncoder().encode("partial") }, { Err: "boom" }]);

  // A pushed event waits for the caller's decision. Answering no ends the subscription.
  let escaped: Parameters<Parameters<typeof service.withCatalogue>[2]>[0] | undefined;
  const events: number[] = [];
  const decided = await service.watch(9, (event) => (events.push(event), event < 2));
  assert.deepEqual([decided, events], [{ ok: true, value: 3 }, [0, 1, 2]]);
  // So does an abort while an event is being handled. Later calls prove that no further event came.
  const unsubscribe = new AbortController();
  const heard: number[] = [];
  const listen = async (event: number) => {
    heard.push(event);
    if (event === 1) unsubscribe.abort();
    return true;
  };
  const withdrawn = { name: "AbortError", effect: "uncertain" };
  await assert.rejects(service.watch(9, listen, unsubscribe.signal), withdrawn);

  // A cancellation timer needs a turn even when the host clock only advances at I/O.
  // Startup and settlement can both yield even if delivery never does.
  let received = 0;
  let atTick: number | undefined;
  const watched = await service.watch(20_000, () => {
    if (++received === 1) setTimeout(() => (atTick = received), 0);
    return atTick === undefined;
  });
  assert(atTick !== undefined && atTick < received, route + " starved timers during callbacks");
  assert.deepEqual(watched, { ok: true, value: atTick + 1 });

  // An object that needs functions of its caller gets them for as long as the caller works with it.
  const shelf = new Map([["1", "Emma"]]);
  const load = async (id: string) => shelf.get(id) ?? null;
  const store = async (id: string, title: string) => void shelf.set(id, title);
  const lent = await service.withCatalogue(load, store, async (catalogue) => {
    const renamed = ["1", "2"].map((id) => catalogue.rename(id, "Persuasion"));
    assert.deepEqual(await Promise.all(renamed), [
      { ok: true, value: "Emma" },
      { ok: true, value: null },
    ]);
    escaped = catalogue;
  });
  assert.deepEqual(
    [lent, shelf.get("1"), shelf.size],
    [{ ok: true, value: undefined }, "Persuasion", 2],
  );
  // Kept beyond that, it finds no function, and never the one of a later call.
  const ownEvents: number[] = [];
  const busy = service.watch(2, (event) => (ownEvents.push(event), true));
  const refused = await escaped!.rename("1", "Emma");
  assert(!refused.ok);
  assert.match(refused.error, /The call that lent this function has ended/);
  await busy;
  assert.deepEqual([ownEvents, shelf.get("1")], [[0, 1], "Persuasion"]);

  // Rust pulls from a stream of the caller and stops early. The source never runs ahead.
  let made = 0;
  let cancelled = false;
  const endless = new ReadableStream<Uint8Array>(
    {
      pull: (controller) => (made++, controller.enqueue(new Uint8Array(1000))),
      cancel: () => void (cancelled = true),
    },
    { highWaterMark: 0 },
  );
  const reader = endless.getReader();
  const next = async () => (await reader.read()).value ?? null;
  assert.deepEqual(await service.takeBytes(2500, next), { ok: true, value: 3000 });
  assert.deepEqual([made, cancelled], [3, false]);
  await reader.cancel();
  assert(cancelled);
  assert.deepEqual(await service.takeBytes(1, next), { ok: true, value: 0 });
  // A source that never answers cannot hold the caller.
  const stalled = new AbortController();
  const stuck = () => (queueMicrotask(() => stalled.abort()), new Promise<never>(() => {}));
  await assert.rejects(service.takeBytes(1, stuck, stalled.signal), withdrawn);
  assert.deepEqual(heard, [0, 1]);

  // Await each write. The collector retains the entire payload until finish.
  const collector = service.collectChunks();
  const source = new Blob(["ab", "cd"]).stream();
  await source.pipeTo(new WritableStream({ write: (chunk) => collector.write(chunk) }));
  assert.equal(new TextDecoder().decode(collector.finish()), "abcd");

  const asked = await service.askFromThreads(8, async (number) => number);
  assert.deepEqual(
    asked,
    route === "Wasm"
      ? { ok: false, error: "This Wasm build has no worker threads" }
      : { ok: true, value: 28 },
  );
}
