// Runs on each host against scripts/shapes.c and the system's own C library.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { isMainThread, Worker } from "node:worker_threads";
import { cachedBinding, openService } from "@anizoptera/pantala/binding";
import {
  addressOf,
  cCallback,
  cFunctionAt,
  cLibrary,
  copyMemory,
  struct,
  viewMemory,
} from "@anizoptera/pantala/c";
import { atTheEnd } from "./deepest.mts";
import { until } from "./until.mts";

// A host can end quietly while something is still awaited. Only the last line clears this.
process.exitCode = 1;

// The copies are for threads that end. A library this thread holds open stays loaded anyway.
const [file, forWorker, forLater] = process.argv.slice(2);
assert(file && forWorker && forLater);
const platform: string = process.platform;
const host =
  "Deno" in globalThis ? "deno" : typeof process.versions.bun === "string" ? "bun" : "node";
async function open<T extends object>(binding: Parameters<typeof openService<T>>[0]) {
  const opened = await openService(binding);
  if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
  return opened.value;
}

const tidyUp = { args: [], returns: "bool" } as const;
if (!isMainThread) {
  const ending = await open(cLibrary(forWorker, { tidy_up_later: tidyUp }));
  assert(ending.tidy_up_later());
  ending.close();
  process.exit(0);
}
const ended = await new Promise<number>((resolve, reject) => {
  const worker = new Worker(new URL(import.meta.url), { argv: process.argv.slice(2) });
  worker.on("error", reject);
  worker.on("exit", resolve);
});
assert.equal(ended, 0);
const away = await open(cLibrary(forLater, { tidy_up_later: { ...tidyUp, later: true } }));
assert(await away.tidy_up_later());
away.close();

const pointFields = { x: "f64", y: "i32" } as const;
const Point = struct(pointFields);
Reflect.set(pointFields, "y", "u32");
const Mark = struct({ id: "i32", weight: ["f32", 3] });
const tail = ["u16", 3] as const;
const Nested = struct({ tag: "u8", at: Point, tail, next: "pointer" });
Reflect.set(tail, 1, 1);

// Revoke caller-owned descriptions before open. A late read could change
// the argument ABI or release a retained callback while C still owns it.
const parameters = Proxy.revocable(["i32", "cstring"] as const, {});
const listener = Proxy.revocable({ callback: ["u32"], returns: "void", keep: true } as const, {});
let readArgs = false;
const declarations = {
  counter: { data: "i32" },
  slot: { data: "pointer" },
  nothing: { data: "pointer" },
  origin: { data: Point },
  grid: { data: [["u16", 2], 2] },
  other: { data: "address" },
  bump: { args: [], returns: "void" },
  echo_i8: { args: ["i8"], returns: "i8" },
  echo_u32: { args: ["u32"], returns: "u32" },
  echo_i64: { args: ["i64"], returns: "i64" },
  echo_u64: { args: ["u64"], returns: "u64" },
  echo_f32: { args: ["f32"], returns: "f32" },
  invert: { args: ["bool"], returns: "bool" },
  echo_pointer: { args: ["pointer"], returns: "pointer" },
  mixed: { args: ["i8", "f64", "u16", "f32"], returns: "f64" },
  sum: { args: ["bytes+usize"], returns: "u64" },
  fill: { args: ["bytes+u32", "u8"], returns: "void" },
  two_buffers: { args: ["bytes+usize", "bytes+usize"], returns: "i64" },
  buffer_between: { args: ["i32", "bytes+usize", "i32"], returns: "i64" },
  buffer_last: { args: ["i32", "i32", "bytes+usize"], returns: "i64" },
  five_places: { args: ["i32", "bytes+usize", "bytes+usize"], returns: "i64" },
  broken_text: { args: [], returns: "cstring" },
  text_length: { args: ["cstring"], returns: "usize" },
  greeting: { args: ["bool"], returns: "cstring" },
  nested_layout: { data: ["usize", 5] },
  each: {
    get args() {
      assert(!readArgs, "C binding read the argument declaration twice");
      readArgs = true;
      return [{ callback: parameters.proxy, returns: "i32", failure: -1 }, "i32"] as const;
    },
    returns: "i32",
  },
  get_negate: { args: [], returns: "pointer" },
  listen: { args: [listener.proxy], returns: "void" },
  unlisten: { args: [], returns: "void" },
  notify: { args: ["u32"], returns: "void" },
  get_notify: { args: [], returns: "pointer" },
  get_listener: { args: [], returns: "pointer" },
  mark_js_thread: { args: [], returns: "void" },
  gather: { args: ["cstring", "...", "i32", "i64"], returns: "i64", later: true },
  release_fill: { args: [], returns: "bool" },
  hold_fill: { args: [], returns: "void" },
  slow_fill: { args: ["bytes+usize", "u8"], returns: "i32", later: true },
  gatherText: {
    symbol: "gather",
    args: ["cstring", "...", "cstring"],
    returns: "i64",
    later: true,
  },
} as const;
const binding = cLibrary(file, declarations);
Reflect.set(declarations.grid.data[0], 1, 1);
parameters.revoke();
listener.revoke();
const c = await open(binding);

