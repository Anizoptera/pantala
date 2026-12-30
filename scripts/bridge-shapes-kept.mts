// Objects of the caller that Rust keeps. What UniFFI calls foreign traits, asked of every route.
import { strict as assert } from "node:assert";
import { until } from "./until.mts";
// @ts-ignore The import exists only there.
import type { Listener, Shapes, Shelf } from "./shapes.ts";

type Title = Parameters<Shelf["store"]>[1];
const LARGEST = 2n ** 64n - 1n;

/** State, private fields and `this` work as in any other object. */
class Titles implements Shelf {
  #titles = new Map<bigint, Title>();
  readonly greeted: string[] = [];
  readonly given: string[] = [];
  name = "novels";
  async load(id: bigint) {
    if (id === 13n) throw new Error("no luck");
    return { ok: true, value: this.#titles.get(id) ?? null } as const;
  }
  store(id: bigint, title: Title) {
    if (this.#titles.size === 2) return { ok: false, error: { full: { limit: 2 } } } as const;
    this.#titles.set(id, title);
    return { ok: true } as const;
  }
  opened(by: Parameters<Shelf["opened"]>[0]) {
    this.greeted.push(by.name());
    by.close();
  }
  label() {
    return this.name;
  }
}

/** Answers with the signal of a question that stays open, which only closing the service can end. */
export async function checkKeptObjects(service: Shapes, route: string, refused: boolean) {
  await checkShelf(service, refused);
  // Rust sends these from a thread of its own, which no module has.
  return route === "Wasm" ? undefined : checkListener(service);
}

/** Rust can ask in the middle of a call that takes only numbers. Its answer still arrives. */
export function checkClosedInside(service: Shapes & { close(): void }) {
  const titles = new Titles();
  const opened = service.openLibrary(titles);
  assert(opened.ok);
  assert.equal(opened.value.labelLength(), 6);
  titles.label = () => (service.close(), "four");
  assert.equal(opened.value.labelLength(), 4);
  assert.throws(() => opened.value.labelLength(), { effect: "none", message: /closed/ });
  assert.throws(() => service.sameNumber(1), { effect: "none", message: /closed/ });
}

async function checkShelf(service: Shapes, refused: boolean) {
  assert.equal(service.hasShelf(), false);
  assert.equal(service.hasShelf(null), false);
  const titles = new Titles();
  // One of its functions answers while Rust stands still, which needs a pointer these lack.
  if (refused)
    return assert.throws(() => service.openLibrary(titles), {
      effect: "none",
      message: /refused to let Rust call a function directly/,
    });
  checkRefusals(service, titles);

  const opened = service.openLibrary(titles);
  assert(opened.ok);
  const library = opened.value;
  assert.deepEqual(await library.rename(LARGEST, "Emma"), { ok: true, value: null });
  assert.deepEqual(await library.rename(LARGEST, "Persuasion"), {
    ok: true,
    value: { text: "Emma", cover: Uint8Array.of(1, 2, 3) },
  });
  // Its own error arrives as it is, and one that it threw in the form Rust gives it.
  assert.deepEqual(await library.rename(1n, "Sanditon"), { ok: true, value: null });
  assert.deepEqual(await library.rename(2n, "x"), { ok: false, error: { full: { limit: 2 } } });
  const broken = await library.rename(13n, "x");
  assert(!broken.ok && "broken" in broken.error);
  assert.match(broken.error.broken, /no luck/);
  assert.deepEqual(await library.welcome("robin"), { ok: true, value: undefined });
  assert.deepEqual(titles.greeted, ["robin"]);

  // Rust judges a failure here too, although its caller waits for this very call.
  assert.deepEqual(library.label(), { ok: true, value: "novels" });
  titles.name = "poems";
  assert.deepEqual(library.label(), { ok: true, value: "poems" });
  const swap = (change: Partial<Record<keyof Shelf, unknown>>) => Object.assign(titles, change);
  swap({
    label() {
      throw new Error("no label");
    },
  });
  const unlabelled = library.label();
  assert(!unlabelled.ok);
  assert.match(unlabelled.error, /no label/);
  swap({ label: async () => "late" });
  const late = library.label();
  assert(!late.ok);
  assert.match(late.error, /cannot wait for a promise/);
  // Neither side of a result. Rust would take it for a title.
  swap({ load: () => null });
  const odd = await library.rename(1n, "x");
  assert(!odd.ok && "broken" in odd.error);
  assert.match(odd.error.broken, /Shelf\.load has to return \{ ok: true/);

  // Rust takes the first answer, and the other question hears that nobody waits.
  let stopped: unknown;
  swap({
    load(id: bigint, signal: AbortSignal) {
      if (id === 2n) return { ok: true, value: null };
      signal.addEventListener("abort", () => (stopped = signal.reason));
      return new Promise(() => {});
    },
  });
  assert.deepEqual(await library.firstOfTwo(), { ok: true, value: null });
  await until("the other question was withdrawn", () => stopped !== undefined);
  assert.match(String(stopped), /no longer waits/);
  library.close();
}

function checkRefusals(service: Shapes, titles: Titles) {
  assert.equal(service.hasShelf(titles), true);
  assert.deepEqual(service.openNothing(titles, 3), { ok: false, error: "no library among 3" });
  assert.throws(() => service.openNothing(titles, 256), { effect: "none" });
  // @ts-expect-error a shelf has more functions
  assert.throws(() => service.openLibrary({ load: titles.load }), {
    effect: "none",
    message: /This Shelf has no function store/,
  });
  for (const wrong of [null, undefined, 1, "a"])
    assert.throws(() => service.openLibrary(wrong as never), {
      effect: "none",
      message: /Pass an object with the functions of Shelf to openLibrary as argument 1/,
    });
}

/** Rust tells it something while no call runs, for as long as it wants to know. */
async function checkListener(service: Shapes) {
  const heard: number[] = [];
  const listener: Listener = { heard: async (number) => (heard.push(number), number < 3) };
  const radio = service.tune(listener, 1);
  await until("it heard enough", () => !radio.isOn());
  assert.deepEqual(heard, [0, 1, 2, 3]);
  radio.close();

  let open: AbortSignal | undefined;
  const silent: Listener = { heard: (_, signal) => ((open = signal), new Promise(() => {})) };
  // Rust ends it once nobody holds it any more.
  const held = service.tune(silent, 1);
  await until("Rust asked", () => open !== undefined);
  assert(held.isOn());
  return open;
}
