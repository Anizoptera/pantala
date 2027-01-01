// macOS examines a new library before its first use, for longer than several frames. The caller must
// stay responsive meanwhile, and only its own thread may run the library's initializers.
import assert from "node:assert/strict";
import { cachedBinding, openService } from "@anizoptera/pantala/binding";
import { cLibrary } from "@anizoptera/pantala/c";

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

// Waiting here would be one stall as long as the opening. A busy machine makes many shorter ones.
let stall = 0;
let stalledAt = 0;
let last = performance.now();
const start = last;
function judge(now: number) {
  if (now - last <= stall) return;
  stall = now - last;
  stalledAt = last - start;
}
const timer = setInterval(() => {
  const now = performance.now();
  judge(now);
  last = now;
}, 1);
const result = await openService(shapes(opened));
const total = performance.now() - start;
judge(performance.now());
clearInterval(timer);
assert(result.ok);
assert(result.value.started_here(), "Another thread ran the initializer, or it ran twice");
result.value.close();

// Only macOS examines a file, and not on every machine. A slow open elsewhere proves nothing.
if (process.platform === "darwin" && blocked > 50) {
  const numbers = `${stall} of ${total} ms, from ${stalledAt} on, and ${blocked} without help`;
  assert(stall < total / 2, "The caller was stuck for " + numbers);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 5);
  const left = await openService(shapes(withdrawn), stop.signal);
  assert(!left.ok && left.error.kind === "cancelled" && left.error.effect === "none");
}
process.exitCode = 0;