// Calls take one way until somebody makes a callback and another one afterwards, and a library that
// stays open gives its functions to the caller without anything around them.
const staying = cachedBinding(binding)();
assert(staying.ok);
function plainCalls() {
  const [a, b] = [new Uint8Array([3, 0]), new Uint8Array([4, 0, 0, 0, 0])];
  for (const plain of [c, staying.ok ? staying.value : c]) {
    assert.equal(plain.mark_js_thread(), undefined);
    assert.equal(plain.echo_i8(-7), -7);
    assert.equal(plain.sum(a), 3n);
    assert.equal(plain.fill(b.slice(), 1), undefined);
    assert.equal(plain.mixed(-1, 0.25, 65_535, 0.5), 65_534.75);
    assert.equal(plain.two_buffers(a, b), 3245n);
    assert.equal(plain.buffer_between(1, a, 5), 1325n);
    assert.equal(plain.buffer_last(1, 2, b), 1245n);
    assert.equal(plain.five_places(1, a, b), 13_245n);
    assert.equal(plain.greeting(true), "héllo");
    const unfit = { name: "TypeError", effect: "none" };
    assert.throws(() => plain.buffer_last(1, 2.5, b), unfit);
    for (const call of [plain.mark_js_thread, plain.echo_i8, plain.sum, plain.fill, plain.mixed])
      assert.throws(() => (call as (...args: unknown[]) => unknown)(1, 2, 3, 4, 5), unfit);
    // Hosts differ on text that is not UTF-8. One that refuses it does so after C ran.
    try {
      assert.equal(typeof plain.broken_text(), "string");
    } catch (error) {
      assert.equal(Reflect.get(error as Error, "effect"), "uncertain");
    }
  }
}
plainCalls();

// Exact values, and a refusal before C sees one that does not fit.
assert.equal(c.echo_i8(-128), -128);
assert.equal(c.echo_u32(2 ** 32 - 1), 2 ** 32 - 1);
assert.equal(c.echo_i64(-(2n ** 63n)), -(2n ** 63n));
assert.equal(c.echo_u64(2n ** 64n - 1n), 2n ** 64n - 1n);
assert.equal(c.echo_u64(5), 5n);
assert.equal(c.echo_f32(0.5), 0.5);
assert.deepEqual([c.invert(true), c.invert(false)], [false, true]);
assert.deepEqual([c.echo_pointer(null), c.echo_pointer(16n)], [null, 16n]);
assert.equal(c.mixed(-1, 0.25, 65_535, 0.5), 65_534.75);
const unfit = { name: "TypeError", effect: "none" };
for (const wrong of [128, 1.5, NaN]) assert.throws(() => c.echo_i8(wrong), unfit);
assert.throws(() => c.echo_u64(-1), unfit);
// @ts-expect-error a string is no number
assert.throws(() => c.echo_u32("1"), unfit);
// @ts-expect-error there is one argument
assert.throws(() => c.echo_u32(1, 2), unfit);

