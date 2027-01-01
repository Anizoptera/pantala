// Runs on each host against scripts/blood-crash, built by the pinned compiler.
import assert from "node:assert/strict";
import { isMainThread, Worker } from "node:worker_threads";
import { readFileSync } from "node:fs";
import { openService, prefer } from "@anizoptera/pantala/binding";
import { bloodLibrary, bloodModule, type BloodCrash } from "@anizoptera/pantala/blood";
import {
  asking,
  checkBloodModule,
  crashed,
  declarations,
  outdated,
} from "./blood-module-client.mts";
// @ts-ignore `bloodTable` writes it there from the native library.
import { Spot } from "./crashTable.ts";

// A host can end quietly while something is still awaited. Only the last line clears this.
process.exitCode = 1;

const [file, notBlood, moduleFile] = process.argv.slice(2);
assert(file && notBlood && moduleFile);

async function open() {
  const opened = await openService(bloodLibrary(file!, declarations));
  if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
  return opened.value;
}

const first = await open();
const second = await open();
// Both return 0. Only one of them is an answer.
assert.equal(first.crash_divide(0, 3), 0);
const byZero = crashed(() => first.crash_divide(1, 0));
assert.equal(byZero.effect, "uncertain");
assert.equal(byZero.code, 2);
assert.match(byZero.message, /crash_divide.*division_by_zero/s);
// The next call on this thread is unaffected, through either opening.
assert.equal(second.crash_divide(7, 2), 3);
assert.equal(first.crash_half(5), 2.5);
assert.equal(first.half(5), 2.5);
assert.equal(first.crash_reach(Spot.write({ id: 1, at: [2, 3] })), 5);
// A changed parameter would read the wrong register. It is refused before any call of the user.
const stale = await openService(bloodLibrary(file, outdated));
assert(!stale.ok);
assert.match(String(stale.error.causes[0]), /other signatures.*crash_divide/);
assert.equal(first.crash_divide(7, 2), 3);
// A function without an answer can crash too, after changing the caller's bytes.
const bytes = new Uint8Array(4);
assert.equal(crashed(() => first.crash_fill(bytes, 7, 2)).effect, "uncertain");
assert.deepEqual([...bytes], [7, 7, 0, 0]);
first.crash_fill(bytes, 1, 99);
assert.deepEqual([...bytes], [1, 1, 1, 1]);
// Closing one opening leaves the thread usable for the other.
assert.equal(first.crash_heap(1000n), 1000n);
first.close();
crashed(() => second.crash_heap(13n));
assert.equal(second.crash_heap(5n), 5n);
second.close();
const reopened = await open();
assert.equal(reopened.crash_heap(100n), 100n);
reopened.close();

// Without the crash record a library must not open. Loading it already ran its start-up code.
const refused = await openService(bloodLibrary(notBlood, { bump: { args: [], returns: "void" } }));
assert(!refused.ok);
assert.equal(refused.error.effect, "uncertain");
// A build that renamed these functions fails in the same way, and nothing else would name the option.
assert.match(refused.error.message, /--rt-prefix/);

const half = declarations.crash_half;
// A second read could replace a checked declaration with a thread-hopping call.
let reads = 0;
const guarded = bloodLibrary(file, {
  get crash_half() {
    assert.equal(++reads, 1);
    return half;
  },
});

// Long work on another thread, which has a crash record of its own.
const later = <const F extends object>(form: F) => ({ ...form, later: true }) as const;
const { crash_divide, crash_fill, crash_heap } = declarations;
const working = await openService(
  bloodLibrary(file, {
    crash_divide,
    divide: later({ ...crash_divide, symbol: "crash_divide" }),
    paint: later({ ...crash_fill, symbol: "crash_fill" }),
    heap: later({ ...crash_heap, symbol: "crash_heap" }),
  }),
);
if (!working.ok) throw new AggregateError(working.error.causes, working.error.message);
const work = working.value;
const written = new Uint8Array(4);
// @ts-expect-error Text is no number.
const noNumber = work.divide("8", 2);
const outcomes = Promise.allSettled([
  work.divide(1, 0),
  work.heap(13n),
  work.divide(7, 2),
  work.paint(written, 7, 2),
  noNumber,
  work.heap(5n),
]);
// Neither thread sees the crash of the other, and closing waits for what was asked before it.
assert.equal(work.crash_divide(9, 3), 3);
assert.equal(crashed(() => work.crash_divide(1, 0)).code, 2);
work.close();
assert.throws(() => work.heap(5n), { effect: "none" });
const [zero, thirteen, quotient, filled, unasked, five] = await outcomes;
function lateCrash(outcome: PromiseSettledResult<unknown>) {
  assert(outcome.status === "rejected", "The crash came back as an answer.");
  return outcome.reason as BloodCrash;
}
assert.deepEqual([lateCrash(zero).code, lateCrash(zero).effect], [2, "uncertain"]);
assert.match(lateCrash(zero).message, /^divide crashed.*division_by_zero/s);
assert.equal(lateCrash(thirteen).code, 9);
assert.match(lateCrash(thirteen).message, /^heap crashed.*assertion_failed/s);
assert.deepEqual(quotient, { status: "fulfilled", value: 3 });
assert.equal(lateCrash(filled).code, 9);
assert.deepEqual([...written], [7, 7, 0, 0]);
assert.equal(lateCrash(unasked).effect, "none");
assert(!("code" in lateCrash(unasked)));
assert.deepEqual(five, { status: "fulfilled", value: 5n });
// @ts-expect-error A module has no other thread.
assert.throws(() => bloodModule(new Uint8Array(), { crash_half: later(half) }), /Worker/);

