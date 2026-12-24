// Runs on each host against scripts/blood.c, or against scripts/crash.blood built for real.
import assert from "node:assert/strict";
import { isMainThread, Worker } from "node:worker_threads";
import { openService } from "native-boundary/binding";
import { bloodLibrary } from "native-boundary/blood";
import type { BloodCrash } from "native-boundary/blood";

// A host can end quietly while something is still awaited. Only the last line clears this.
process.exitCode = 1;

const [file, notBlood] = process.argv.slice(2);
assert(file && notBlood);
const declarations = {
  crash_divide: { args: ["i32", "i32"], returns: "i32" },
  crash_half: { args: ["f64"], returns: "f64" },
  crash_fill: { args: ["bytes+usize", "u8", "u64"], returns: "void" },
  crash_heap: { args: ["u64"], returns: "u64" },
} as const;

async function open() {
  const opened = await openService(bloodLibrary(file!, declarations));
  if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
  return opened.value;
}
function crashed(run: () => unknown): BloodCrash {
  try {
    run();
  } catch (error) {
    return error as BloodCrash;
  }
  throw new Error("The crash came back as an answer.");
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

const half = { args: ["f64"], returns: "f64" } as const;
// @ts-expect-error A call on another thread would lose the record.
assert.throws(() => bloodLibrary(file, { crash_half: { ...half, later: true } }), /Worker/);
const callback = { callback: ["i32"], returns: "void" } as const;
assert.throws(
  // @ts-expect-error A callback can enter the library again and erase the record.
  () => bloodLibrary(file, { crash_half: { args: [callback], returns: "f64" } }),
  /Worker/,
);

// A worker has its own record and ends without taking the process with it.
if (isMainThread && !("Deno" in globalThis)) {
  const code = await new Promise<number>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { argv: [file, notBlood] });
    worker.on("error", reject);
    worker.on("exit", resolve);
  });
  assert.equal(code, 0);
}
process.exitCode = 0;
