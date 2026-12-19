import { expect, test } from "bun:test";
import { openBinding, openBindingAsync } from "./open";

test("a forced route cannot acquire a fallback through iteration", async () => {
  const only: [string] = ["only"];
  const attempts: string[] = [];
  Object.defineProperty(only, Symbol.iterator, { value: () => ["only", "other"].values() });
  const refuse = (route: string) => {
    attempts.push(route);
    throw new Error("unavailable");
  };
  expect(openBinding(only, refuse).ok).toBe(false);
  expect((await openBindingAsync(only, async (route) => refuse(route))).ok).toBe(false);
  expect(attempts).toEqual(["only", "only"]);
});

test("inherited or unreadable slots refuse the entire open before acquisition", async () => {
  const sparse: [string, string] = ["first", "second"];
  Reflect.deleteProperty(sparse, 1);
  Object.setPrototypeOf(sparse, { 1: "forbidden" });
  const unreadable: [string] = ["first"];
  Object.defineProperty(unreadable, 0, {
    get() {
      throw new Error("access denied");
    },
  });
  const attempts: string[] = [];
  expect(openBinding(sparse, (route) => attempts.push(route)).ok).toBe(false);
  const failed = await openBindingAsync(unreadable, async (route) => attempts.push(route));
  // Requiring the getter's error would force validation to run the getter.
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
  const result = await openBindingAsync(routes, async (route) => {
    if (route !== "first") return route;
    routes[1] = "forbidden";
    throw opaque.proxy;
  });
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
    if (result.ok || !(result.error instanceof AggregateError)) throw new Error("lost causes");
    // A nested dependency is still a separate decision after bridge refusal.
    expect(result.error.errors).toHaveLength(2);
    expect(result.error.errors[0]).toBe(bridge);
    expect(result.error.errors[1]).toBe(check === "throws" ? checkFailure : dependency);
  });
}

test("only undefined from a dependency check authorizes the alternate", () => {
  for (const invalid of [false, null, 0, NaN, "", {}, Promise.resolve()]) {
    const attempts: string[] = [];
    const result = openBinding(
      ["first", "alternate"],
      (route) => {
        attempts.push(route);
        if (route === "first") throw new Error("unavailable");
        return route;
      },
      // @ts-expect-error JS callers can return a malformed verdict.
      () => invalid,
    );
    expect(attempts).toEqual(["first"]);
    if (result.ok || !(result.error instanceof AggregateError)) throw new Error("lost check");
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
    if (result.ok || !(result.error instanceof AggregateError)) throw new Error("lost attempts");
    expect(result.error.errors).toHaveLength(2);
    expect(result.error.errors[0]).toBe(first);
    expect(result.error.errors[1]).toBe(second);
  });
}

test.todo("refuse unsettled results during synchronous open", () => {
  // Widening the return type removes the same check that JavaScript callers lack.
  const pending = new Promise(() => {});
  const attempts: string[] = [];
  const result = openBinding(["first", "alternate"], (route): unknown => {
    attempts.push(route);
    return pending;
  });
  expect(attempts).toEqual(["first"]);
  expect(result.ok).toBe(false);
});

function observeThenLookup(onLookup: () => never) {
  // Observe promise resolution even on a binding that defines no then method.
  return new Proxy(
    {},
    {
      get(target, key, receiver) {
        if (key === "then") onLookup();
        return Reflect.get(target, key, receiver);
      },
    },
  );
}

test("wrapping a binding before async return preserves it without reading then", async () => {
  const binding = observeThenLookup(() => {
    throw new Error("unexpected lookup");
  });
  const result = await openBindingAsync(["only"], async () => ({ binding }));
  expect(result.ok && result.value.binding).toBe(binding);
});