// One view gives C both the address and the length.
const bytes = new Uint8Array(10).subarray(2, 6);
c.fill(bytes, 3);
assert.deepEqual([...new Uint8Array(bytes.buffer)], [0, 0, 3, 3, 3, 3, 0, 0, 0, 0]);
assert.equal(c.sum(bytes), 12n);
// A caller can shadow length without shortening the view that supplies the pointer.
assert.equal(c.sum(Object.defineProperty(new Uint8Array([3, 5]), "length", { value: 1 })), 8n);
assert.deepEqual([c.sum(new Uint8Array()), c.sum(null)], [0n, 0n]);
// A view is measured when it is passed, whatever became of its buffer. C writes into the same memory.
// Both are newer than the library this client compiles against, or missing from it.
const growing: ArrayBuffer & { resize(size: number): void } = Reflect.construct(ArrayBuffer, [
  2,
  { maxByteLength: 100_000 },
]);
const { Memory } = Reflect.get(globalThis, "WebAssembly") as {
  Memory: new (size: object) => { buffer: ArrayBuffer; grow(pages: number): void };
};
const following = new Uint8Array(growing);
const { fill } = c;
for (const size of [2, 100_000, 1]) {
  growing.resize(size);
  fill(following, 1);
  assert.equal(c.sum(following), BigInt(size));
}
const memory = new Memory({ initial: 1, maximum: 2 });
const old = new Uint8Array(memory.buffer, 65_535);
fill(old, 9);
memory.grow(1);
assert.equal(c.sum(new Uint8Array(memory.buffer, 65_535, 1)), 9n);
const shared = new Uint8Array(new SharedArrayBuffer(3));
fill(shared, 5);
assert.deepEqual([...shared], [5, 5, 5]);
// What the caller gave away looks empty. It must neither pass for that nor show C where it was.
const given = Uint8Array.of(1, 2);
structuredClone(given.buffer, { transfer: [given.buffer] });
for (const gone of [given, old]) assert.throws(() => c.sum(gone), unfit);
assert(Object.is(c.echo_f32(-0), -0) && Object.is(c.mixed(0, -0, 0, 0), 0));
assert.deepEqual([c.text_length("é"), c.text_length(""), c.text_length(null)], [2n, 0n, 99n]);
assert.throws(() => c.text_length("a\0b"), unfit);
assert.deepEqual([c.greeting(true), c.greeting(false)], ["héllo", null]);

// Exported data is read when asked, never remembered from opening.
const slot = c.slot();
assert(slot && c.counter() === 7 && c.nothing() === null);
assert.deepEqual(c.origin(), { x: 1.5, y: 2 });
assert.deepEqual(c.grid(), [
  [1, 2],
  [3, 4],
]);
c.bump();
assert.equal(c.counter(), 8);
assert.equal(c.slot(), c.other());
const live = viewMemory(slot, 4);
const copy = copyMemory(slot, 4);
c.bump();
assert.deepEqual([live[0], copy[0]], [9, 8]);
live[0] = 40;
assert.equal(c.counter(), 40);

// A JS round trip can agree on the wrong layout. Ask the C compiler.
const offsets = Nested.offsets;
assert.deepEqual(c.nested_layout().map(Number), [
  Nested.size,
  offsets.tag,
  offsets.at,
  offsets.tail,
  offsets.next,
]);
const keepAlive = new Uint8Array([1]);
const nested = { tag: 1, at: { x: 1, y: -2 }, tail: [1, 2, 3], next: addressOf(keepAlive) };
const reused = Nested.write(nested);
const sparse = nested.tail.slice(0, 1);
sparse[2] = 3;
assert.throws(() => Nested.write({ ...nested, tail: sparse }, reused), TypeError);
const named = struct({ ["__proto__"]: "u8" });
assert.deepEqual(named.read(Uint8Array.of(42)), { ["__proto__"]: 42 });
// The allocation has room in both directions. Only the view forbids access.
const storage = new Uint8Array(Point.size + 2).fill(42);
const loan = storage.subarray(1, -1);
Object.defineProperty(loan, "byteLength", { value: storage.length });
for (const at of [-1, 1]) {
  assert.throws(() => Point.write(nested.at, loan, at), RangeError);
  assert.throws(() => Point.read(new DataView(storage.buffer, 1, Point.size), at), RangeError);
}
assert(storage.every((byte) => byte === 42));
assert.deepEqual(Point.read(Point.write(nested.at, loan)), nested.at);
// @ts-expect-error a field is missing
assert.throws(() => Point.write({ x: 1 }), TypeError);

