// Required JSON must arrive. For additional classes discovered on the host, check for silent
// changes whenever a call accepts one. A refusal there proves no support for that class.
import { strict as assert } from "node:assert";
// @ts-ignore The import exists only there.
import type { Shapes } from "./shapes.ts";

type Way = readonly [name: string, send: (value: never) => unknown];

/** One of each class this host can make without starting anything: no window, socket or thread. */
function everyKind() {
  const kinds: [string, unknown][] = [
    ["NaN", Number.NaN],
    ["Infinity", Infinity],
    ["-Infinity", -Infinity],
    ["bigint", 1n],
    ["symbol", Symbol("a")],
    ["function", () => 1],
    ["class", Map],
    ["half a surrogate pair", "\ud800"],
    ["invalid Date", new Date(Number.NaN)],
    ["pending promise", new Promise(() => {})],
    [
      "hidden state",
      new (class {
        #a = 1;
        get a() {
          return this.#a;
        }
      })(),
    ],
    [
      "fields of a class",
      new (class {
        a = 1;
      })(),
    ],
    ["prints NaN", { toJSON: () => Number.NaN }],
    ["view with no prototype", Object.setPrototypeOf(new Uint16Array([257]), null)],
    [
      "record-like DataView",
      Object.setPrototypeOf(new DataView(new ArrayBuffer(4)), Object.prototype),
    ],
  ];
  for (const name of Object.getOwnPropertyNames(globalThis)) {
    if (!/^[A-Z]/.test(name)) continue;
    const Kind = (globalThis as Record<string, unknown>)[name];
    if (typeof Kind !== "function" || typeof Kind.prototype !== "object") continue;
    // Workers, sockets and channels are all event targets, and they keep a process alive.
    if (Kind.prototype instanceof EventTarget || Kind === FinalizationRegistry) continue;
    for (const given of [[], [["ab"]], [8], [() => {}], [new ArrayBuffer(8)], ["a:b"]])
      try {
        kinds.push([name, Reflect.construct(Kind, given)]);
        break;
      } catch {}
  }
  return kinds;
}

const NOT_DATA = Symbol("only a refusal is right");

/** What the caller meant, as the plain data Rust can hold. A value that names its own JSON means that. */
function data(value: unknown): unknown {
  // JSON.stringify drops the sign, and JavaScript calls the two equal. An integer in Rust could not
  // take it either, and Math.round gives one easily.
  if (Object.is(value, -0)) return 0;
  if (typeof value !== "object" || value === null) return value;
  if ("toJSON" in value && typeof value.toJSON === "function")
    return value.toJSON() === null ? NOT_DATA : data(value.toJSON());
  if (ArrayBuffer.isView(value)) return NOT_DATA;
  // new Number(1) and its kin mean what they wrap.
  if (typeof value.valueOf === "function" && typeof value.valueOf() !== "object")
    return value.valueOf();
  // Rust has one word for nothing.
  if (Array.isArray(value)) return Array.from(value, (item) => data(item) ?? null);
  const plain = [Object.prototype, null].includes(Object.getPrototypeOf(value));
  const shown = plain || Object.prototype.toString.call(value) === "[object Object]";
  const fields = Object.entries(value).filter(([, item]) => item !== undefined);
  // Fields of its own are the whole of a plain object. Anything else holds more than they show.
  if (!shown || (!plain && !fields.length)) return NOT_DATA;
  return Object.fromEntries(fields.map(([key, item]) => [key, data(item)]));
}
const LATER = "answer of a later callback";
const DIRECT = "answer of a callback";

const places: [string, (value: unknown) => unknown][] = [
  ["alone", (value) => value],
  ["in a field", (value) => ({ a: value, b: null, c: {} })],
  ["in a list", (value) => [1, value]],
  ["deep", (value) => ({ a: [{ b: [value] }], c: "d" })],
];

/** Rust got to see the failure and answered with it, so this call did not fail. */
class ToldByRust extends Error {}

function answer(result: { ok: true; value: unknown } | { ok: false; error: string }) {
  if (!result.ok) throw new ToldByRust(result.error);
  return result.value;
}

/** Any number and any text, the same ones on every host. */
function drawn(count: number) {
  let state = 1;
  const bits = () => (state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0);
  const memory = new DataView(new ArrayBuffer(8));
  const numbers: number[] = [];
  const texts: string[] = [];
  while (numbers.length < count) {
    memory.setUint32(0, bits());
    memory.setUint32(4, bits());
    const number = memory.getFloat64(0);
    // Every other one has a size people use. Rust may read a longer integer as an integer, and it
    // cannot come back as a number then.
    const long = Math.abs(number) > Number.MAX_SAFE_INTEGER && Math.abs(number) < 2 ** 64;
    if (Number.isFinite(number) && !long) numbers.push(number, (bits() / 2 ** 32) * 1000);
    const units = Array.from({ length: bits() % 6 }, () => bits() >>> 16);
    // Half a character is no text, and is refused elsewhere.
    texts.push(String.fromCharCode(...units).replace(/\p{Surrogate}/gu, "?"));
  }
  return { numbers, texts };
}