test.todo("a rejection during async handoff cannot authorize a second acquisition", async () => {
  const attempts: string[] = [];
  const failure = new Error("binding lost during promise resolution");
  const binding = observeThenLookup(() => {
    throw failure;
  });
  // The promise reads then before the selector gets control. Only the
  // acquiring adapter can prevent that read or confirm it rolled back.
  const result = await openBindingAsync(["first", "alternate"], async (route) => {
    attempts.push(route);
    return route === "first" ? binding : {};
  });
  expect(attempts).toEqual(["first"]);
  expect(!result.ok && result.error).toBe(failure);
});

test("failure reporting must not execute a loader's aggregate accessors", () => {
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
    throw route === "first" ? new Error(route) : nested;
  });
  expect(attempts).toEqual(["first", "second"]);
  expect(result.ok).toBe(false);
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
  async function checkStartupTrap(routes: readonly ["wasm"] | readonly ["wasm", "alternate"]) {
    const memory = new WebAssembly.Memory({ initial: 1 });
    const imports = { host: { memory } };
    const attempts: string[] = [];
    const result =
      mode === "sync"
        ? openBinding(routes, (route) => {
            attempts.push(route);
            return route === "wasm" ? new WebAssembly.Instance(writesBeforeTrap, imports) : {};
          })
        : await openBindingAsync(routes, async (route) => {
            attempts.push(route);
            return route === "wasm" ? WebAssembly.instantiate(writesBeforeTrap, imports) : {};
          });
    expect(new Uint8Array(memory.buffer)[0]).toBe(88);
    expect(attempts).toEqual(["wasm"]);
    expect(!result.ok && result.error).toBeInstanceOf(WebAssembly.RuntimeError);
  }

  test(`${mode} forced Wasm open reports a trap after a visible write`, () =>
    checkStartupTrap(["wasm"]));
  test.todo(`${mode} Wasm startup trap after a write must stop fallback`, () =>
    checkStartupTrap(["wasm", "alternate"]));

  // The legacy callback reports both outcomes by throwing. Only the adapter
  // knows which one is clean. The replacement must signal that case explicitly.
  const acquisition = new Error("ABI mismatch");
  const cleanup = new Error("close failed");
  const cause = new AggregateError([acquisition, cleanup], "Unavailable", { cause: cleanup });
  const routes = ["first", "alternate"] as const;
  test(`${mode} clean refusal permits recovery even with a nested cause`, async () => {
    function load(route: string) {
      if (route === "first") throw cause;
      return route;
    }
    const result =
      mode === "sync"
        ? openBinding(routes, load)
        : await openBindingAsync(routes, async (route) => load(route));
    expect(result.ok && result.value).toBe("alternate");
    expect(result.ok && result.recoveredFrom).toBe(cause);
  });

  test.todo(`${mode} open stops after failed rollback even when the alternate works`, async () => {
    const attempts: string[] = [];
    const owners = new Set<string>();
    let closes = 0;
    function close(route: string) {
      closes++;
      if (route === "first") throw cleanup;
      owners.delete(route);
    }
    function load(route: string) {
      attempts.push(route);
      owners.add(route);
      if (route === "alternate") return route;
      try {
        close(route);
      } catch (failure) {
        if (failure !== cleanup) throw failure;
        throw cause;
      }
      throw acquisition;
    }
    const result =
      mode === "sync"
        ? openBinding(routes, load)
        : await openBindingAsync(routes, async (route) => load(route));
    expect(closes).toBe(1);
    expect(attempts).toEqual(["first"]);
    expect([...owners]).toEqual(["first"]);
    if (result.ok || !(result.error instanceof AggregateError)) throw new Error("lost rollback");
    expect(result.error.errors[0]).toBe(acquisition);
    expect(result.error.errors[1]).toBe(cleanup);
  });
}

test("independent failures with identical messages survive in order, even after a yield", async () => {
  const first = new Error("missing");
  const second = new Error("missing");
  const result = await openBindingAsync(["a", "b"], (route) =>
    Promise.reject(route === "a" ? first : second),
  );
  if (result.ok || !(result.error instanceof AggregateError)) throw new Error("lost failures");
  expect(result.error.errors[0]).toBe(first);
  expect(result.error.errors[1]).toBe(second);
});
