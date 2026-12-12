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

test("a missing bridge leaves direct access usable, a shared refusal prevents another open", () => {
  const denied = new Error("unavailable");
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
  // Conversely, the second loader can already include the first failure.
  const both = new AggregateError([bridge, denied]);
  const result = openBinding(["raw", "wrapped"], (route) => {
    throw route === "raw" ? denied : both;
  });
  expect(!result.ok && result.error).toBe(both);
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