// A function runs inside the call. What it throws comes back and C sees the declared failure.
const seen: unknown[] = [];
assert.equal(
  c.each((i, text) => {
    seen.push(text);
    return i === 1 ? c.echo_i8(5) : i;
  }, 3),
  7,
);
assert.deepEqual(seen, ["item", "item", "item"]);
let calls = 0;
assert.throws(
  () =>
    c.each(() => {
      calls++;
      throw new RangeError("mine");
    }, 3),
  (error: Error & { effect?: string }) =>
    error.cause instanceof RangeError && error.effect === "uncertain",
);
assert.equal(calls, 1);
// @ts-expect-error C waits for a number
assert.throws(() => c.each(async () => 1, 1), /threw/);
// A program that goes too deep ends inside this call, its deepest place. Node would end the process
// where it cannot enter the callback, so the call refuses before.
{
  const usual = c.each(() => 1, 3);
  let wrong: unknown;
  atTheEnd(() => {
    let answer = usual;
    try {
      answer = c.each(() => 1, 3);
    } finally {
      if (answer !== usual) wrong = answer;
    }
  });
  assert.equal(wrong, undefined);
}

const heard: number[] = [];
c.listen((value) => heard.push(value));
c.notify(1);
c.notify(2);
c.unlisten();
assert.deepEqual(heard, [1, 2]);

const notifyAt = cFunctionAt(c.get_notify()!, ["u32"], "void");
const failure = new Error("listener");
const receive = (value: number) => {
  if (value === 3) throw failure;
  assert.throws(() => notifyAt(3), { cause: failure, effect: "uncertain" });
  heard.push(value);
};
c.listen(receive);
const original = c.get_listener();
c.listen(receive);
assert.notEqual(c.get_listener(), original);
assert.throws(() => c.notify(3), { cause: failure, effect: "uncertain" });
c.notify(4);
c.unlisten();
assert.deepEqual(heard, [1, 2, 4]);

// A tick before native entry proves nothing. Only JS can release the waiting worker.
c.mark_js_thread();
const direct = await open(
  cLibrary(file, {
    slow_fill: { args: ["bytes+usize", "u8"], returns: "i32" },
  }),
);
assert.equal(direct.slow_fill(new Uint8Array(1), 1), -1);
direct.close();
assert.equal(c.release_fill(), false);
const [first, second] = [new Uint8Array(3), new Uint8Array(100_000)];
const filling = Promise.all([c.slow_fill(first, 1), c.slow_fill(second, 2)]);
let looks = 0;
for (let delay = 1; !c.release_fill(); delay = Math.min(2 * delay, 64)) {
  assert(looks++ < 1000, "Freeze waiting for C worker entry");
  const pending = await Promise.race([
    filling.then(() => false),
    new Promise((done) => setTimeout(() => done(true), delay)),
  ]);
  assert(pending, "A fill settled before JS released the worker");
}
assert.deepEqual(await filling, [3, 100_000]);
assert(first.every((b) => b === 1) && second.every((b) => b === 2));

// Closing refuses new calls. C still owns the buffer of the running one, which ends as promised.
c.hold_fill();
const closing = await open(
  cLibrary(file, { slow_fill: { args: ["bytes+usize", "u8"], returns: "i32", later: true } }),
);
const lastly = new Uint8Array(5);
const unfinished = closing.slow_fill(lastly, 3);
closing.close();
assert.throws(() => closing.slow_fill(lastly, 4), { effect: "none" });
await until("C entered the fill", () => c.release_fill());
assert.equal(await unfinished, 5);
assert.deepEqual([...lastly], [3, 3, 3, 3, 3]);

// The extra arguments of a variadic function, fewer and more than any register set holds.
const extra = ["cstring", "...", "i32", "u32", "i64", "cstring", "bytes"] as const;
// Windows on ARM passes the floats of such a call as integers, so there the caller hands over their
// bits. A float would move every later argument.
const softFloats = process.platform === "win32" && process.arch === "arm64";
const double = (softFloats ? "u64" : "f64") as "f64";
const asDouble = (value: number) =>
  (softFloats ? new BigUint64Array(Float64Array.of(value).buffer)[0] : value) as number;
