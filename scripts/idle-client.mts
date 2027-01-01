// An idle service must not keep the process running. A host that waits for a signal nobody will send
// shows only as a process that never ends, so check-installed.ts watches this one's end.
import assert from "node:assert/strict";
import { nativeCalls, openService } from "@anizoptera/pantala/binding";
// @ts-ignore Generated beside the installed client.
import { textSearch } from "./textSearch.ts";
// @ts-ignore Generated beside the installed client.
import { shapes } from "./shapes.ts";

process.exitCode = 1;
const [file] = process.argv.slice(2);
assert(file);
// No timer or sibling worker may keep the host alive for this first submission.
// The getter fills the queue before the older call can start its listener.
const first = await openService(nativeCalls(file, { ...textSearch, limit: 1 }));
assert(first.ok);
const service = first.value;
let younger: Promise<Float32Array> | undefined;
const input = Object.defineProperty([1], 0, {
  get() {
    younger = service.runningTotal([2]);
    return 1;
  },
});
const older = service.runningTotal(input);
assert.deepEqual(await older, Float32Array.of(1));
assert(younger);
assert.deepEqual(await younger, Float32Array.of(2));
service.close();

const opened = await openService(nativeCalls(file, { ...textSearch, limit: undefined }));
assert(opened.ok);
// Delivering these takes longer than one turn, so the host goes on in the next one.
await Promise.all(Array.from({ length: 400 }, () => opened.value.listRowsLater(200)));
// An object that Rust keeps hears from it although no call runs, and does not keep the process either.
const kept = await openService(nativeCalls(file, shapes));
assert(kept.ok);
await new Promise<void>((resolve) => {
  const stay = setInterval(() => {}, 1000);
  const enough = () => (clearInterval(stay), resolve());
  // One that nobody holds is garbage. Then Rust drops it and sends nothing more.
  const radio = kept.value.tune(
    { heard: (number) => (number === 3 && (enough(), radio)?.isOn(), true) },
    1,
  );
});
// Without the grant nothing can wake a waiting thread any more, not even at exit.
if (process.permission?.has("ffi")) process.permission.drop("ffi");
// Left open on purpose.
process.exitCode = 0;
