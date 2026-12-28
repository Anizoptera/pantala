// macOS examines a new library before its first use, for longer than several frames. The caller must
// stay responsive meanwhile, and only its own thread may run the library's initializers.
import assert from "node:assert/strict";
import { cachedBinding, openService } from "native-boundary/binding";
import { cLibrary } from "native-boundary/c";

process.exitCode = 1;
// Three copies nobody has loaded. check-installed.ts makes each of them new to the system.
const [control, opened, withdrawn] = process.argv.slice(2);
assert(control && opened && withdrawn);
const shapes = (file: string) =>
  cLibrary(file, { started_here: { args: [], returns: "bool" } } as const);

const began = performance.now();
const direct = cachedBinding(shapes(control))();
const blocked = performance.now() - began;
assert(direct.ok && direct.value.started_here());

// Add up the short turns alone. One stall must not pass as a busy loop, however long it takes.
let responsive = 0;
let last = performance.now();
const start = last;
const timer = setInterval(() => {
  const now = performance.now();
  if (now - last < 8) responsive += now - last;
  last = now;
}, 1);
const result = await openService(shapes(opened));
const total = performance.now() - start;
clearInterval(timer);
assert(result.ok);
assert(result.value.started_here(), "Another thread ran the initializer, or it ran twice");
result.value.close();

// Only macOS examines a file, and not on every machine. A slow open elsewhere proves nothing.
if (process.platform === "darwin" && blocked > 50) {
  assert(responsive > total / 2, `Only ${responsive} of ${total} ms left to the caller`);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 5);
  const left = await openService(shapes(withdrawn), stop.signal);
  assert(!left.ok && left.error.kind === "cancelled" && left.error.effect === "none");
}
process.exitCode = 0;
