import { expect, test } from "bun:test";
import { cachedBinding, incompatible, openService, prefer, shareService } from "./binding";
import { hostBinding } from "./acquire";
import { shareCheck } from "./withdrawal";

// Observe the owner and the consumer separately. A successful answer can hide
// an extra open or a leaked handle. No platform error codes drive these cases.
const methods = { read: () => 17 };

test("a sibling's fallback and a broken formatter cannot change a withdrawal", async () => {
  const host = countedHost();
  const firstRoute = hostBinding<typeof methods>("first", host.acquire, () => incompatible);
  const alternate = hostBinding("alternate", host.acquire, () => methods, {
    checkAsync: () => Promise.resolve(undefined),
  });
  const borrow = shareService(prefer(firstRoute, alternate));
  const stop = new AbortController();
  const live = borrow();
  const pending = borrow(stop.signal);
  stop.abort("withdraw");
  const sibling = await live;
  if (!sibling.ok) throw sibling.error;
  sibling.value.close();
  expect(host.releases).toBe(2);
  const result = await pending;
  if (result.ok) throw Error("opened after cancellation");
  expect(result.steps).toEqual([{ route: "first", status: "refused" }]);
  const format = Error.prepareStackTrace;
  let reentered: Error | undefined;
  let first;
  try {
    Error.prepareStackTrace = (error) => {
      reentered = result.error;
      Reflect.set(error, "kind", "refused");
      Reflect.set(error, "effect", "uncertain");
      Reflect.set(error, "message", "Retry now.");
      throw Error("formatter");
    };
    first = result.error;
  } finally {
    Error.prepareStackTrace = format;
  }
  expect(reentered).toBe(first);
  expect(result.error).toBe(first);
  expect(result.error.kind).toBe("cancelled");
  expect(result.error.effect).toBe("none");
  expect(result.error.message).not.toBe("Retry now.");
  expect(result.error.causes).toEqual([expect.any(Error), "withdraw"]);
  expect(Object.isFrozen(result.error)).toBe(true);
});

test("withdrawal cannot cancel a sibling or publish a stale generation", async () => {
  const first = Promise.withResolvers<undefined>();
  const second = Promise.withResolvers<undefined>();
  const host = countedHost();
  let check = shareCheck(first.promise);
  let checks = 0;
  const plan = hostBinding("count", host.acquire, (generation) => ({ read: () => generation }), {
    checkAsync() {
      checks++;
      return check;
    },
  });
  const borrow = shareService(plan);
  const old = new AbortController();
  const stale = borrow(old.signal);
  // Finishing one wait must not detach the other requests on its signal.
  const pending = openService(plan, old.signal);
  const other = hostBinding("fast", countedHost().acquire, () => methods);
  const fast = await shareService(other)(old.signal);
  if (!fast.ok) throw fast.error;
  old.abort();
  check = shareCheck(second.promise);
  checks = 0;
  // Reopen in the same turn. Joining the abandoned generation would
  // leave the replacement blocked on the first prerequisite.
  const stop = new AbortController();
  const one = borrow(stop.signal),
    two = borrow(),
    three = borrow();
  expect(checks).toBe(1);
  // The host check owns no resource. Waiting for it here deadlocks a caller
  // that frees the prerequisite only after withdrawal completes.
  expect(await stale).toMatchObject({ ok: false, error: { kind: "cancelled" } });
  expect(await pending).toMatchObject({ ok: false, error: { kind: "cancelled" } });
  expect(fast.value.read()).toBe(17);
  fast.value.close();
  stop.abort();
  expect((await one).ok).toBe(false);
  second.resolve(undefined);
  const [a, b] = await Promise.all([two, three]);
  if (!a.ok) throw a.error;
  if (!b.ok) throw b.error;
  first.resolve(undefined);
  await first.promise;
  a.value.close();
  expect(a.value.read).toThrow();
  expect(b.value.read()).toBe(1);
  expect(host.releases).toBe(0);
  b.value.close();
  expect(host.releases).toBe(1);
  const fresh = await borrow();
  if (!fresh.ok) throw fresh.error;
  expect(fresh.value.read()).toBe(2);
  fresh.value.close();
});

