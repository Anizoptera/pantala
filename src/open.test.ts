import { expect, test } from "bun:test";
import {
  BindingCleanupError,
  borrowService,
  constructService,
  openBinding,
  openBindingAsync,
  pinService,
  rollbackBinding,
} from "./open";

test("lost construction cannot select another owner or poison a sibling borrow", () => {
  let owners = 0;
  const host = pinService(() => new Set<number>());
  const opened = openBinding(["first", "other"], () =>
    constructService(() => {
      host().add(++owners);
      throw Error("lost return");
    }),
  );
  expect(opened.ok).toBe(false);
  expect([...host()]).toEqual([1]);
});

test("a temporary refusal can recover but pending work stops even optional lookups", () => {
  let attempts = 0;
  const pending = Promise.resolve({});
  const host = pinService(
    (): object => {
      if (++attempts === 1) throw Error("temporary");
      return pending;
    },
    { retry: "clean" },
  );
  expect(host.optional()).toBeUndefined();
  expect(() => borrowService(host, () => ({}))).toThrow();
  expect(host.optional).toThrow();
  expect(attempts).toBe(2);
});

test("pending rollback blocks recovery without skipping an independent release", () => {
  const failure = Error("setup");
  const close = Error("close");
  const pending = Promise.reject(close);
  const release: () => void = () => pending;
  const result = openBinding(["first", "other"], (route) => {
    if (route === "other") return route;
    return rollbackBinding(failure, release, () => {
      throw close;
    });
  });
  if (result.ok || !BindingCleanupError.is(result.error)) throw Error("unsafe recovery");
  expect(result.error.errors[0]).toBe(failure);
  expect(result.error.errors[1].cause).toBe(pending);
  expect(result.error.errors[2]).toBe(close);
});

test("failed rollback stops outer recovery even on a cached alternate failure", async () => {
  const cleanup = new BindingCleanupError([Error("close")], "Rollback failed");
  const inner = openBinding(["missing", "incompatible"], (route) => {
    if (route === "missing") throw Error(route);
    throw cleanup;
  });
  if (inner.ok) throw Error("Unexpected binding");
  const cached = inner.error;
  const attempts: string[] = [];
  function load(route: string) {
    attempts.push(route);
    if (route === "cached") throw cached;
    return route;
  }
  const sync = openBinding(["cached", "other"], load);
  const result = await openBindingAsync(["cached", "other"], async (route) => load(route));
  expect(attempts).toEqual(["cached", "cached"]);
  expect(!sync.ok && sync.error).toBe(inner.error);
  expect(!result.ok && result.error).toBe(inner.error);
});

function expectBothCauses(error: Error, first: Error, second: Error) {
  // Equal messages can hide a substituted cause. A correct prefix can hide a third.
  if (!(error instanceof AggregateError)) throw new Error("expected both failures");
  expect(error.errors).toHaveLength(2);
  expect(error.errors[0]).toBe(first);
  expect(error.errors[1]).toBe(second);
}

test("a forced route cannot acquire a fallback through iteration", async () => {
  const only: [string] = ["only"];
  const failure = new AggregateError([new Error("ABI mismatch"), new Error("close failed")]);
  const attempts: string[] = [];
  Object.defineProperty(only, Symbol.iterator, { value: () => ["only", "other"].values() });
  const refuse = (route: string) => {
    attempts.push(route);
    throw failure;
  };
  const sync = openBinding(only, refuse);
  expect(!sync.ok && sync.error).toBe(failure);
  // The same failure twice cannot tell which loader actually ran.
  expect(attempts).toEqual(["only"]);
  attempts.length = 0;
  const asyncResult = await openBindingAsync(only, async (route) => refuse(route));
  expect(!asyncResult.ok && asyncResult.error).toBe(failure);
  expect(attempts).toEqual(["only"]);
});

async function expectRejectedRoutes(routes: [string, string]) {
  const attempts: string[] = [];
  const acquire = (route: string) => attempts.push(route);
  expect(openBinding(routes, acquire).ok).toBe(false);
  const failed = await openBindingAsync(routes, async (route) => acquire(route));
  expect(failed.ok).toBe(false);
  // Failure alone can hide a forbidden acquisition.
  expect(attempts).toEqual([]);
}