export async function checkEveryValue(service: Shapes, direct: boolean) {
  const bytes = new Uint8Array(1);
  const ways: Way[] = [
    ["argument", (value) => service.sameJson(value)],
    ["beside bytes", (value) => service.sameBeside(value, bytes)],
    ["later", (value) => service.sameLater(value)],
    [LATER, async (value) => answer(await service.askJsonLater(() => value))],
    ...(direct ? ([[DIRECT, (value) => answer(service.askJson(() => value))]] as Way[]) : []),
  ];
  const broken: string[] = [];
  // A later field can install a printer after a list passed validation. It must see
  // neither the internal argument list nor the encoder's checked copies.
  const previous = Object.getOwnPropertyDescriptor(Array.prototype, "toJSON");
  try {
    const received = service.sameJson({
      list: [1],
      get last() {
        const printer = { configurable: true, value: () => 99 };
        assert(Reflect.defineProperty(Array.prototype, "toJSON", printer));
        return true;
      },
    });
    assert.deepStrictEqual(received, { list: [1], last: true });
    assert.equal(service.sameJson(7), 7);
  } finally {
    if (previous) assert(Reflect.defineProperty(Array.prototype, "toJSON", previous));
    else assert(Reflect.deleteProperty(Array.prototype, "toJSON"));
  }
  for (const [way, send] of ways) {
    if (way === LATER) continue; // Rust receives this one as a callback error value.
    for (const cause of [Object.freeze(new Error("frozen")), 123]) {
      const effect = way === DIRECT ? "uncertain" : "none";
      await assert.rejects(
        async () =>
          send({
            get amount() {
              throw cause;
            },
          } as never),
        (error) =>
          error instanceof Error &&
          error.cause === cause &&
          Reflect.get(error, "effect") === effect,
        way,
      );
    }
  }
  // Comparing against the input after the call would read it again and bless a substitution.
  for (const [way, send] of ways) {
    let reads = 0;
    const observed = () => (++reads === 1 ? 17 : Number.NaN);
    for (const [given, expected] of [
      [
        {
          get amount() {
            return observed();
          },
        },
        { amount: 17 },
      ],
      [Object.defineProperty([0], 0, { get: observed }), [17]],
      [
        {
          get toJSON() {
            const value = observed();
            return () => value;
          },
        },
        17,
      ],
      [{ nested: [{ toJSON: (key: string) => key }] }, { nested: ["0"] }],
      [Object.assign([1], { toJSON: () => [2] }), [2]],
      [{ ["__proto__"]: { toJSON: () => 42 } }, { ["__proto__"]: 42 }],
    ] as const) {
      reads = 0;
      const got = await send(given as never);
      assert.deepStrictEqual(got, expected, way + " received " + JSON.stringify(got));
      assert(reads <= 1, way + " repeated a getter");
    }
  }
  // Totals hide a route that refuses an entire valid class. Name the required answers
  // independently of the discovery pass, including the documented JSON normalizations.
  const plain = { a: [1, "b", null, true, { c: 0.5 }], "": {}, b: [] };
  for (const [kind, value, expected] of [
    ["plain", plain, plain],
    ["null prototype", Object.assign(Object.create(null), { a: 1 }), { a: 1 }],
    ["missing field", { a: undefined }, {}],
    ["list with holes", Array(2), [null, null]],
    ["negative zero", -0, 0],
    ["null", null, null],
    ["false", false, false],
    ["empty text", "", ""],
  ] as const)
    for (const [place, put] of places)
      for (const [way, send] of ways)
        assert.deepStrictEqual(
          await send(put(value) as never),
          put(expected),
          `${kind} ${place}, ${way}`,
        );
  // Host inventories vary. Require a lossless conversion and a refusal
  // from the discovered constructors themselves, regardless of inventory size.
  let unboxedNumber = false;
  let refusedMap = false;
  for (const [kind, value] of everyKind())
    for (const [place, put] of places)
      for (const [way, send] of ways) {
        const given = put(value);
        // The types let neither into a field that takes any JSON. Rust would see where the bytes lie,
        // or the digits, because its JSON type cannot tell that they stand for something.
        if (
          way !== "argument" &&
          way !== "later" &&
          (typeof value === "bigint" || value instanceof Uint8Array)
        )
          continue;
        // This one waits for a promise, as it should. These never settle.
        if (given instanceof Promise && way === LATER) continue;
        let got: unknown;
        try {
          got = await send(given as never);
        } catch (error) {
          if (kind === "Map") refusedMap = true;
          // An answer is judged after Rust asked for it.
          const effect = way === DIRECT ? "uncertain" : "none";
          if (!(error instanceof ToldByRust) && (error as { effect?: string }).effect !== effect)
            broken.push(`${kind} ${place}, ${way}: not refused with effect ${effect}: ${error}`);
          continue;
        }
        try {
          assert.deepStrictEqual(got, data(given));
          if (kind === "Number") unboxedNumber = true;
        } catch {
          broken.push(`${kind} ${place}, ${way}: ${JSON.stringify(got)}`);
        }
      }
  assert.deepEqual(broken, []);
  assert(unboxedNumber, "Host discovery never delivered a boxed number as its value");
  assert(refusedMap, "Host discovery never rejected a Map that JSON would erase");
  // A value nobody chose finds what chosen ones miss: one fraction in ten needs exact parsing.
  const { numbers, texts } = drawn(4_000);
  const named = Object.fromEntries(texts.map((text) => ["_" + text, text]));
  for (const [way, send] of ways) {
    assert.deepStrictEqual(await send(numbers as never), numbers, way);
    assert.deepStrictEqual(await send(named as never), named, way);
  }

  // Rust's own numbers arrive as they are, whichever way this host and this length choose.
  const odd = [Number.NaN, Infinity, -Infinity, -0, 0.1];
  for (const [which, number] of odd.entries())
    assert.deepStrictEqual(service.oddNumber(which), number);
  for (const count of [1, 5, 200]) {
    const expected = Array.from({ length: count }, (_, which) => {
      const exact = odd[which % 5]!;
      return { exact, short: exact, maybe: which % 2 ? null : exact, pair: [exact, 1] };
    });
    // Twice, because the first answer decides how the next one crosses.
    for (let time = 0; time < 3; time++) assert.deepStrictEqual(service.readings(count), expected);
  }
}
