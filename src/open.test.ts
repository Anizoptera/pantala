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
  const error = new Error("access denied");
  Object.defineProperty(unreadable, 0, {
    get() {
      throw error;
    },
  });
  const attempts: string[] = [];
  expect(openBinding(sparse, (route) => attempts.push(route)).ok).toBe(false);
  const failed = await openBindingAsync(unreadable, async (route) => attempts.push(route));
  expect(!failed.ok && failed.error).toBe(error);
  expect(attempts).toEqual([]);
});

test("a rejection cannot replace the permitted fallback during an async open", async () => {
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

test("a missing bridge leaves direct access usable, a shared refusal prevents another open", () => {
  const bridge = new Error("unavailable");
  const nested = new AggregateError([new Error("addon"), bridge]);
  for (const blocked of [false, true]) {
    const attempts: string[] = [];
    const result = openBinding(
      ["values", "direct"],
      (route) => {
        attempts.push(route);
        if (route === "values") throw nested;
        return { route };
      },
      () => (blocked ? bridge : undefined),
    );
    expect(attempts).toEqual(blocked ? ["values"] : ["values", "direct"]);
    if (blocked) {
      expect(!result.ok && result.error).toBe(nested);
    } else {
      expect(result.ok && result.recoveredFrom).toBe(nested);
    }
  }
});

test.todo("preserve attempt order across nested errors", () => {
  const denied = new Error("first");
  const bridge = new Error("second");
  const both = new AggregateError([bridge, denied]);
  const result = openBinding(["raw", "wrapped"], (route) => {
    throw route === "raw" ? denied : both;
  });
  expect(!result.ok && result.error instanceof AggregateError && result.error.errors[0]).toBe(
    denied,
  );
});

test.todo("refuse unsettled results during synchronous open", () => {
  // Widening the return type removes the same check that JavaScript callers lack.
  const pending = new Promise(() => {});
  const load = (): unknown => pending;
  expect(openBinding(["only"], load).ok).toBe(false);
});

test.todo("failure reporting must not execute a loader's aggregate accessors", () => {
  const nested = new AggregateError([]);
  let reads = 0;
  Object.defineProperty(nested, "errors", {
    get() {
      reads++;
      return [];
    },
  });
  openBinding(["first", "second"], (route) => {
    throw route === "first" ? new Error(route) : nested;
  });
  expect(reads).toBe(0);
});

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