// Return the generation that opened, not a counter that changes underneath
// old readers. Observe physical release separately from a refused call.
function countedHost() {
  let generation = 0;
  const host = {
    releases: 0,
    acquire: () => ({
      exports: ++generation,
      release() {
        host.releases++;
      },
    }),
  };
  return host;
}

test("cancelling reuse or closing a sibling during handoff preserves the live generation", async () => {
  let interrupt: (() => void) | undefined;
  let entries = 0;
  const host = countedHost();
  const borrow = shareService(
    hostBinding(
      "reader",
      host.acquire,
      (generation) => ({
        read() {
          entries++;
          return generation;
        },
      }),
      {
        authorize() {
          interrupt?.();
          return true;
        },
      },
    ),
  );
  const first = await borrow();
  if (!first.ok) throw first.error;
  const stop = new AbortController();
  interrupt = () => stop.abort();
  const withdrawn = await borrow(stop.signal);
  expect(withdrawn).toMatchObject({
    ok: false,
    steps: [],
    error: { kind: "cancelled", effect: "none" },
  });
  interrupt = first.value.close;
  const next = await borrow();
  if (!next.ok) throw next.error;
  interrupt = undefined;
  const sibling = await borrow();
  if (!sibling.ok) throw sibling.error;
  // The sibling pins the producer but cannot admit a closed caller.
  interrupt = sibling.value.close;
  expect(sibling.value.read).toThrow();
  expect(entries).toBe(0);
  expect(next.value.read()).toBe(1);
  expect(host.releases).toBe(0);
  next.value.close();
  expect(host.releases).toBe(1);
});

test("revocation before shared delivery releases an unclaimed service exactly once", async () => {
  let allowed = true;
  const host = countedHost();
  const missing = hostBinding("preferred", host.acquire, () => methods, { check: () => "missing" });
  const reader = hostBinding(
    "reader",
    host.acquire,
    () => {
      queueMicrotask(() => {
        allowed = false;
      });
      return methods;
    },
    { authorize: () => allowed },
  );
  const borrow = shareService(prefer(missing, reader));
  // Closing an unclaimed instance does not undo initialization.
  for (const result of await Promise.all([borrow(), borrow()])) {
    if (result.ok) throw Error("delivered after revocation");
    expect(result.error).toMatchObject({ kind: "failed", effect: "uncertain" });
    expect(result.error.causes).toEqual([Error("missing"), Error("Permission denied.")]);
    expect(result.steps).toEqual([
      { route: "preferred", status: "blocked", reason: "missing" },
      { route: "reader", status: "ready" },
    ]);
  }
  expect(host.releases).toBe(1);
});

test("a promise in a synchronous slot keeps the library mapped through last access", async () => {
  for (const project of [false, true]) {
    const pending = Promise.withResolvers<void>();
    const host = countedHost();
    const plan = hostBinding("reader", host.acquire, () =>
      project ? pending.promise : { read: () => pending.promise },
    );
    const result = await openService(plan);
    if (result.ok) {
      if (!("read" in result.value)) throw Error("published a pending projection");
      expect(result.value.read).toThrow(TypeError);
      result.value.close();
    } else expect(project).toBe(true);
    expect(host.releases).toBe(0);
    pending.resolve();
    await pending.promise;
    expect(host.releases).toBe(1);
  }
});

test("grant changes govern cached handoff without repeating registration", () => {
  let allowed = false;
  let opened = 0;
  let reads = 0;
  const get = cachedBinding(
    hostBinding(
      "reader",
      () => {
        opened++;
        return { exports: {} };
      },
      () => ({ read: () => ++reads }),
      { authorize: () => allowed },
    ),
  );
  expect(get().ok).toBe(false);
  allowed = true;
  const first = get();
  if (!first.ok) throw first.error;
  allowed = false;
  expect(get().ok).toBe(false);
  const { read } = first.value;
  expect(read).toThrow();
  allowed = true;
  expect(get()).toBe(first);
  expect(read()).toBe(1);
  expect(opened).toBe(1);
});
function attempts(events: string[], release: () => void) {
  const first = hostBinding<typeof methods>(
    "first",
    () => {
      events.push("open");
      return { exports: {}, release };
    },
    () => incompatible,
  );
  const second = hostBinding(
    "second",
    () => {
      events.push("alternate");
      return { exports: methods };
    },
    () => methods,
  );
  return prefer(first, second);
}