const variadic = await open(
  cLibrary(file, {
    gather: { args: extra, returns: "i64" },
    gather_late: {
      args: [
        ...(["i32", "i32", "i32", "i32", "i32", "i32", "i32", "i32", double, "i32"] as const),
        ...extra,
        ...(["i32", "i32", "i32", "i32", "i32", "i32"] as const),
      ],
      returns: "i64",
    },
  }),
);
const place = new Uint8Array(1);
assert.equal(
  variadic.gather("iulsw", -5, 4_000_000_000, -(2n ** 40n), "four", place),
  -(2n ** 40n) + 3_999_999_999n,
);
assert.equal(place[0], 5);
assert.equal(
  variadic.gather_late(
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    asDouble(9.5),
    10,
    "iulswiiiiii",
    -5,
    7,
    100n,
    "four",
    place,
    1,
    2,
    3,
    4,
    5,
    -6,
  ),
  55n + 106n + 9n,
);
// Same worker and symbol, different argument registers. Neither alias may replace the other.
assert.equal(await c.gather("il", -5, 7n), 2n);
assert.equal(await c.gatherText("s", "four"), 4n);
for (const wrong of ["f64", "f32", Point] as const)
  assert.throws(
    () => cLibrary(file, { gather: { args: ["cstring", "...", wrong], returns: "i64" } }),
    /no struct/,
  );
if (softFloats)
  assert.throws(
    () => cLibrary(file, { gather: { args: ["f64", "cstring", "..."], returns: "i64" } }),
    /no f32 or f64/,
  );
// @ts-expect-error The marker itself takes no argument.
assert.throws(() => variadic.gather("", null, 1, 2, 3n, "", null), /takes 6/);
variadic.close();

const address = c.get_negate();
assert(address);
assert.equal(cFunctionAt(address, ["i32"], "i32")(5), -5);
assert.throws(() => cFunctionAt(address, ["i32"], "i32")(0.5), unfit);
if (host === "node") {
  assert.throws(() => cLibrary(file, { twice: { args: [Point], returns: Point } }), /by value/);
  // Node would run it on the wrong thread, so C never gets it.
  const strangers = await open(
    cLibrary(file, {
      listen: {
        args: [{ callback: ["u32"], returns: "void", keep: true, anyThread: true }],
        returns: "void",
      },
    }),
  );
  assert.throws(() => strangers.listen(() => {}), /only on the thread that made it/);
  strangers.close();
} else {
  const s = await open(
    cLibrary(file, {
      twice: { args: [Point], returns: Point },
      step: { args: [Nested, "u16"], returns: Nested },
      weigh: { args: ["i32", "f64", Mark, "u8", Point], returns: Mark },
    }),
  );
  assert.deepEqual(s.twice({ x: 1.5, y: 21 }), { x: 3, y: 42 });
  assert.deepEqual(s.weigh(1, 2, { id: 10, weight: [0, 1, 2] }, 3, { x: 0.5, y: 4 }), {
    id: 18,
    weight: [0.5, 1, 4],
  });
  // An engine may store whole numbers as fractions, and Bun then passed 0 for each of them.
  const stored = new Float64Array([1, 2, 3, 2 ** 32 - 1]);
  assert.equal(
    s.weigh(stored[0]!, stored[1]!, { id: 10, weight: [0, 1, 2] }, stored[2]!, { x: 0.5, y: 4 }).id,
    18,
  );
  const stack = await openService(
    cLibrary(file, {
      crowded: { args: ["i64", "i64", "i64", "i64", "i64", "i64", Point], returns: "f64" },
    }),
  );
  if (stack.ok) {
    assert.equal(stack.value.crowded(1, 2, 3, 4, 5, 6, { x: 0.5, y: 7 }), 28.5);
    stack.value.close();
  } else assert.match(String(stack.error.causes[0]), /Pass a pointer/);
  assert.deepEqual(s.step(nested, 7), {
    ...nested,
    tag: 2,
    at: { x: 2, y: -4 },
    tail: [1, 2, 10],
  });
  s.close();
  const notifications = cLibrary(file, {
    listen: {
      args: [{ callback: ["u32"], returns: "void", keep: true, anyThread: true }],
      returns: "void",
    },
    notify_from_thread: { args: ["u32"], returns: "i32", later: true },
  });
  const threads = await open(notifications);
  const told = new Promise<number>((resolve) =>
    threads.listen((value) => {
      threads.close();
      resolve(value);
    }),
  );
  assert.equal(await threads.notify_from_thread(77), 0);
  assert.equal(await told, 77);
  c.unlisten();
  assert.throws(() => threads.listen(() => {}), { effect: "none" });

  // Closing can suppress delivery. C must still finish the accepted call and join its thread.
  {
    const leaving = await open(notifications);
    let delivered = false;
    leaving.listen((value) => {
      assert.equal(value, 78);
      assert.equal(delivered, false);
      delivered = true;
    });
    const sent = leaving.notify_from_thread(78);
    leaving.close();
    assert.equal(await sent, 0);
    c.unlisten();
  }
}

