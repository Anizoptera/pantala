// The laws of every lifetime, whatever order things end in:
//   1. Every promise settles.
//   2. A function runs once at most. It never ran where the error says `effect: "none"`.
//   3. No more run at once than the limit allows, even while cancelled ones still compute.
//   4. Once the caller closed what it got, Rust holds nothing, even while the service stays open.
//   5. What Rust was given is there when it looks, even if the caller closed it right after.
//   6. An object that Rust keeps hears when nobody waits for its answer any more, and only then.
//      Once Rust dropped it, nothing here holds it either, even while the service stays open.
// Examples test the orders somebody thought of. This draws the orders, and prints the seed of a
// broken one.
import { strict as assert } from "node:assert";
import type { Binding } from "native-boundary/binding";
import { openService } from "native-boundary/binding";
// @ts-ignore The import exists only there.
import { lifeCycles, type Adviser, type LifeCycles, type Thing } from "./lifeCycles.ts";

const LIMIT = lifeCycles.limit!;
async function pastMicrotasks(count: number) {
  while (count--) await Promise.resolve();
}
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
  // Only withdrawal can reject these admitted calls. Keep assertion and
  // cleanup failures outside the rejection handler.
  function counted<T>(
    number: number,
    signal: AbortSignal,
    answer: Promise<T>,
    close: (value: T) => void,
    /** A call of an object that was closed before its turn came never runs. */
    closed = false,
  ) {
    return answer.then(
      (value) => {
        close(value);
        assert.equal(watch.runs(number), 1, "an answer without exactly one run");
      },
      (error) => {
        const runs = watch.runs(number);
        if (closed && error?.effect === "none") return assert.equal(runs, 0, "a refused call ran");
        if (!signal.aborted || error?.name !== "AbortError") throw error;
        if (error.effect === "none") assert.equal(runs, 0, "a refused call ran");
        else {
          assert.equal(error.effect, "uncertain");
          assert(runs <= 1, "a cancelled call ran twice");
        }
      },
    );
  }
  const release = (result: Awaited<ReturnType<LifeCycles["work"]>>) =>
    result.ok ? closes(result.value) : result.error.close();
  const work = () => {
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
    return counted(number, stop.signal, answer, release);
  };
  const stopLate = () => {
    const stop = new AbortController();
    const number = ++lastNumber;
    const answer = service.workUntilStopped(number, stop.signal);
    setTimeout(() => stop.abort(), draw(3));
    return counted(number, stop.signal, answer, (thing) => thing.close());
  };
  const patient: Promise<number>[] = [];
  /** Freezes the round if Rust, or whoever closed the service, never says that it stopped waiting. */
  function neverAwaited(signal: AbortSignal) {
    const answer = new Promise<number>((resolve) =>
      signal.addEventListener("abort", () => resolve(1)),
    );
    patient.push(answer);
    return answer;
  }
  // An object can be asked on its own, and closing the service must wait for that call too.
  const first = await service.work(++lastNumber, 0, () => 1);
  assert(first.ok);
  const [kept, ...others] = first.value;
  const name = kept!.number();
  closes(others);
  const askObject = async () => assert.equal(await kept!.numberLater(), name);
  const swap = async () => {
    const given = service.make(++lastNumber);
    const answer = service.swap(given, (offered) => {
      // Once the answer is on its way.
      const close = () => offered.close();
      if (draw(2)) setTimeout(close);
      else void pastMicrotasks(4).then(close);
      return offered;
    });
    // It can still wait for a place, and Rust reads the arguments even later.
    soon(draw, () => given.close());
    assert.deepEqual(await answer, { ok: true, value: 1 });
  };
  // Somebody can close the client, stop the question or let the service go while advice is wanted.
  const consult = () => {
    const number = ++lastNumber;
    const stop = new AbortController();
    const how = draw(4);
    const adviser: Adviser = {
      advise(thing, waits, signal) {
        thing.close();
        if (waits) return neverAwaited(signal);
        // Nothing withdraws the one that Rust waits for, unless its call ends.
        assert(!signal.aborted);
        if (how === 0) throw new Error("no advice");
        return how === 1 ? pause(draw(2)).then(() => 2) : 2;
      },
    };
    const client = service.engage(number, adviser);
    const answer = client.firstAdvice(number, stop.signal);
    const early = draw(2) === 0;
    if (early) client.close();
    else void answer.finally(() => client.close()).catch(() => {});
    if (!draw(3)) soon(draw, () => stop.abort());
    const heard = (advice: Awaited<typeof answer>) => assert.equal(advice.ok, how !== 0);
    return counted(number, stop.signal, answer, heard, early);
  };
  // Cancelled work that computes on keeps every place, so whoever comes next has to wait.
  const crowd = () => {
    const stop = new AbortController();
    const all = Array.from({ length: LIMIT }, () => {
      lastNumber += 3 - (lastNumber % 3);
      const answer = service.work(lastNumber, 0, () => 1, stop.signal);
      return counted(lastNumber, stop.signal, answer, release);
    });
    setTimeout(() => stop.abort(), draw(2));
    return Promise.all(all);
  };
  // A closed module cannot be asked what it counted.
  const closesAt = watch === service || draw(3) ? -1 : draw(30);
  let step = 0;
  const read = async () => {
    let left = draw(80);
    try {
      for await (const thing of service.things(draw(100))) {
        thing.close();
        if (!left--) break;
      }
    } catch (error) {
      // Only closing the service under a loop may end it early, and the loop must hear of it.
      if (step !== closesAt || (error as { effect?: string }).effect !== "none") throw error;
    }
  };
  const all: Promise<void | void[]>[] = [];
  for (; step < 30; step++) {
    if (step === closesAt) {
      // Whatever was let in before gets its answer, even if it has to wait for a place first.
      if (draw(2)) all.push(crowd());
      if (draw(2)) all.push(askObject());
      service.close();
      // Check each entry path once. Further random calls would only
      // exercise the same closed owner and could hide unrelated errors.
      assert.throws(() => service.things(1), { effect: "none" });
      assert.throws(() => service.work(++lastNumber, 0, () => 1), { effect: "none" });
      all.push(assert.rejects(kept!.numberLater(), { effect: "none" }));
      break;
    }
    const kind = draw(13);
    all.push(
      (kind < 6 ? work : [stopLate, read, askObject, crowd, swap, consult, consult][kind - 6]!)(),
    );
    if (!draw(6)) await pause(draw(2));
  }
  await Promise.all(all);
  await Promise.all(patient);
  kept!.close();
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

