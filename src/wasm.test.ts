import { expect, test } from "bun:test";
import { cachedBinding, openService, shareService, wasmBinding } from "./binding";

// Data writes 'X' at zero, start sets an instance global from env.answer(),
// next adds another answer, fail calls answer then traps. The memory is shared.
const bytes = Uint8Array.fromBase64(
  "AGFzbQEAAAABCAJgAAF/YAAAAh0CA2VudgZhbnN3ZXIAAANlbnYGbWVtb3J5AgEBAgMEAwEAAQYGAX8BQQALBw8CBG5leHQAAgRmYWlsAAMIAQEKGwMGABAAJAALCwAjABAAaiQAIwALBgAQABoACwsHAQBBAAsBWAAdBG5hbWUBEAIABmFuc3dlcgEFc3RhcnQHBAEAAW4=",
);
const next = { parameters: [], result: "i32" } as const;
const fail = { parameters: [], result: "void" } as const;

test("an abort event alone cannot bypass Wasm signature checks", async () => {
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
  const answer = { ...next, failure: -1, call: () => 5 };
  const plan = wasmBinding(
    bytes,
    { next: { ...next, result: "i64" } },
    { env: { memory, answer } },
  );
  const { signal } = new AbortController();
  const pending = openService(plan, signal);
  signal.dispatchEvent(new Event("abort"));
  expect(await pending).toMatchObject({ ok: false, error: { kind: "refused", effect: "none" } });
  expect(new Uint8Array(memory.buffer)[0]).toBe(0);
});

test("withdrawal before delivery preserves a failed compile and the caller's reason", async () => {
  const plan = wasmBinding(new Uint8Array(), { next });
  const stop = new AbortController();
  // A retry reads the settled promise even if the first waiter lost the failure.
  const initial = await openService(plan, stop.signal);
  if (initial.ok) throw Error("opened an invalid module");
  expect(initial.error.kind).toBe("failed");
  expect(initial.error.causes).toEqual([expect.any(WebAssembly.CompileError)]);
  // Reuse a settled rejection so compilation cannot race the withdrawal.
  const borrow = shareService(plan);
  const pending = [openService(plan, stop.signal), borrow(stop.signal), borrow(stop.signal)];
  queueMicrotask(() => stop.abort("withdraw"));
  for (const result of await Promise.all(pending)) {
    if (result.ok) throw Error("opened an invalid module");
    expect(result.error).toMatchObject({ kind: "failed", effect: "none" });
    expect(result.error.causes).toEqual([expect.any(WebAssembly.CompileError), "withdraw"]);
  }
});

test("withdrawal respects Wasm startup writes and surviving siblings", async () => {
  for (const phase of ["discovery", "startup", "handoff"]) {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
    const stop = new AbortController();
    const reason = Error("withdraw");
    const cancel = () => stop.abort(reason);
    const answer = {
      ...next,
      failure: -1,
      call() {
        if (phase === "startup") cancel();
        if (phase === "handoff") queueMicrotask(cancel);
        return 5;
      },
    };
    const borrow = shareService(wasmBinding(bytes, { next }, { env: { memory, answer } }));
    stop.signal.addEventListener("abort", (event) => event.stopImmediatePropagation());
    const first = borrow(stop.signal);
    const sibling = phase === "startup" ? borrow() : undefined;
    if (phase === "discovery") cancel();
    const result = await first;
    expect(new Uint8Array(memory.buffer)[0]).toBe(phase === "discovery" ? 0 : 88);
    if (result.ok) throw Error("delivered after withdrawal");
    expect(result.error.kind).toBe("cancelled");
    expect(result.error.effect).toBe(phase === "discovery" ? "none" : "uncertain");
    expect(result.error.causes).toContain(reason);
    if (sibling) {
      const other = await sibling;
      if (!other.ok) throw other.error;
      expect(other.value.next()).toBe(10);
      other.value.close();
    }
  }
});

test("signature refusal precedes even the first imported memory write", () => {
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
  const wide = { parameters: [], result: "i64", failure: -1n, call: () => 10n } as const;
  const answer = { ...next, failure: -1, call: () => 10 };
  for (const plan of [
    wasmBinding(bytes, { next }, { env: { memory, answer: wide } }),
    wasmBinding(bytes, { next: wide }, { env: { memory, answer } }),
  ]) {
    expect(cachedBinding<{ next(): number | bigint }>(plan)()).toMatchObject({
      ok: false,
      error: { kind: "refused" },
    });
    expect(new Uint8Array(memory.buffer)[0]).toBe(0);
  }
});

test("sharing compiled code and growing memory leaves independent state and close rights", async () => {
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
  let duringCall: (() => void) | undefined;
  const answer = {
    ...next,
    failure: -1,
    call() {
      duringCall?.();
      return 5;
    },
  };
  const plan = wasmBinding(bytes, { next }, { env: { memory, answer } });
  const [a, b] = await Promise.all([openService(plan), openService(plan)]);
  if (!a.ok) throw a.error;
  if (!b.ok) throw b.error;
  let grows = 0;
  duringCall = () => {
    grows++;
    memory.grow(1);
    a.value.close();
  };
  expect(a.value.next()).toBe(10);
  // A second grow would also throw, hiding a call after close.
  expect(a.value.next).toThrow();
  expect(grows).toBe(1);
  const current = new Uint8Array(memory.buffer);
  expect(current[0]).toBe(88);
  expect(current[65536]).toBe(0);
  duringCall = undefined;
  expect(b.value.next()).toBe(10);
  b.value.close();
});

test("a callback failure survives a subsequent Wasm trap", () => {
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
  const cause = Error("callback");
  let started = false;
  const answer = {
    ...next,
    failure: -1,
    call() {
      if (started) throw cause;
      return 5;
    },
  };
  const result = cachedBinding(wasmBinding(bytes, { fail }, { env: { memory, answer } }))();
  if (!result.ok) throw result.error;
  started = true;
  expect(result.value.fail).toThrow(
    expect.objectContaining({
      errors: [expect.objectContaining({ cause }), expect.any(WebAssembly.RuntimeError)],
    }),
  );
});