// Where Bun may not compile, only structs by value are lost, and that shows while opening. The
// library itself has started by then, so nobody may claim that nothing happened.
if (host === "bun") {
  const ffi: { cc: unknown } = createRequire(import.meta.url)("bun:ffi");
  const { cc } = ffi;
  const denied = Error("compiling is forbidden");
  ffi.cc = () => {
    throw denied;
  };
  try {
    const refused = await openService(cLibrary(file, { twice: { args: [Point], returns: Point } }));
    assert(!refused.ok && refused.error.effect === "uncertain");
    assert.equal(refused.error.causes[0], denied);
    const plain = await open(cLibrary(file, { echo_i8: { args: ["i8"], returns: "i8" } }));
    assert.equal(plain.echo_i8(-3), -3);
    plain.close();
  } finally {
    ffi.cc = cc;
  }
}

// The system finds its own library by name.
const libc = await open(
  cLibrary({ darwin: "libSystem.B.dylib", win32: "msvcrt.dll" }[platform] ?? "libc.so.6", {
    strlen: { args: ["cstring"], returns: "usize" },
    strdup: {
      symbol: platform === "win32" ? "_strdup" : "strdup",
      args: ["cstring"],
      returns: "pointer",
    },
    lengthAt: { symbol: "strlen", args: ["pointer"], returns: "usize" },
    free: { args: ["pointer"], returns: "void" },
    qsort: {
      args: [
        "bytes",
        "usize",
        "usize",
        { callback: ["pointer", "pointer"], returns: "i32", failure: 0 },
      ],
      returns: "void",
    },
  }),
);
assert.equal(libc.strlen("four"), 4n);
// On Bun a small array moves when something first asks for its buffer, here during the call.
const order = new Uint8Array([3, 1, 2]);
libc.qsort(order, 3, 1, (a, b) => {
  order.buffer.slice(0);
  return (copyMemory(a!, 1)[0] ?? 0) - (copyMemory(b!, 1)[0] ?? 0);
});
assert.deepEqual([...order], [1, 2, 3]);
// Text that the caller has to free keeps its address, which a returned `cstring` would lose.
const owned = libc.strdup("mine ü");
const ownedText = new TextDecoder().decode(copyMemory(owned!, Number(libc.lengthAt(owned!))));
libc.free(owned!);
assert.equal(ownedText, "mine ü");
libc.close();

// Each member of a union is a struct over the same bytes.
const Whole = struct({ whole: "i64" });
const Part = struct({ part: "f64" });
const Counted = struct({ count: "usize" });
const unions = await open(
  cLibrary(file, {
    halve: { args: ["bytes", "i32"], returns: "void" },
    append: { args: ["bytes", "i32"], returns: "void" },
  }),
);
const value = Whole.write({ whole: 10n });
unions.halve(value, 1);
assert.deepEqual(Whole.read(value), { whole: 5n });
Part.write({ part: 3 }, value);
unions.halve(value, 0);
assert.deepEqual(Part.read(value), { part: 1.5 });
// An array behind a struct is the rest of the buffer.
const list = Counted.write({ count: 0n }, new Uint8Array(8 + 4 * 4));
for (const number of [7, -8]) unions.append(list, number);
assert.deepEqual(Counted.read(list), { count: 2n });
assert.deepEqual([...new Int32Array(list.buffer, 8, 2)], [7, -8]);
unions.close();