/** Ends every turn, so that nothing on the stack or in a queue still points to what is gone. */
async function checkForgotten(service: LifeCycles, collect: () => void) {
  const many = 50;
  const advisers: WeakRef<Adviser>[] = [];
  await Promise.all(
    Array.from({ length: many }, async (_, at) => {
      const adviser: Adviser = { advise: (thing) => (thing.close(), 2) };
      advisers.push(new WeakRef(adviser));
      // Rust refuses every second call before it reads the object.
      if (at % 2) return assert.throws(() => service.engage(2 ** 32, adviser), { effect: "none" });
      const client = service.engage(at, adviser);
      assert.deepEqual(await client.firstAdvice(++lastNumber), { ok: true, value: 2 });
      client.close();
    }),
  );
  const start = performance.now();
  for (;;) {
    await pause(1);
    collect();
    const left = advisers.filter((adviser) => adviser.deref()).length;
    // Collectors that scan the stack can take a stray word for a pointer.
    if (left <= 2) return;
    assert(performance.now() - start < 10_000, `${left} of ${many} dropped objects are still held`);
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
    const guard = setTimeout(() => {
      const [running, held] = counts.left();
      throw new Error(
        `seed ${seed}: lifetime check froze with ${running} calls and ${held} handles`,
      );
    }, 10_000);
    try {
      await live(service, counts, seed);
      // Aborted native work can outlive its promise. Closing now would
      // hide leaks. Only the producer can report the remaining counts.
      for (;;) {
        const [running, held, peak] = counts.left();
        assert(peak <= LIMIT, `${peak} functions ran at once`);
        if (!running && !held) break;
        await pause(1);
      }
    } catch (cause) {
      throw new Error(`seed ${seed}`, { cause });
    } finally {
      clearTimeout(guard);
      service.close();
    }
  }
  const collect = await collector();
  if (collect) await checkForgotten(watch, collect);
  watch.close();
}

/** Browsers and Workers let nobody collect garbage. */
async function collector(): Promise<(() => void) | undefined> {
  const bun = (globalThis as { Bun?: { gc(now: boolean): void } }).Bun;
  if (bun) return () => bun.gc(true);
  if (typeof process === "undefined" || !process.versions?.v8) return;
  const [v8, vm] = [process.getBuiltinModule("node:v8"), process.getBuiltinModule("node:vm")];
  try {
    v8.setFlagsFromString("--expose-gc");
    return vm.runInNewContext("gc") as () => void;
  } catch {
    return;
  }
}