test("only complete rollback permits another acquisition", async () => {
  for (const fail of [true, false]) {
    const events: string[] = [];
    const failure = new Error("release");
    const plan = attempts(events, () => {
      events.push("close");
      if (fail) throw failure;
    });
    const read = cachedBinding(plan);
    for (const result of [read(), read(), await openService(plan)]) {
      if (fail) {
        if (result.ok) throw Error("retried an uncertain close");
        expect(result.error.kind).toBe("failed");
        expect(result.error.causes.at(-1)).toBe(failure);
      } else {
        if (!result.ok) throw result.error;
        expect(result.value.read()).toBe(17);
        expect(result.route).toBe("second");
      }
    }
    const once = fail ? ["open", "close"] : ["open", "close", "alternate"];
    expect(events).toEqual([...once, ...once]);
  }
});

test("construction cannot join itself and reporting sees the published outcome", () => {
  const events: string[] = [];
  let duringOpen: unknown;
  let duringWarning: unknown;
  const read = cachedBinding(
    attempts(events, () => {
      events.push("close");
      duringOpen = read();
    }),
    () => {
      events.push("warn");
      duringWarning = read();
      throw Error("reporter");
    },
  );
  const result = read();
  expect(duringOpen).toMatchObject({ ok: false, error: { kind: "failed" } });
  expect(result.ok).toBe(true);
  expect(duringWarning).toBe(result);
  expect(read()).toBe(result);
  expect(events).toEqual(["open", "close", "alternate", "warn"]);
});

test("a throw after entry stops even with nested alternatives and an opaque cause", () => {
  const events: string[] = [];
  const cause = new Proxy(
    {},
    {
      get() {
        throw Error("inspected cause");
      },
    },
  );
  const dirty = hostBinding(
    "writes",
    () => {
      events.push("write");
      throw cause;
    },
    () => methods,
  );
  const read = cachedBinding(
    prefer(
      dirty,
      attempts(events, () => {}),
    ),
  );
  const result = read();
  if (result.ok) throw Error("repeated initialization");
  expect(result.error.causes[0]).toBe(cause);
  expect(() => JSON.stringify(result)).not.toThrow();
  expect(read()).toBe(result);
  expect(events).toEqual(["write"]);
});

test("close blocks new work immediately and keeps both failures in order", async () => {
  const events: string[] = [];
  let close: () => void;
  const callFailure = new Error("read");
  const releaseFailure = new Error("release");
  const plan = hostBinding(
    "reader",
    () => ({
      exports: {},
      release() {
        events.push("release");
        throw releaseFailure;
      },
    }),
    () => ({
      read() {
        close();
        events.push("read");
        throw callFailure;
      },
    }),
  );
  const result = await openService(plan);
  if (!result.ok) throw result.error;
  const { read, close: end } = result.value;
  close = end;
  expect(read).toThrow(expect.objectContaining({ errors: [callFailure, releaseFailure] }));
  end();
  expect(read).toThrow();
  expect(events).toEqual(["read", "release"]);
});