// Inherited names must neither select a worker nor disappear on the way to it.
const renamed = await open(
  cLibrary(file, {
    gather: { args: ["cstring", "...", "i32"], returns: "i64" },
    toString: { symbol: "gather", args: ["cstring", "...", "cstring"], returns: "i64" },
    ["__proto__"]: {
      symbol: "gather",
      args: ["cstring", "...", "i64"],
      returns: "i64",
      later: true,
    },
    start: { symbol: "origin", data: Point },
  }),
);
assert.equal(renamed.gather("i", -5), -5n);
assert.equal(renamed.toString("s", "four"), 4n);
assert.equal(await renamed.__proto__("l", 2n ** 40n), 2n ** 40n);
assert.deepEqual(renamed.start(), { x: 1.5, y: 2 });
renamed.close();
assert.throws(() => cLibrary(file, { close: { args: [], returns: "void" } }), /symbol: "close"/);
const lost = { found: { symbol: "absent", args: [], returns: "void" } } as const;
assert(!(await openService(cLibrary(file, lost))).ok);

// macOS names its library by a path that leads to no file. The path of an open file is an answer that
// only arrives where C looks for the extra argument.
if (process.platform === "darwin") {
  const apple = await open(
    cLibrary("/usr/lib/libSystem.B.dylib", {
      open: { args: ["cstring", "i32", "..."], returns: "i32" },
      closeFile: { symbol: "close", args: ["i32"], returns: "i32" },
      fcntl: { args: ["i32", "i32", "...", "bytes"], returns: "i32" },
    }),
  );
  const path = new Uint8Array(1024);
  const fd = apple.open("/dev/null", 0);
  assert(fd >= 0);
  assert.equal(apple.fcntl(fd, 50, path), 0);
  assert.equal(apple.closeFile(fd), 0);
  apple.close();
  assert.equal(new TextDecoder().decode(path.subarray(0, 9)), "/dev/null");
}

// C fills arrays of any type, such as the two numbers of a new pipe or a window size.
{
  const pixels = await open(
    cLibrary(file, { fill: { args: ["bytes", "u32", "u8"], returns: "void" } }),
  );
  const { fill: paint } = pixels;
  const wide = new Uint16Array(6).subarray(1, 3);
  paint(wide, 4, 1);
  assert.deepEqual([...new Uint16Array(wide.buffer)], [0, 257, 257, 0, 0, 0]);
  const whole = new ArrayBuffer(3);
  paint(whole, 3, 2);
  paint(new DataView(whole, 1), 1, 5);
  assert.deepEqual([...new Uint8Array(whole)], [2, 5, 2]);
  // @ts-expect-error a list is no memory
  assert.throws(() => paint([1], 1, 1), unfit);
  // C may count elements here. Counting bytes would then send it past the end.
  // @ts-expect-error declare the length instead
  assert.throws(() => c.fill(wide, 1), unfit);
  pixels.close();
}
assert.equal(c.echo_i8(-0), 0);

// Text and buffers inside a struct. Only the struct keeps them alive until C reads them.
{
  const Entry = struct({ name: "cstring", names: ["cstring", 3], data: "bytes" });
  const written = Entry.write({ name: "ü", names: ["a", null, "c"], data: Uint16Array.of(258) });
  const used = Array.from({ length: 200_000 }, (_, i) => new Uint8Array([i, 88, 88]));
  assert.equal(used.length, 200_000);
  await new Promise((resolve) => setTimeout(resolve, 1));
  const back = Entry.read(written);
  assert.deepEqual([back.name, back.names], ["ü", ["a", null, "c"]]);
  assert.deepEqual([...copyMemory(back.data!, 2)], [2, 1]);
  Entry.write({ name: null, names: ["", null, null], data: null }, written);
  assert.deepEqual(Entry.read(written), { name: null, names: ["", null, null], data: null });
  const plain = { name: null, names: [null, null, null], data: null };
  // An array can carry a length of its own. It must not turn into no address.
  const mislabelled = Object.defineProperty(new Uint8Array([7]), "length", { value: 0 });
  const kept = Entry.read(Entry.write({ ...plain, data: mislabelled }));
  assert.deepEqual([...copyMemory(kept.data!, 1)], [7]);
  assert.throws(() => Entry.write({ ...plain, name: "a\0b" }), TypeError);
}

