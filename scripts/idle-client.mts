// An idle service must not keep the process running. A host that waits for a signal nobody will send
// shows only as a process that never ends, so check-installed.ts watches this one's end.
import assert from "node:assert/strict";
import { nativeCalls, openService } from "native-boundary/binding";
// @ts-ignore Generated beside the installed client.
import { textSearch } from "./textSearch.ts";

process.exitCode = 1;
const [file] = process.argv.slice(2);
assert(file);
const opened = await openService(nativeCalls(file, { ...textSearch, limit: undefined }));
assert(opened.ok);
// Delivering these takes longer than one turn, so the host goes on in the next one.
await Promise.all(Array.from({ length: 400 }, () => opened.value.listRowsLater(200)));
// Without the grant nothing can wake a waiting thread any more, not even at exit.
if (process.permission?.has("ffi")) process.permission.drop("ffi");
// Left open on purpose.
process.exitCode = 0;