test("duplicate or inherited routes block acquisition before the first open", async () => {
  await expectRejectedRoutes(["first", "first"]);
  const sparse: [string, string] = ["first", "second"];
  Reflect.deleteProperty(sparse, 1);
  Object.setPrototypeOf(sparse, { 1: "forbidden" });
  await expectRejectedRoutes(sparse);
});

for (const slot of [0, 1]) {
  test(`route selection must not read a getter in slot ${slot}`, async () => {
    const routes: [string, string] = ["first", "allowed"];
    let reads = 0;
    Object.defineProperty(routes, slot, {
      get() {
        reads++;
        if (slot === 1) return "replacement";
        routes[1] = "replacement";
        return "first";
      },
    });
    await expectRejectedRoutes(routes);
    expect(reads).toBe(0);
  });
}

for (const check of ["available", "blocked", "throws", "blocked by nested cause"] as const) {
  test(`direct access after bridge refusal — dependency check: ${check}`, () => {
    const dependency = new Error("unavailable");
    const inner = check === "blocked by nested cause" ? dependency : new Error("unavailable");
    const bridge = new AggregateError([new Error("addon"), inner]);
    const checkFailure = new Error("unavailable");
    const events: string[] = [];
    const result = openBinding(
      ["values", "direct"],
      (route) => {
        events.push(route);
        if (route === "values") throw bridge;
        return { route };
      },
      (route) => {
        events.push(`check ${route}`);
        if (check === "throws") throw checkFailure;
        return check === "available" ? undefined : dependency;
      },
    );
    if (check === "available") {
      expect(events).toEqual(["values", "check direct", "direct"]);
      expect(result.ok && result.value.route).toBe("direct");
      expect(result.ok && result.recoveredFrom).toBe(bridge);
      return;
    }
    expect(events).toEqual(["values", "check direct"]);
    if (result.ok) throw new Error("opened a blocked route");
    // A nested dependency is still a separate decision after bridge refusal.
    expectBothCauses(result.error, bridge, check === "throws" ? checkFailure : dependency);
  });
}

test("only undefined from a dependency check authorizes the alternate", () => {
  const first = new Error("unavailable");
  function blockedBy(check: unknown): TypeError {
    const attempts: string[] = [];
    const result = openBinding(
      ["first", "alternate"],
      (route) => {
        attempts.push(route);
        if (route === "first") throw first;
        return route;
      },
      // @ts-expect-error JS callers can supply a malformed check or verdict.
      check,
    );
    expect(attempts).toEqual(["first"]);
    if (result.ok || !(result.error instanceof AggregateError)) throw new Error("lost check");
    expect(result.error.errors).toHaveLength(2);
    expect(result.error.errors[0]).toBe(first);
    expect(result.error.errors[1]).toBeInstanceOf(TypeError);
    return result.error.errors[1];
  }

  // Optional chaining would treat a null callback as permission to proceed.
  blockedBy(null);
  for (const invalid of [Promise.reject(new Error("denied")), false, null, 0, NaN, "", {}]) {
    expect(blockedBy(() => invalid).cause).toBe(invalid);
  }
});

test("a promise cannot report synchronous success or authorize another open", () => {
  // Widening the return type removes the same check that JavaScript callers lack.
  const pending = new Promise(() => {});
  const attempts: string[] = [];
  const result = openBinding(["first", "alternate"], (route): unknown => {
    attempts.push(route);
    return pending;
  });
  expect(attempts).toEqual(["first"]);
  expect(!result.ok && result.error).toBeInstanceOf(TypeError);
  expect(!result.ok && result.error.cause).toBe(pending);

  const first = new Error("unavailable");
  const rejected = Promise.reject(new Error("load failed"));
  const fallbackAttempts: string[] = [];
  const fallback = openBinding(["first", "alternate"], (route): unknown => {
    fallbackAttempts.push(route);
    if (route === "first") throw first;
    return rejected;
  });
  expect(fallbackAttempts).toEqual(["first", "alternate"]);
  if (fallback.ok || !(fallback.error instanceof AggregateError)) throw new Error("lost failure");
  expect(fallback.error.errors).toHaveLength(2);
  expect(fallback.error.errors[0]).toBe(first);
  expect(fallback.error.errors[1]).toBeInstanceOf(TypeError);
  expect(fallback.error.errors[1].cause).toBe(rejected);
  for (const inner of [result, fallback]) {
    if (inner.ok) throw Error("Unexpected open");
    const outer = openBinding(["cached", "other"], (route) => {
      if (route === "cached") throw inner.error;
      return route;
    });
    expect(outer.ok).toBe(false);
  }
});

