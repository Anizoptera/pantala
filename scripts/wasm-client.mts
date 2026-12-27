// Runs on each server host. Compiled code is shared here, while memory, state and failures are not.
import assert from "node:assert/strict";
import type { Binding } from "native-boundary/binding";
import { cachedBinding, openService, prefer, wasmBinding } from "native-boundary/binding";
import { bloodModule } from "native-boundary/blood";

// A host can end quietly while something is still awaited. Only the last line clears this.
process.exitCode = 1;

// Data writes 'X' at zero, start sets an instance global from env.answer(),
// next adds another answer, fail calls answer then traps. Instances can use the same memory.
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

// The module imports one to two pages without threads. Mismatches
// must leave a viable alternative reachable without running start.
{
  const small = new WebAssembly.Memory({ initial: 0, maximum: 2 });
  const other = makeMemory();
  const build = (memory: WebAssembly.Memory) =>
    wasmBinding(bytes, { next }, { env: { memory, answer: answering(() => 4) } });
  const plan = prefer(
    build(new WebAssembly.Memory({ initial: 1, maximum: 3 })),
    build(new WebAssembly.Memory({ initial: 1, maximum: 2, shared: true })),
    build(small),
    build(other),
  );
  const fallback = await openService(plan);
  assert(fallback.ok);
  assert.deepEqual(
    fallback.steps.map((step) => step.status),
    ["blocked", "blocked", "blocked", "ready"],
  );
  assert.equal(first(other), 88);
  fallback.value.close();
  small.grow(1);
  const cached = cachedBinding(plan)();
  assert(cached.ok);
  assert.equal(first(small), 88);
  new Uint8Array(small.buffer)[0] = 0;
  const grown = await openService(plan);
  assert(grown.ok);
  assert.equal(first(small), 88);
  grown.value.close();
}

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

// Compiled modules expose import kinds even when the host hides scalar widths.
// Both wrong declarations must leave the matching alternative reachable.
{
  const module = new WebAssembly.Module(bytes);
  const memory = makeMemory();
  const answer = answering(() => 5);
  const valid = wasmBinding(module, { next }, { env: { memory, answer } });
  for (const env of [
    { memory, answer: memory },
    { memory: answer, answer },
  ]) {
    const binding = prefer(wasmBinding(module, { next }, { env }), valid);
    for (const opened of [cachedBinding(binding)(), await openService(binding)]) {
      assert(opened.ok);
      assert.deepEqual(
        opened.steps.map((step) => step.status),
        ["blocked", "ready"],
      );
      assert.equal(opened.value.next(), 10);
      if ("close" in opened.value && typeof opened.value.close === "function") opened.value.close();
    }
  }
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
  const pending = [openService(plan, stop.signal), openService(plan, stop.signal)];
  queueMicrotask(() => stop.abort("withdraw"));
  for (const result of await Promise.all(pending)) {
    assert(!result.ok && result.error.kind === "failed" && result.error.effect === "none");
    assert.equal(result.error.causes.length, 2);
    compileFailed(result.error.causes[0]);
    assert.equal(result.error.causes[1], "withdraw");
  }
}

// Whoever withdraws learns whether startup already wrote, and the next caller still gets a service.
for (const phase of ["discovery", "startup"]) {
  const memory = makeMemory();
  const stop = new AbortController();
  const reason = Error("withdraw");
  const cancel = () => stop.abort(reason);
  const answer = answering(() => {
    if (phase === "startup") cancel();
    return 5;
  });
  const plan = wasmBinding(bytes, { next }, { env: { memory, answer } });
  stop.signal.addEventListener("abort", (event) => event.stopImmediatePropagation());
  const withdrawn = openService(plan, stop.signal);
  if (phase === "discovery") cancel();
  const result = await withdrawn;
  assert.equal(first(memory), phase === "discovery" ? 0 : 88);
  assert(!result.ok && result.error.kind === "cancelled");
  assert.equal(result.error.effect, phase === "discovery" ? "none" : "uncertain");
  assert(result.error.causes.includes(reason));
  const other = await openService(plan);
  assert(other.ok);
  assert.equal(other.value.next(), 10);
  other.value.close();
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
  assert.throws(a.value.next, { effect: "none" });
  assert.equal(grows, 1);
  const current = new Uint8Array(memory.buffer);
  assert.deepEqual([current[0], current[65_536]], [88, 0]);
  duringCall = undefined;
  assert.equal(b.value.next(), 10);
  b.value.close();
}

// Compiled code may be cached, but a reusable binding must not pin the
// last instance's methods after close. Keep a live sibling as a control.
if (process.execArgv.includes("--expose-gc")) {
  const refs: WeakRef<object>[] = [];
  const env = { memory: makeMemory(), answer: answering(() => 5) };
  const plan = wasmBinding(bytes, { next }, { env }, (methods) => {
    refs.push(new WeakRef(methods));
    return { next: () => methods.next() };
  });
  const live = await openService(plan);
  const closed = await openService(plan);
  assert(live.ok && closed.ok);
  closed.value.close();
  await new Promise<void>((resume) => setImmediate(resume));
  globalThis.gc!();
  assert.equal(refs.length, 2);
  assert(refs[0]!.deref());
  assert.equal(refs[1]!.deref(), undefined);
  assert.equal(live.value.next(), 10);
  live.value.close();
  const fresh = await openService(plan);
  assert(fresh.ok);
  fresh.value.close();
}