test("withdrawal during projection or rollback preserves the reason and cleanup failure", async () => {
  const stop = new AbortController();
  const events: string[] = [];
  const plan = hostBinding(
    "reader",
    () => ({
      exports: {},
      release() {
        events.push("release");
      },
    }),
    () => {
      stop.abort();
      return methods;
    },
  );
  const result = await openService(plan, stop.signal);
  if (result.ok) throw Error("delivered after withdrawal");
  expect(result.error.kind).toBe("cancelled");
  expect(result.error.causes).toContain(stop.signal.reason);
  expect(events).toEqual(["release"]);
  const abort = new AbortController();
  const rollback = Error("rollback failed");
  const dirty = attempts(events, () => {
    abort.abort();
    throw rollback;
  });
  const failed = await openService(dirty, abort.signal);
  if (failed.ok) throw Error("retried after interrupted rollback");
  expect(failed.error).toMatchObject({ kind: "failed", effect: "uncertain" });
  expect(failed.error.causes).toContain(abort.signal.reason);
  expect(failed.error.causes.at(-1)).toBe(rollback);
  expect(events).toEqual(["release", "open"]);
});

test.each(["throws", "succeeds"])("withdrawal while a grant check %s", async (outcome) => {
  const stop = new AbortController();
  const fault = Error("grant");
  let discovered = false;
  const borrow = shareService(
    hostBinding("reader", countedHost().acquire, () => methods, {
      async checkAsync() {
        discovered = true;
        return undefined;
      },
      authorize() {
        if (!discovered) return true;
        stop.abort("withdraw");
        if (outcome === "throws") throw fault;
        return true;
      },
    }),
  );
  const [cancelled, sibling] = await Promise.all([borrow(stop.signal), borrow()]);
  if (cancelled.ok) throw Error("delivered after withdrawal");
  expect(cancelled.error.effect).toBe("none");
  if (outcome === "succeeds") {
    if (!sibling.ok) throw sibling.error;
    sibling.value.close();
    expect(cancelled.steps).toEqual([]);
    expect(cancelled.error.causes).toEqual(["withdraw"]);
    return;
  }
  if (sibling.ok) throw Error("opened without permission");
  expect(sibling.error.causes).toEqual([fault]);
  expect(cancelled.error.causes).toEqual([fault, "withdraw"]);
  expect(cancelled.error.kind).toBe("failed");
});

test("withdrawal preserves shared failures and keeps each reason private", async () => {
  for (const timing of ["during rollback", "after failure", "after success"]) {
    const first = new AbortController();
    const second = new AbortController();
    const startup = Error("startup");
    const cleanup = Error("cleanup");
    let releases = 0;
    const withdraw = () => {
      first.abort(Error("first"));
      second.abort(Error("second"));
    };
    const borrow = shareService(
      hostBinding(
        "reader",
        () => ({
          exports: {},
          release() {
            releases++;
            if (timing === "during rollback") withdraw();
            throw cleanup;
          },
        }),
        () => {
          if (timing !== "during rollback") queueMicrotask(withdraw);
          if (timing === "after success") return methods;
          throw startup;
        },
        { checkAsync: async () => undefined },
      ),
    );
    const callers = [first, second];
    const results = await Promise.all(callers.map((c) => borrow(c.signal)));
    expect(releases).toBe(1);
    for (const [i, result] of results.entries()) {
      if (result.ok) throw Error("delivered a failed service");
      expect(result.error.kind).toBe("failed");
      const causes = result.error.causes;
      expect(causes).toHaveLength(timing === "after success" ? 2 : 3);
      if (timing !== "after success") expect(causes[0]).toBe(startup);
      expect(causes.at(-2)).toBe(callers[i]?.signal.reason);
      expect(causes.at(-1)).toBe(cleanup);
    }
  }
});

test("wrapped handoff never assimilates the producer and revocation also covers saved methods", async () => {
  let allowed = true;
  let reads = 0;
  // Capture must use descriptors. Neither a method lookup nor promise
  // assimilation may run arbitrary producer code during handoff.
  const service = new Proxy(
    { read: () => ++reads },
    {
      get() {
        throw Error("unexpected producer lookup");
      },
    },
  );
  const plan = hostBinding(
    "reader",
    () => ({ exports: service }),
    () => service,
    { authorize: () => allowed },
  );
  const result = await openService(plan);
  if (!result.ok) throw result.error;
  const { read, close } = result.value;
  expect(read()).toBe(1);
  allowed = false;
  expect(read).toThrow();
  close();
  expect(reads).toBe(1);
});
