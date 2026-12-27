// The laws of every lifetime, whatever order things end in:
//   1. Every promise settles.
//   2. A function runs once at most. It never ran where the error says `effect: "none"`.
//   3. No more run at once than the limit allows, even while cancelled ones still compute.
//   4. Once the caller closed what it got, Rust holds nothing, even while the service stays open.
// Examples test the orders somebody thought of. This draws the orders, and prints the seed of a
// broken one.
import { strict as assert } from "node:assert";
import type { Binding } from "native-boundary/binding";
import { openService } from "native-boundary/binding";
// @ts-ignore The import exists only there.
import type { LifeCycles, Thing } from "./lifeCycles.ts";

const LIMIT = 3;
const nothing = () => {};
const pause = (time: number) => new Promise<void>((resolve) => setTimeout(resolve, time));

/** The same draws for the same seed on every host. */
function dice(seed: number) {
  let state = seed;
  return (sides: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let drawn = Math.imul(state ^ (state >>> 15), state | 1);
    drawn ^= drawn + Math.imul(drawn ^ (drawn >>> 7), drawn | 61);
    return ((drawn ^ (drawn >>> 14)) >>> 0) % sides;
  };
}

/** Do it now, or after other work had a turn. */
function soon(draw: (sides: number) => number, act: () => void) {
  const when = draw(4);
  if (when === 0) act();
  else if (when === 1) queueMicrotask(act);
  else setTimeout(act, when - 2);
}

function closes(things: readonly Thing[]) {
  for (const thing of things) thing.close();
}

let lastNumber = 0;

async function live(service: LifeCycles & { close(): void }, watch: LifeCycles, seed: number) {
  const draw = dice(seed);
  const work = async () => {
    const number = ++lastNumber;
    const stop = new AbortController();
    const abort = () => stop.abort(new Error("enough"));
    const stops = draw(5);
    if (stops === 0) abort();
    const ask = (thing: Thing) => {
      thing.close();
      const how = draw(6);
      if (how === 0) throw new Error("no answer");
      if (how === 1) return Promise.reject(new Error("no answer later"));
      if (how === 2) return pause(draw(3)).then(() => 1);
      if (how === 3 && stops === 1) abort();
      return 1;
    };
    const answer = service.work(number, draw(4), ask, stop.signal);
    if (stops === 2) soon(draw, abort);
    try {
      const result = await answer;
      closes(result.ok ? result.value : [result.error]);
      assert.equal(watch.runs(number), 1, "an answer without a run");
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      const { effect } = error as { effect?: string };
      assert(effect === "none" || effect === "uncertain", String(error));
      const runs = watch.runs(number);
      assert(runs <= (effect === "none" ? 0 : 1), `${runs} runs behind effect ${effect}`);
    }
  };
  const stopLate = async () => {
    const stop = new AbortController();
    const answer = service.workUntilStopped(++lastNumber, stop.signal);
    setTimeout(() => stop.abort(), draw(3));
    await answer.then((thing) => thing.close(), nothing);
  };
  // An object can be asked on its own, and closing the service must wait for that call too.
  const first = await service.work(++lastNumber, 0, () => 1);
  assert(first.ok);
  const [kept, ...others] = first.value;
  const name = kept!.number();
  closes(others);
  const askObject = async () => assert.equal(await kept!.numberLater(), name);
  // Cancelled work that computes on keeps every place, so whoever comes next has to wait.
  const crowd = async () => {
    const stop = new AbortController();
    const all = Array.from({ length: LIMIT }, () =>
      service
        .work((lastNumber += 3 - (lastNumber % 3)), 0, () => 1, stop.signal)
        .then((made) => closes(made.ok ? made.value : [made.error]), nothing),
    );
    setTimeout(() => stop.abort(), draw(2));
    await Promise.all(all);
  };
  // A closed module cannot be asked what it counted.
  const closesAt = watch === service || draw(3) ? -1 : draw(30);
  const read = async () => {
    let left = draw(80);
    try {
      for await (const thing of service.things(draw(100))) {
        thing.close();
        if (!left--) break;
      }
    } catch (error) {
      // Only closing the service under a loop may end it early, and the loop must hear of it.
      if (closesAt < 0 || (error as { effect?: string }).effect !== "none") throw error;
    }
  };
  const all: Promise<void>[] = [];
  for (let step = 0; step < 30; step++) {
    if (step === closesAt) {
      // Whatever was let in before gets its answer, even if it has to wait for a place first.
      if (draw(2)) all.push(crowd());
      if (draw(2)) all.push(askObject());
      service.close();
    }
    const refused = closesAt >= 0 && step >= closesAt;
    const kind = draw(10);
    // A closed service refuses at once what would otherwise return a promise or an iterator.
    const started = (kind < 6 ? work : [stopLate, read, askObject, crowd][kind - 6]!)();
    all.push(refused ? started.catch(nothing) : started);
    if (!draw(6)) await pause(draw(2));
  }
  await Promise.all(all);
  kept!.close();
}

/** Resolves once `done`, or tells what is still there. */
async function settles(done: () => boolean, what: () => string) {
  for (const end = Date.now() + 10_000; !done(); await pause(1)) assert(Date.now() < end, what());
}

export async function checkEveryEnding(binding: Binding<LifeCycles>, rounds = 40) {
  // Garbage collection releases what everybody forgot, sooner or later. Here that would hide a leak.
  const collected = globalThis.FinalizationRegistry;
  globalThis.FinalizationRegistry = class {
    register() {}
    unregister() {}
  } as never;
  try {
    await checkEveryRound(binding, rounds);
  } finally {
    globalThis.FinalizationRegistry = collected;
  }
}

async function checkEveryRound(binding: Binding<LifeCycles>, rounds: number) {
  const watching = await openService(binding);
  if (!watching.ok) throw new AggregateError(watching.error.causes, watching.error.message);
  const watch = watching.value;
  // Another instance of a module has its own memory, so the counts can only be asked for inside.
  const shared = watching.route !== "Wasm";
  if (!shared) {
    // Two futures start together. Wasm cannot deliver the short one or
    // receive cancellation while Rust drains every self-wake in one poll.
    const stop = new AbortController();
    const longer = watch.advance(1, 64, stop.signal);
    await watch.advance(2, 0);
    assert.equal(watch.left()[0], 1, "Wasm drained the long task before delivering its sibling");
    stop.abort();
    await assert.rejects(longer, { name: "AbortError", effect: "uncertain" });
    await watch.advance(3, 1);
    assert.equal(watch.left()[0], 0);
  }
  for (let seed = 1; seed <= rounds; seed++) {
    const opened = await openService(binding);
    assert(opened.ok);
    const service = opened.value;
    const counts = shared ? watch : service;
    let over = false;
    const failed = live(service, counts, seed).finally(() => (over = true));
    failed.catch(nothing);
    await settles(
      () => over,
      () => `seed ${seed}: a promise never settled`,
    );
    await failed.catch((cause: unknown) => {
      throw new Error(`seed ${seed}`, { cause });
    });
    // Closing would release whatever leaked, so count first. A service can stay open for days.
    await settles(
      () => counts.left()[0] === 0 && counts.left()[1] === 0,
      () => `seed ${seed}: ${counts.left()[0]} functions and ${counts.left()[1]} things are left`,
    );
    const most = counts.left()[2]!;
    assert(most <= LIMIT, `seed ${seed}: ${most} functions ran at once`);
    service.close();
  }
  watch.close();
}