// The first export changes state. Refusing the second does not make
// the whole caller-defined operation safe to repeat.
{
  let replies = 0;
  const env = { memory: makeMemory(), answer: answering(() => ++replies) };
  const plan = wasmBinding(bytes, { next }, { env }, (methods) => ({
    pair() {
      methods.next();
      Reflect.apply(methods.next, undefined, [1]);
    },
  }));
  const fresh = await openService(plan);
  const cached = cachedBinding(plan)();
  assert(fresh.ok && cached.ok);
  for (const service of [fresh.value, cached.value]) {
    const before = replies;
    assert.throws(service.pair, (error: unknown) => {
      assert(error instanceof Error && Reflect.get(error, "effect") === "uncertain");
      assert(error.cause instanceof TypeError && Reflect.get(error.cause, "effect") === "none");
      return true;
    });
    assert.equal(replies, before + 1);
  }
  fresh.value.close();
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
    assert(error instanceof AggregateError && Reflect.get(error, "effect") === "uncertain");
    assert.equal(error.errors[0].cause, cause);
    return error.errors[1] instanceof WebAssembly.RuntimeError;
  });
}

// A promise where the module waits for a number fails the call after the callback already ran.
{
  let asked = 0;
  const answer = {
    ...answering(() => 5),
    call(): number {
      // @ts-expect-error JavaScript can bypass the callback's signature
      return asked++ ? Promise.resolve(5) : 5;
    },
  };
  const opened = cachedBinding(
    wasmBinding(bytes, { next }, { env: { memory: makeMemory(), answer } }),
  )();
  assert(opened.ok);
  assert.throws(opened.value.next, { effect: "uncertain" });
  assert.equal(asked, 2);
  // @ts-expect-error there is no argument
  assert.throws(() => opened.value.next(1), { name: "TypeError", effect: "none" });
}

// JavaScript can pass the controller instead of its signal. Nothing opens then.
{
  const memory = makeMemory();
  const plan = wasmBinding(bytes, { next }, { env: { memory, answer: answering(() => 5) } });
  // @ts-expect-error a controller is no signal
  const rejected = await openService(plan, new AbortController());
  assert(!rejected.ok && rejected.error.kind === "failed" && rejected.error.effect === "none");
  assert.equal(rejected.steps.length, 0);
  assert.equal(first(memory), 0);
}

// Method syntax permits narrower arguments even under strict TypeScript. Only compiled.
export function rejectNarrowFallback(
  general: Binding<{ scale(value: bigint): bigint }>,
  narrow: Binding<{ scale(value: 1n): bigint }>,
) {
  // @ts-expect-error a build for one literal cannot replace a general operation
  prefer(general, narrow);
}

// Blood ABI fixture. The bump allocator traps on length 13 and free traps
// on 17. write stores 42 at p+1 then traps or reads q. echo and bad return
// their pointer unchanged. Memory ends in ff 00 61 62.
const loanBytes = Buffer.from(
  "AGFzbQEAAAABHAVgAn9/AX9gAn9/AGAAAX9gA39/fwF/YAF/AX8DBwYAAQIDBAQFAwEAAQYHAX8BQcAACwdSBwZtZW1vcnkCAAtibG9vZF9hbGxvYwAACmJsb29kX2ZyZWUAARVfX2Jsb29kX2xhc3RfdHJhcF9wdHIAAgV3cml0ZQADBGVjaG8ABANiYWQABQpJBhQAIABBDUYEQAALIwAjACAAaiQACwsAIAFBEUYEQAALCwQAQQQLFwAgAEEBakEqOgAAIAIEQAALIAEtAAALBAAgAAsEACAACwsSAgBBBAsBCQBB/P8DCwT/AGFiAA4EbmFtZQcHAQAEbmV4dA==",
  "base64",
);
const loanFunctions = {
  write: { args: ["bytes", "bytes", "i32"], returns: "i32" },
  echo: { args: ["cstring"], returns: "cstring" },
  bad: { args: ["u32"], returns: "cstring" },
} as const;
const loans = bloodModule(loanBytes, loanFunctions);
// Only the memory export name differs. Starting this build would commit
// the search to a module that can never exchange the requested bytes.
const hidden = Uint8Array.from(loanBytes);
const offset = loanBytes.indexOf("memory");
assert(offset > 0);
hidden[offset] = 77;
const wrongKind = Uint8Array.from(loanBytes);
wrongKind[offset + "memory".length] = 0; // Export function zero under the memory name.
for (const source of [
  hidden,
  wrongKind,
  new WebAssembly.Module(hidden),
  new WebAssembly.Module(wrongKind),
]) {
  const plan = prefer(bloodModule(source, loanFunctions), loans);
  const opened = await openService(plan);
  assert(opened.ok);
  assert.deepEqual(
    opened.steps.map((step) => step.status),
    ["blocked", "ready"],
  );
  assert.equal(opened.value.echo("second"), "second");
  opened.value.close();
}
async function borrow() {
  const opened = await openService(loans);
  if (!opened.ok) throw opened.error;
  return opened.value;
}

for (const size of [4, 13, 17]) {
  const service = await borrow();
  const storage = new Uint8Array(size + 2).fill(7);
  const left = storage.subarray(1, -1);
  const right = left.subarray(1);
  if (size === 4) {
    assert.equal(service.write(left, right, 0), 42);
    assert.deepEqual([...storage], [7, 7, 42, 7, 7, 7]);
    storage.fill(7);
  }
  assert.throws(() => service.write(left, right, Number(size === 4)), {
    effect: size === 13 ? "none" : "uncertain",
  });
  assert.equal(storage[2], size === 13 ? 7 : 42);
  assert.throws(() => service.echo("again"), { effect: "none" });
  service.close();
}
const strings = await borrow();
assert.equal(strings.echo("\ufeffword"), "\ufeffword");
for (const address of [65532, 65534])
  assert.throws(() => strings.bad(address), { effect: "uncertain" });
strings.close();
process.exitCode = 0;