test("direct sync and wrapped async bindings never need a then lookup", async () => {
  let reads = 0;
  const binding = new Proxy(
    {},
    {
      get(target, key, receiver) {
        if (key === "then") reads++;
        return Reflect.get(target, key, receiver);
      },
    },
  );
  const direct = openBinding(["only"], () => binding);
  expect(direct.ok && direct.value).toBe(binding);
  const result = await openBindingAsync(["only"], async () => ({ binding }));
  expect(result.ok && result.value.binding).toBe(binding);
  expect(reads).toBe(0);

  // Only the original resolution may inspect the binding, even on misuse.
  const promised = Promise.resolve(binding);
  const invalid = openBinding(["only"], (): unknown => promised);
  expect(!invalid.ok && invalid.error.cause).toBe(promised);
  await promised;
  expect(reads).toBe(1);
});

test("opaque failures survive reporting and recovery without prototype checks", async () => {
  let reads = 0;
  const cause = Proxy.revocable(
    {},
    {
      getPrototypeOf() {
        reads++;
        return null;
      },
    },
  );
  const result = openBinding(["only"], () => {
    throw cause.proxy;
  });
  expect(!result.ok && result.error.cause).toBe(cause.proxy);
  expect(reads).toBe(0);

  cause.revoke();
  const attempts: string[] = [];
  const recovered = await openBindingAsync(["first", "second"], async (route) => {
    attempts.push(route);
    if (route === "first") throw cause.proxy;
    return route;
  });
  expect(attempts).toEqual(["first", "second"]);
  expect(recovered.ok && recovered.value).toBe("second");
  expect(recovered.ok && recovered.recoveredFrom?.cause).toBe(cause.proxy);
});

for (const mode of ["sync", "async"] as const) {
  test(`${mode} returns an Error binding without attempting recovery`, async () => {
    const routes = ["first", "alternate"] as const;
    const binding = new Error("returned by the loader");
    const entries: string[] = [];
    function load(route: string) {
      entries.push(route);
      return binding;
    }
    const result =
      mode === "sync"
        ? openBinding(routes, load, () => {
            entries.push("alternate check");
            return undefined;
          })
        : await openBindingAsync(routes, async (route) => load(route));
    expect(entries).toEqual(["first"]);
    expect(result.ok && result.value).toBe(binding);
    expect(result.ok && result.recoveredFrom).toBeUndefined();
  });

  // These loaders acquire nothing before throwing. A throw alone cannot prove rollback.
  test(`${mode} clean refusal preserves the original alternate and nested cause`, async () => {
    const routes: [string, string] = ["first", "alternate"];
    const cause = new AggregateError([new Error("missing file"), new Error("missing package")]);
    const attempts: string[] = [];
    function load(route: string) {
      attempts.push(route);
      if (route === "first") {
        routes[1] = "forbidden";
        throw cause;
      }
      return route;
    }
    const result =
      mode === "sync"
        ? openBinding(routes, load)
        : await openBindingAsync(routes, async (route) => load(route));
    // Reopening the same resource can leave both the value and cause unchanged.
    expect(attempts).toEqual(["first", "alternate"]);
    expect(result.ok && result.value).toBe("alternate");
    expect(result.ok && result.recoveredFrom).toBe(cause);
  });

  test(`${mode} keeps both failures in attempt order without inspecting their contents`, async () => {
    const first = new Error("unavailable");
    const nested = new AggregateError([first]);
    const opaque = new AggregateError([]);
    let reads = 0;
    Object.defineProperty(opaque, "errors", {
      get() {
        reads++;
        return [first];
      },
    });
    // Equality, equal messages and containment never erase an attempt.
    for (const second of [first, new Error(first.message), nested, opaque]) {
      const attempts: string[] = [];
      function refuse(route: string): never {
        attempts.push(route);
        throw route === "first" ? first : second;
      }
      const result =
        mode === "sync"
          ? openBinding(["first", "second"], refuse)
          : await openBindingAsync(["first", "second"], async (route) => refuse(route));
      expect(attempts).toEqual(["first", "second"]);
      if (result.ok) throw new Error("both routes refused");
      expectBothCauses(result.error, first, second);
      expect(reads).toBe(0);
    }
  });
}
