import { expect, test } from "bun:test";
import { openBinding, openBindingAsync } from "./open";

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

test("an inherited fallback blocks acquisition even on the first route", async () => {
  const sparse: [string, string] = ["first", "second"];
  Reflect.deleteProperty(sparse, 1);
  Object.setPrototypeOf(sparse, { 1: "forbidden" });
  const attempts: string[] = [];
  expect(openBinding(sparse, (route) => attempts.push(route)).ok).toBe(false);
  const failed = await openBindingAsync(sparse, async (route) => attempts.push(route));
  expect(failed.ok).toBe(false);
  expect(attempts).toEqual([]);
});

for (const mode of ["sync", "async"] as const) {
  for (const slot of [0, 1]) {
    test(`${mode} open rejects a getter in slot ${slot} before either loader runs`, async () => {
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
      const attempts: string[] = [];
      function refuse(route: string): never {
        attempts.push(route);
        throw new Error("unavailable");
      }
      const result =
        mode === "sync"
          ? openBinding(routes, refuse)
          : await openBindingAsync(routes, async (route) => refuse(route));
      // Both paths can report failure even after opening the replacement.
      expect(result.ok).toBe(false);
      expect({ reads, attempts }).toEqual({ reads: 0, attempts: [] });
    });
  }
}

// The current API signals even a clean refusal by throwing. These loaders know
// they acquired nothing. An arbitrary throw gives no such assurance.
test("a clean refusal cannot replace the permitted fallback during an async open", async () => {
  const routes: [string, string] = ["first", "second"];
  const opaque = Proxy.revocable({}, {});
  opaque.revoke();
  const attempts: string[] = [];
  const result = await openBindingAsync(routes, async (route) => {
    attempts.push(route);
    if (route !== "first") return route;
    routes[1] = "forbidden";
    throw opaque.proxy;
  });
  expect(attempts).toEqual(["first", "second"]);
  expect(result.ok && result.value).toBe("second");
  expect(result.ok && result.recoveredFrom?.cause).toBe(opaque.proxy);
});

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
  // Exercise the rejection first so a failed assertion cannot leave it unobserved.
  for (const invalid of [Promise.reject(new Error("denied")), false, null, 0, NaN, "", {}]) {
    const attempts: string[] = [];
    const first = new Error("unavailable");
    const result = openBinding(
      ["first", "alternate"],
      (route) => {
        attempts.push(route);
        if (route === "first") throw first;
        return route;
      },
      // @ts-expect-error JS callers can return a malformed verdict.
      () => invalid,
    );
    expect(attempts).toEqual(["first"]);
    if (result.ok || !(result.error instanceof AggregateError)) throw new Error("lost check");
    expect(result.error.errors).toHaveLength(2);
    expect(result.error.errors[0]).toBe(first);
    expect(result.error.errors[1]).toBeInstanceOf(TypeError);
    expect(result.error.errors[1].cause).toBe(invalid);
  }
});

for (const kind of ["nested", "identical"] as const) {
  test(`two clean refusals keep both attempts in order with ${kind} causes`, () => {
    const first = new Error("first");
    const second = kind === "identical" ? first : new AggregateError([new Error("other"), first]);
    const attempts: string[] = [];
    const result = openBinding(["raw", "wrapped"], (route) => {
      attempts.push(route);
      throw route === "raw" ? first : second;
    });
    expect(attempts).toEqual(["raw", "wrapped"]);
    if (result.ok) throw new Error("both routes refused");
    expectBothCauses(result.error, first, second);
  });
}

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

test("failure reporting preserves both causes without reading aggregate accessors", () => {
  const first = new Error("first");
  const nested = new AggregateError([]);
  let reads = 0;
  Object.defineProperty(nested, "errors", {
    get() {
      reads++;
      return [];
    },
  });
  const attempts: string[] = [];
  const result = openBinding(["first", "second"], (route) => {
    attempts.push(route);
    throw route === "first" ? first : nested;
  });
  expect(attempts).toEqual(["first", "second"]);
  // Dropping the opaque cause would also leave the getter untouched.
  if (result.ok) throw new Error("both routes refused");
  expectBothCauses(result.error, first, nested);
  expect(reads).toBe(0);
});

test("report a thrown value without inspecting its prototype", () => {
  let reads = 0;
  const cause = new Proxy(
    {},
    {
      getPrototypeOf() {
        reads++;
        return null;
      },
    },
  );
  const result = openBinding(["only"], () => {
    throw cause;
  });
  expect(!result.ok && result.error.cause).toBe(cause);
  expect(reads).toBe(0);
});

// The module writes without a callback or a returned instance to close.
// wasm-tools parse of (module (import "host" "memory" (memory 1))
//   (data (i32.const 0) "X") (func unreachable) (start 0))
const writesBeforeTrap = new WebAssembly.Module(
  Buffer.from(
    "AGFzbQEAAAABBAFgAAACEAEEaG9zdAZtZW1vcnkCAAEDAgEACAEACgUBAwAACwsHAQBBAAsBWA==",
    "base64",
  ),
);

for (const mode of ["sync", "async"] as const) {
  test(`${mode} forced Wasm open reports a trap after a visible write`, async () => {
    const routes = ["wasm"] as const;
    const memory = new WebAssembly.Memory({ initial: 1 });
    const imports = { host: { memory } };
    const attempts: string[] = [];
    const result =
      mode === "sync"
        ? openBinding(routes, (route) => {
            attempts.push(route);
            return new WebAssembly.Instance(writesBeforeTrap, imports);
          })
        : await openBindingAsync(routes, (route) => {
            attempts.push(route);
            return WebAssembly.instantiate(writesBeforeTrap, imports);
          });
    expect(new Uint8Array(memory.buffer)[0]).toBe(88);
    expect(attempts).toEqual(["wasm"]);
    expect(!result.ok && result.error).toBeInstanceOf(WebAssembly.RuntimeError);
  });

  test(`${mode} opens only the preferred route when it succeeds`, async () => {
    const routes = ["first", "alternate"] as const;
    const entries: string[] = [];
    function load(route: string) {
      entries.push(route);
      return route;
    }
    const result =
      mode === "sync"
        ? openBinding(routes, load, () => {
            entries.push("alternate check");
            return undefined;
          })
        : await openBindingAsync(routes, async (route) => load(route));
    expect(entries).toEqual(["first"]);
    expect(result).toEqual({ ok: true, value: "first" });
  });

  test(`${mode} clean refusal permits recovery even with a nested cause`, async () => {
    const routes = ["first", "alternate"] as const;
    const cause = new AggregateError([new Error("missing file"), new Error("missing package")]);
    const attempts: string[] = [];
    function load(route: string) {
      attempts.push(route);
      if (route === "first") throw cause;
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
}

test("independent failures with identical messages survive in order, even after a yield", async () => {
  const first = new Error("missing");
  const second = new Error("missing");
  const attempts: string[] = [];
  const result = await openBindingAsync(["a", "b"], (route) => {
    attempts.push(route);
    return Promise.reject(route === "a" ? first : second);
  });
  expect(attempts).toEqual(["a", "b"]);
  if (result.ok) throw new Error("both routes refused");
  expectBothCauses(result.error, first, second);
});
