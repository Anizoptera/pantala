// Runs on each server host. Compiled code is shared here, while memory, state and failures are not.
import assert from "node:assert/strict";
import {
  cachedBinding,
  openService,
  prefer,
  shareService,
  wasmBinding,
} from "native-boundary/binding";

// A host can end quietly while something is still awaited. Only the last line clears this.
process.exitCode = 1;

// Data writes 'X' at zero, start sets an instance global from env.answer(),
// next adds another answer, fail calls answer then traps. The memory is shared.
const bytes = new Uint8Array(
  Buffer.from(
    "AGFzbQEAAAABCAJgAAF/YAAAAh0CA2VudgZhbnN3ZXIAAANlbnYGbWVtb3J5AgEBAgMEAwEAAQYGAX8BQQALBw8CBG5leHQAAgRmYWlsAAMIAQEKGwMGABAAJAALCwAjABAAaiQAIwALBgAQABoACwsHAQBBAAsBWAAdBG5hbWUBEAIABmFuc3dlcgEFc3RhcnQHBAEAAW4=",
    "base64",
  ),
);
// The same module, but start traps where it would set the global.
const trapping = bytes.slice();
{
  const start = Buffer.from(trapping).indexOf(Buffer.from([0x10, 0, 0x24, 0, 0x0b]));
  assert(start > 0);
  trapping.set([0x1a, 0], start + 2);
}
const next = { parameters: [], result: "i32" } as const;
const fail = { parameters: [], result: "void" } as const;
const makeMemory = () => new WebAssembly.Memory({ initial: 1, maximum: 2 });
const first = (memory: WebAssembly.Memory) => new Uint8Array(memory.buffer)[0];
const answering = (call: () => number) => ({ ...next, failure: -1, call });

const compileFailed = (cause: unknown) => assert(cause instanceof WebAssembly.CompileError);

// Another width under the same name is refused before the module writes its first byte.
{
  const memory = makeMemory();
  const wide = { parameters: [], result: "i64", failure: -1n, call: () => 10n } as const;
  const answer = answering(() => 10);
  for (const plan of [
    wasmBinding(bytes, { next }, { env: { memory, answer: wide } }),
    wasmBinding(bytes, { next: wide }, { env: { memory, answer } }),
  ]) {
    const refused = cachedBinding<{ next(): number | bigint }>(plan)();
    assert(!refused.ok && refused.error.kind === "refused" && refused.error.effect === "none");
  }
  // An abort event alone cannot skip the check.
  const { signal } = new AbortController();
  const plan = wasmBinding(
    bytes,
    { next: { ...next, result: "i64" } },
    { env: { memory, answer } },
  );
  const pending = openService(plan, signal);
  signal.dispatchEvent(new Event("abort"));
  const refused = await pending;
  assert(!refused.ok && refused.error.kind === "refused" && refused.error.effect === "none");
  assert.equal(first(memory), 0);
}

// Withdrawing keeps the reason of a failed compile beside the caller's own.
{
  const plan = wasmBinding(new Uint8Array(), { next });
  const stop = new AbortController();
  // A retry reads the settled promise even if the first waiter lost the failure.
  const initial = await openService(plan, stop.signal);
  assert(!initial.ok && initial.error.kind === "failed" && initial.error.causes.length === 1);
  compileFailed(initial.error.causes[0]);
  // Reuse a settled rejection so compilation cannot race the withdrawal.
  const borrow = shareService(plan);
  const pending = [openService(plan, stop.signal), borrow(stop.signal), borrow(stop.signal)];
  queueMicrotask(() => stop.abort("withdraw"));
  for (const result of await Promise.all(pending)) {
    assert(!result.ok && result.error.kind === "failed" && result.error.effect === "none");
    assert.equal(result.error.causes.length, 2);
    compileFailed(result.error.causes[0]);
    assert.equal(result.error.causes[1], "withdraw");
  }
}

// Whoever withdraws learns whether startup already wrote, and a sibling still gets its service.
for (const phase of ["discovery", "startup", "handoff"]) {
  const memory = makeMemory();
  const stop = new AbortController();
  const reason = Error("withdraw");
  const cancel = () => stop.abort(reason);
  const answer = answering(() => {
    if (phase === "startup") cancel();
    if (phase === "handoff") queueMicrotask(cancel);
    return 5;
  });
  const borrow = shareService(wasmBinding(bytes, { next }, { env: { memory, answer } }));
  stop.signal.addEventListener("abort", (event) => event.stopImmediatePropagation());
  const withdrawn = borrow(stop.signal);
  const sibling = phase === "startup" ? borrow() : undefined;
  if (phase === "discovery") cancel();
  const result = await withdrawn;
  assert.equal(first(memory), phase === "discovery" ? 0 : 88);
  assert(!result.ok && result.error.kind === "cancelled");
  assert.equal(result.error.effect, phase === "discovery" ? "none" : "uncertain");
  assert(result.error.causes.includes(reason));
  if (sibling) {
    const other = await sibling;
    assert(other.ok);
    assert.equal(other.value.next(), 10);
    other.value.close();
  }
}

// A module that traps while it starts has already written and called out. Nothing runs it again, no
// other route takes over, and an instance beside it on the same memory goes on.
{
  const memory = makeMemory();
  const sibling = await openService(
    wasmBinding(bytes, { next }, { env: { memory, answer: answering(() => 5) } }),
  );
  assert(sibling.ok);
  new Uint8Array(memory.buffer)[0] = 0;
  let asked = 0;
  let recovered = 0;
  const stopped = wasmBinding(
    trapping,
    { next },
    { env: { memory, answer: answering(() => (asked++, 5)) } },
  );
  const alternate = wasmBinding(
    bytes,
    { next },
    { env: { memory, answer: answering(() => (recovered++, 5)) } },
  );
  const result = await openService(prefer(stopped, alternate));
  assert(!result.ok && result.error.effect === "uncertain");
  assert(result.error.causes[0] instanceof WebAssembly.RuntimeError);
  assert.deepEqual([asked, recovered, first(memory)], [1, 0, 88]);
  assert.equal(sibling.value.next(), 10);
  sibling.value.close();
}

// Two instances share the compiled code and a memory that grows. State and closing stay their own.
{
  const memory = makeMemory();
  let duringCall: (() => void) | undefined;
  const answer = answering(() => (duringCall?.(), 5));
  const plan = wasmBinding(bytes, { next }, { env: { memory, answer } });
  const [a, b] = await Promise.all([openService(plan), openService(plan)]);
  assert(a.ok && b.ok);
  let grows = 0;
  duringCall = () => {
    grows++;
    memory.grow(1);
    a.value.close();
  };
  assert.equal(a.value.next(), 10);
  // A second grow would also throw, hiding a call after close.
  assert.throws(a.value.next);
  assert.equal(grows, 1);
  const current = new Uint8Array(memory.buffer);
  assert.deepEqual([current[0], current[65_536]], [88, 0]);
  duringCall = undefined;
  assert.equal(b.value.next(), 10);
  b.value.close();
}

// A callback's failure survives the trap that follows it.
{
  const cause = Error("callback");
  let started = false;
  const answer = answering(() => {
    if (started) throw cause;
    return 5;
  });
  const env = { memory: makeMemory(), answer };
  const opened = cachedBinding(wasmBinding(bytes, { fail }, { env }))();
  assert(opened.ok);
  started = true;
  assert.throws(opened.value.fail, (error) => {
    assert(error instanceof AggregateError);
    assert.equal(error.errors[0].cause, cause);
    return error.errors[1] instanceof WebAssembly.RuntimeError;
  });
}

process.exitCode = 0;
