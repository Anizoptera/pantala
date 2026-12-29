import { expect, test } from "bun:test";
import { stat } from "node:fs/promises";
import { cachedBinding, openService, prefer } from "./binding";
import { adapted, hostBinding } from "./acquire";

// Observe the owner and the caller separately. A successful answer can hide an extra open or a
// library that was never released.
const methods = { read: () => 17 };

/** A library that says which opening it is and counts its releases. */
function countedHost() {
  let generation = 0;
  const host = {
    opened: () => generation,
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

test("a failed adapter returns ownership even when cleanup also fails", async () => {
  const setup = Error("thread registration");
  const cleanup = Error("unload");
  const next = countedHost();
  for (const cached of [false, true]) {
    let releases = 0;
    const raw = hostBinding(
      "library",
      () => ({
        exports: methods,
        release() {
          releases++;
          throw cleanup;
        },
      }),
      () => methods,
    );
    const plan = prefer(
      adapted(raw, () => {
        throw setup;
      }),
      hostBinding("other", next.acquire, () => methods),
    );
    const result = cached ? cachedBinding(plan)() : await openService(plan);
    expect([result.ok, releases, next.opened()]).toEqual([false, 1, 0]);
    if (!result.ok) {
      expect(result.error.effect).toBe("uncertain");
      expect(result.error.causes[0]).toMatchObject({ errors: [setup, cleanup] });
    }
  }
});

test("a build that is ruled out leaves the next one, and one that was entered ends the search", async () => {
  // Reading anything from what was thrown could run foreign code.
  const cause = new Proxy(
    {},
    {
      get() {
        throw Error("inspected cause");
      },
    },
  );
  const cleanup = Error("release");
  let entries = 0;
  let releases = 0;
  const missing = hostBinding("missing", countedHost().acquire, () => methods, {
    check: () => "no file",
  });
  const broken = hostBinding<typeof methods>(
    "broken",
    () => {
      entries++;
      return {
        exports: {},
        release() {
          releases++;
          throw cleanup;
        },
      };
    },
    () => {
      throw cause;
    },
  );
  const last = countedHost();
  const plan = prefer(
    missing,
    prefer(
      broken,
      hostBinding("last", last.acquire, () => methods),
    ),
  );
  const read = cachedBinding(plan);
  for (const result of [read(), await openService(plan)]) {
    if (result.ok) throw Error("opened after a failed entry");
    expect(result.error).toMatchObject({ kind: "failed", effect: "uncertain" });
    expect(result.error.causes[1]).toBe(cause);
    expect(result.error.causes[2]).toBe(cleanup);
    expect(result.steps.map(({ status }) => status)).toEqual(["blocked", "failed"]);
    expect(() => JSON.stringify(result)).not.toThrow();
  }
  expect(read()).toBe(read());
  expect([entries, releases, last.opened()]).toEqual([2, 2, 0]);
});

test("a restored grant cannot restart a cached opening after another build ran", () => {
  let allowed = false;
  const first = countedHost();
  const entered = countedHost();
  const read = cachedBinding(
    prefer(
      hostBinding("first", first.acquire, () => methods, { authorize: () => allowed }),
      hostBinding<typeof methods>("second", entered.acquire, () => {
        throw Error("initializer failed");
      }),
    ),
  );
  const failed = read();
  expect(failed).toMatchObject({ ok: false, error: { effect: "uncertain" } });
  allowed = true;
  expect(read()).toBe(failed);
  expect([first.opened(), entered.opened(), entered.releases]).toEqual([0, 1, 1]);
});

test("opening cannot join itself, and a reporter sees the published service", () => {
  let duringOpen: unknown;
  let duringReport: unknown;
  const read = cachedBinding(
    prefer(
      hostBinding("missing", countedHost().acquire, () => methods, { check: () => "no file" }),
      hostBinding("next", countedHost().acquire, () => {
        duringOpen = read();
        return methods;
      }),
    ),
    () => {
      duringReport = read();
      throw Error("reporter");
    },
  );
  const result = read();
  expect(duringOpen).toMatchObject({ ok: false, error: { kind: "failed" } });
  expect(result.ok).toBe(true);
  expect(duringReport).toBe(result);
  expect(read()).toBe(result);
});

test("a promise in a synchronous slot keeps the library loaded until it settles", async () => {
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

test("a grant is asked for on every use, and its return needs no second opening", async () => {
  let allowed = false;
  let reads = 0;
  const host = countedHost();
  const plan = hostBinding("reader", host.acquire, () => ({ read: () => ++reads }), {
    authorize: () => allowed,
  });
  const get = cachedBinding(plan);
  const denied = get();
  expect(denied.ok).toBe(false);
  // Diagnostics leave the library. Editing a step must not disable grant recovery.
  expect(Reflect.set(denied.steps[0]!, "reason", "missing")).toBe(false);
  allowed = true;
  const first = get();
  if (!first.ok) throw first.error;
  const own = await openService(plan);
  if (!own.ok) throw own.error;
  allowed = false;
  expect(get().ok).toBe(false);
  expect(first.value.read).toThrow();
  expect(own.value.read).toThrow();
  allowed = true;
  expect(get()).toBe(first);
  expect(first.value.read()).toBe(1);
  expect(host.opened()).toBe(2);
  // Asking for the grant can itself close the service. The call must not reach the library then.
  let close: (() => void) | undefined;
  const closing = await openService(
    hostBinding("reader", host.acquire, () => ({ read: () => ++reads }), {
      authorize() {
        close?.();
        return true;
      },
    }),
  );
  if (!closing.ok) throw closing.error;
  close = closing.value.close;
  expect(closing.value.read).toThrow("closed");
  expect([reads, host.releases]).toEqual([1, 1]);
});

test("a grant that ends while the library starts releases it", async () => {
  let allowed = true;
  const host = countedHost();
  const plan = hostBinding(
    "reader",
    host.acquire,
    () => {
      allowed = false;
      return methods;
    },
    { authorize: () => allowed },
  );
  const result = await openService(plan);
  if (result.ok) throw Error("delivered after revocation");
  expect(result.error).toMatchObject({ kind: "failed", effect: "uncertain" });
  expect(host.releases).toBe(1);
});

test("close stops new calls at once and keeps both failures in order", async () => {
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

test("withdrawing during discovery neither waits for it nor stops anyone else", async () => {
  const discovery = Promise.withResolvers<undefined>();
  const host = countedHost();
  const plan = hostBinding("reader", host.acquire, () => methods, {
    checkAsync: () => discovery.promise,
  });
  const stop = new AbortController();
  // Another listener can hide the event, and a dispatched one is no withdrawal.
  stop.signal.addEventListener("abort", (event) => event.stopImmediatePropagation());
  const withdrawn = [openService(plan, stop.signal), openService(plan, stop.signal)];
  const sibling = openService(plan);
  stop.signal.dispatchEvent(new Event("abort"));
  stop.abort("withdraw");
  for (const result of await Promise.all(withdrawn)) {
    if (result.ok) throw Error("opened after withdrawal");
    expect(result.error).toMatchObject({ kind: "cancelled", effect: "none" });
    expect(result.error.causes).toEqual(["withdraw"]);
  }
  expect(host.opened()).toBe(0);
  discovery.resolve(undefined);
  const opened = await sibling;
  if (!opened.ok) throw opened.error;
  opened.value.close();
  expect([host.opened(), host.releases]).toEqual([1, 1]);
});

test("a due timer runs between checking a file and loading it", async () => {
  const order: string[] = [];
  const plan = hostBinding(
    "reader",
    () => {
      order.push("loaded");
      return { exports: 1 };
    },
    () => methods,
    {
      async checkAsync() {
        // Only an answer from I/O arrives where immediates come before timers.
        await stat(import.meta.path);
        setTimeout(() => order.push("timer"), 1);
        const due = performance.now() + 2;
        while (performance.now() < due);
        return undefined;
      },
    },
  );
  const opened = await openService(plan);
  if (!opened.ok) throw opened.error;
  opened.value.close();
  expect(order).toEqual(["timer", "loaded"]);
});

test("withdrawing while the library starts releases it and keeps every reason", async () => {
  const cleanup = Error("release");
  for (const broken of [false, true]) {
    const stop = new AbortController();
    let releases = 0;
    const plan = hostBinding(
      "reader",
      () => ({
        exports: {},
        release() {
          releases++;
          if (broken) throw cleanup;
        },
      }),
      () => {
        stop.abort("withdraw");
        return methods;
      },
    );
    const result = await openService(plan, stop.signal);
    if (result.ok) throw Error("delivered after withdrawal");
    expect(result.error).toMatchObject({
      kind: broken ? "failed" : "cancelled",
      effect: "uncertain",
    });
    expect(result.error.causes).toEqual(broken ? ["withdraw", cleanup] : ["withdraw"]);
    expect(releases).toBe(1);
  }
});

test("opening looks up no method and awaits nothing of the library's", async () => {
  const service = new Proxy(methods, {
    get() {
      throw Error("unexpected lookup");
    },
  });
  const result = await openService(hostBinding("reader", countedHost().acquire, () => service));
  if (!result.ok) throw result.error;
  expect(result.value.read()).toBe(17);
  result.value.close();
});