// A caller's function runs between the start of a call and its end, and can crash the library itself.
const withListener = { ...declarations, crash_ask: asking };
const listening = await openService(bloodLibrary(file, withListener));
if (!listening.ok) throw new AggregateError(listening.error.causes, listening.error.message);
const { crash_ask: ask, crash_divide: divide, crash_heap: heap } = listening.value;
assert.equal(
  ask(8, 3, (value) => value + 1),
  3,
);
const inner: BloodCrash[] = [];
function crashInside(value: number) {
  inner.push(crashed(() => heap(13n)));
  return value;
}
// The outer call reports its own end, never the crash its function already handled.
assert.equal(ask(8, 2, crashInside), 4);
assert.equal(crashed(() => ask(8, 0, crashInside)).code, 2);
assert.equal(inner.length, 2);
assert(inner.every(({ code }) => code === 9));
const thrown = new Error("the listener failed");
function failing(): never {
  throw thrown;
}
const failed = crashed(() => ask(8, 2, failing));
assert.equal(failed.effect, "uncertain");
assert.equal(failed.cause, thrown);
assert(!("code" in failed));
// Both went wrong, so the caller learns of both.
const both = crashed(() => ask(8, 0, failing));
assert.equal(both.code, 2);
assert.equal((both.cause as Error).cause, thrown);
// The record of the last crash is still there. A refused call never ran and must not show it.
// @ts-expect-error Text is no number.
const refusedCall = crashed(() => divide("8", 2));
assert.equal(refusedCall.effect, "none");
assert(!("code" in refusedCall));
listening.value.close();
// @ts-expect-error A module can only reach functions it imports.
assert.throws(() => bloodModule(new Uint8Array(), withListener), /callback/);

// The other build of the same library. It takes the same declarations and stands in for the first.
const build = readFileSync(moduleFile);
const conflict = { ...declarations, crash_half: { args: ["i32"], returns: "f64" } } as const;
assert.throws(() => bloodLibrary(file, conflict), /signature/);
assert.throws(() => bloodModule(build, conflict), /signature/);
for (const reserved of ["blood_thread_leave", "blood_free", "__blood_last_trap_ptr"]) {
  for (const forms of [{ [reserved]: half }, { half: { ...half, symbol: reserved } }]) {
    assert.throws(() => bloodLibrary(file, forms), /runtime/);
    assert.throws(() => bloodModule(build, forms), /runtime/);
  }
}
// Node types leave WebAssembly out.
const { Module, validate } = Reflect.get(globalThis, "WebAssembly");
if (validate(build)) await checkBothBuilds(file, build);
else {
  // A damaged fixture must fail on hosts that can execute its SIMD instructions.
  const vector = [1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];
  assert(!validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...vector])));
  const rejected = await openService(
    prefer(bloodModule(build, declarations), bloodLibrary(file, declarations)),
  );
  assert(!rejected.ok && rejected.error.kind === "failed" && rejected.error.effect === "none");
  assert.deepEqual(rejected.steps, [{ route: "Wasm", status: "check failed" }]);
  assert(rejected.error.causes[0] instanceof Reflect.get(globalThis, "WebAssembly").CompileError);
  // The worker repeats this client. Count its coverage separately from its host's.
  const host = "Deno" in globalThis ? "Deno" : "Bun" in globalThis ? "Bun" : "Node.js";
  const thread = isMainThread ? "main" : "worker";
  console.log(
    `Not run: ${host} ${thread} Blood Wasm execution. SIMD validation failed. Selection stopped.`,
  );
}

async function checkBothBuilds(library: string, module: Uint8Array) {
  await checkBloodModule(module);
  await checkBloodModule(new Module(module));
  const either = await openService(
    prefer(
      bloodLibrary(library + ".missing", declarations),
      bloodModule(() => module, declarations),
    ),
  );
  assert(either.ok && either.route === "Wasm");
  assert.equal(either.value.crash_heap(3n), 3n);
  either.value.close();
  // Only its bytes tell the signatures. A wrong declaration stops there before anything ran.
  const wrong = { crash_half: { args: ["i32"], returns: "f64" } } as const;
  const mismatch = bloodModule(module, wrong);
  const mistaken = await openService(mismatch);
  assert(!mistaken.ok && mistaken.error.kind === "refused" && mistaken.error.effect === "none");
  // Both signatures take JS numbers. Only the native declaration below matches its ABI.
  const recovered = await openService(prefer(mismatch, guarded));
  assert(recovered.ok && recovered.route === "FFI");
  assert.equal(recovered.value.crash_half(5), 2.5);
  recovered.value.close();
}

// A worker has its own record and ends without taking the process with it.
if (isMainThread) {
  const code = await new Promise<number>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { argv: [file, notBlood, moduleFile] });
    worker.on("error", reject);
    worker.on("exit", resolve);
  });
  assert.equal(code, 0);
}
process.exitCode = 0;