// Null takes a listener away again.
c.listen(() => {});
assert(c.get_listener());
c.listen(null);
assert.equal(c.get_listener(), null);

// A callback with its own address: the same one for adding and removing, inside a struct, and gone
// before the library is.
{
  const by = await open(cLibrary(file, { listen: { args: ["pointer"], returns: "void" } }));
  const Table = struct({ run: "pointer" });
  const told: number[] = [];
  const own = cCallback({ callback: ["u32"], returns: "void" }, (heardOwn) => {
    told.push(heardOwn);
    // C is still inside this function when it gives itself up.
    if (heardOwn === 2) own.close();
  });
  by.listen(Table.read(Table.write({ run: own.address })).run);
  assert.equal(c.get_listener(), own.address);
  c.notify(1);
  c.notify(2);
  c.notify(3);
  assert.deepEqual(told, [1, 2]);
  const mine = Error("mine");
  const fails = cCallback({ callback: ["u32"], returns: "void" }, () => {
    throw mine;
  });
  by.listen(fails.address);
  assert.throws(() => c.notify(4), { cause: mine, effect: "uncertain" });
  by.listen(null);
  fails.close();
  fails.close();
  by.close();
}

// The runtime can change errno between two calls, so one call has to give both.
const failing = { symbol: "close", args: ["i32"], returns: "i32", errno: true } as const;
const opening = {
  symbol: "open",
  args: ["cstring", "i32", "..."],
  returns: "i32",
  errno: true,
} as const;
const system = process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6";
if (host === "bun") {
  const echo = await open(
    cLibrary(file, { echo_u32: { args: ["u32"], returns: "u32", errno: true } }),
  );
  for (const stored of new Float64Array([7, 2 ** 32 - 1]))
    assert.deepEqual(echo.echo_u32(stored), { value: stored, errno: 0 });
  echo.close();
  // The error code of Windows belongs to its system calls. Something may read it in between.
  if (platform === "win32") {
    const release = { symbol: "CloseHandle", args: ["pointer"], returns: "i32" } as const;
    const kernel = await open(
      cLibrary("kernel32.dll", {
        closeHandle: { ...release, errno: true },
        openEvent: {
          symbol: "CreateEventW",
          args: ["pointer", "i32", "i32", "pointer"],
          returns: "pointer",
        },
      }),
    );
    for (let i = 0; i < 20_000; i++)
      assert.deepEqual(kernel.closeHandle(0x7ffffff0n), { value: 0, errno: 6 });
    assert.deepEqual(kernel.closeHandle(kernel.openEvent(null, 0, 0, null)), {
      value: 1,
      errno: 0,
    });
    kernel.close();
  }
}
if (host === "bun" && platform !== "win32") {
  const reporting = await open(cLibrary(system, { closeFile: failing, openFile: opening }));
  for (let i = 0; i < 20_000; i++) {
    assert.deepEqual(reporting.closeFile(-1), { value: -1, errno: 9 });
    const none = reporting.openFile("/no such file", 0);
    assert.deepEqual(none, { value: -1, errno: 2 });
  }
  const real = reporting.openFile("/dev/null", 0);
  assert.equal(real.errno, 0);
  assert.deepEqual(reporting.closeFile(real.value), { value: 0, errno: 0 });
  reporting.close();
} else if (host !== "bun")
  assert.throws(() => cLibrary(system, { closeFile: failing }), /Rust function/);

plainCalls();

// A missing symbol fails while opening, and a closed library answers nothing.
const missing = await openService(cLibrary(file, { absent: { args: [], returns: "void" } }));
assert(!missing.ok);
const absent = await openService(cLibrary(file, { absent: { data: "i32" } }));
assert(!absent.ok);
c.close();
assert.throws(() => c.counter());

if (host === "deno") {
  const s = await open(cLibrary(file, { twice: { args: [Point], returns: Point } }));
  const point = {
    get x() {
      Reflect.get(globalThis, "Deno").permissions.revokeSync({ name: "ffi" });
      return 2;
    },
    y: 1,
  };
  assert.throws(() => s.twice(point), { effect: "none" });
  s.close();
}

process.exitCode = 0;
