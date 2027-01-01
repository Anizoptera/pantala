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
    // WebKit of 2024 finds none of them by the name `Surrogate`.
    const signs = Array.from(String.fromCharCode(...units));
    texts.push(signs.map((sign) => (/^[\ud800-\udfff]$/.test(sign) ? "?" : sign)).join(""));
  }
  return { numbers, texts };
}

/** Functions that take only numbers and booleans. Each value crosses alone, without JSON around it. */
async function checkSingles(service: Shapes) {
  const tally = service.tally(-3);
  const kinds = everyKind().filter(([, value]) => typeof value !== "number");
  for (const [kind, value] of [...kinds, ["missing", undefined], ["null", null], ["text", "1"]])
    for (const [way, send] of [
      ["number", service.sameNumber],
      ["byte", service.sameByte],
      ["boolean", service.sameTruth],
      ["method", (given: never) => tally.subtract(1, given)],
      ["later", tally.isAbove],
    ] as [string, (value: never) => unknown][])
      await assert.rejects(async () => send(value as never), { effect: "none" }, `${kind}, ${way}`);
  for (const wrong of [1, 0, Number.NaN])
    assert.throws(() => service.sameTruth(wrong as never), { effect: "none" });
  for (const wrong of [true, Number.NaN, Infinity, -Infinity])
    assert.throws(() => service.sameNumber(wrong as never), { effect: "none" });
  assert.deepEqual([service.sameTruth(true), service.sameTruth(false)], [true, false]);
  // @ts-expect-error one too many
  assert.throws(() => service.sameNumber(1, 2), { effect: "none", message: /takes 1 arguments/ });
  assert.equal(service.sameShort(0.1), 0.1);

  const { numbers } = drawn(2_000);
  const edges = [
    0,
    -0,
    0.5,
    127,
    128,
    255,
    256,
    2 ** 31,
    2 ** 32,
    2 ** 53,
    2 ** 63,
    2 ** 64,
    5e-324,
  ];
  const near = edges.flatMap((edge) => [edge, edge - 1, edge + 1, edge * (1 - 2 ** -53)]);
  for (const number of [...near, ...near.map((edge) => -edge), Number.MAX_VALUE, ...numbers]) {
    assert(Object.is(service.sameNumber(number), number), String(number));
    // Judge an integer without the arithmetic that converts it.
    for (const [send, least, most] of [
      [service.sameByte, 0n, 255n],
      [service.sameSigned, -(2n ** 63n), 2n ** 63n - 1n],
      [service.sameNatural, 0n, 2n ** 64n - 1n],
    ] as const) {
      const whole = Number.isInteger(number) ? BigInt(number) : undefined;
      const told = `${number} as ${least} to ${most}`;
      if (whole === undefined || whole < least || whole > most)
        assert.throws(() => send(number), { effect: "none" }, told);
      // Rust took it, but JavaScript could not tell its answer from the number beside it.
      else if (!Number.isSafeInteger(number))
        assert.throws(() => send(number), { effect: "uncertain" }, told);
      // No integer has a negative zero.
      else assert.equal(send(number), number + 0, told);
    }
  }
  assert.equal(tally.total(), -3);
  assert.deepEqual(tally.subtract(4, false), { ok: true, value: -7 });
  assert.deepEqual(tally.subtract(4, true), { ok: true, value: -4 });
  assert.deepEqual(tally.subtract(0, true), { ok: false, error: "nothing to subtract" });
  assert.deepEqual([await tally.isAbove(-4.5), await tally.isAbove(-4)], [true, false]);
  tally.close();
  assert.throws(() => tally.total(), { effect: "none", message: /closed/ });
}

export async function checkEveryValue(service: Shapes, direct: boolean) {
  await checkSingles(service);
  await checkJsonValues(service, direct);
}

type InJson = Pick<
  Shapes,
  "sameJson" | "sameBeside" | "sameLater" | "askJson" | "askJsonLater" | "oddNumber" | "readings"
>;

/** What crosses inside JSON, whichever library reads and writes it. */
export async function checkJsonValues(service: InJson, direct: boolean) {
  const bytes = new Uint8Array(1);
  const ways: Way[] = [
    ["argument", (value) => service.sameJson(value)],
    ["beside bytes", (value) => service.sameBeside(value, bytes)],
    ["later", (value) => service.sameLater(value)],
    [LATER, async (value) => answer(await service.askJsonLater(() => value))],
    ...(direct ? ([[DIRECT, (value) => answer(service.askJson(() => value))]] as Way[]) : []),
  ];
  const broken: string[] = [];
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
  // The last two are names every object inherits. A host may forbid assigning them.
  const plain = { a: [1, "b", null, true, { c: 0.5 }], "": {}, b: [], constructor: 1, toString: 2 };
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
