import { expect, test } from "bun:test";
import {
  BindingCleanupError,
  borrowService,
  constructService,
  pinService,
  rollbackBinding,
} from "./open";

function refuse(failure: unknown): () => object {
  return () => {
    throw failure;
  };
}

function thrownBy(borrow: () => unknown): unknown {
  try {
    borrow();
  } catch (error) {
    return error;
  }
  throw Error("Expected a refusal");
}

test("lost construction cannot select another owner or poison a sibling borrow", () => {
  let owners = 0;
  const host = pinService(() => new Set<number>());
  const construct = () =>
    constructService((): object => {
      host().add(++owners);
      throw Error("lost return");
    });
  expect(() => borrowService(construct, construct)).toThrow("lost return");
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
  let alternates = 0;
  const error = thrownBy(() =>
    borrowService(
      (): object =>
        rollbackBinding(failure, release, () => {
          throw close;
        }),
      () => ({ entry: ++alternates }),
    ),
  );
  if (!BindingCleanupError.is(error)) throw Error("unsafe recovery");
  expect(alternates).toBe(0);
  expect(error.errors[0]).toBe(failure);
  expect(error.errors[1].cause).toBe(pending);
  expect(error.errors[2]).toBe(close);
});

test("failed rollback stops outer recovery even on a cached alternate failure", () => {
  const cleanup = new BindingCleanupError([Error("close")], "Rollback failed");
  const cached = thrownBy(() => borrowService(refuse(Error("missing")), refuse(cleanup)));
  let alternates = 0;
  const outer = thrownBy(() => borrowService(refuse(cached), () => ({ entry: ++alternates })));
  expect(outer).toBe(cached);
  expect(alternates).toBe(0);
});

test("a promise cannot report synchronous success or authorize another open", () => {
  // Widening the return type removes the same check that JavaScript callers lack.
  const pending: object = new Promise(() => {});
  let alternates = 0;
  const alternate = () => ({ entry: ++alternates });
  const lost = thrownBy(() => borrowService((): object => pending, alternate));
  expect(lost).toBeInstanceOf(TypeError);
  expect((lost as Error).cause).toBe(pending);

  const first = Error("unavailable");
  const rejected: object = Promise.reject(Error("load failed"));
  const both = thrownBy(() => borrowService(refuse(first), () => rejected));
  if (!(both instanceof AggregateError)) throw Error("lost failure");
  expect(both.errors).toHaveLength(2);
  expect(both.errors[0]).toBe(first);
  expect(both.errors[1].cause).toBe(rejected);
  // Each failure keeps its veto when an outer loader rethrows it.
  for (const error of [lost, both])
    expect(thrownBy(() => borrowService(refuse(error), alternate))).toBe(error);
  expect(alternates).toBe(0);
});

test("a returned service is delivered untouched, even an Error or a thenable", () => {
  let reads = 0;
  const thenable = new Proxy(
    {},
    {
      get(target, key, receiver) {
        if (key === "then") reads++;
        return Reflect.get(target, key, receiver);
      },
    },
  );
  let alternates = 0;
  for (const service of [thenable, Error("returned by the loader")]) {
    const delivered = borrowService(
      (): object => service,
      () => ({ entry: ++alternates }),
    );
    expect(Object.is(delivered, service)).toBe(true);
  }
  expect(reads).toBe(0);
  expect(alternates).toBe(0);
});

test("a clean refusal opens the alternate and reports the original cause afterwards", async () => {
  const cause = new AggregateError([Error("missing file"), Error("missing package")]);
  const service = {};
  const reports: Error[] = [];
  const borrowed = borrowService(
    refuse(cause),
    () => service,
    (error) => {
      reports.push(error);
      throw Error("reporting cannot undo a borrow");
    },
  );
  expect(borrowed).toBe(service);
  expect(reports).toEqual([]);
  await Promise.resolve();
  expect(reports).toHaveLength(1);
  expect(reports[0]).toBe(cause);
});

test("an opaque failure permits recovery without prototype checks", async () => {
  let reads = 0;
  const failure = new Proxy(
    {},
    {
      getPrototypeOf() {
        reads++;
        return null;
      },
    },
  );
  let reported: Error | undefined;
  borrowService(
    refuse(failure),
    () => ({}),
    (error) => {
      reported = error;
    },
  );
  await Promise.resolve();
  expect(Object.is(reported?.cause, failure)).toBe(true);
  expect(reads).toBe(0);
});

test("two failures stay in attempt order without inspecting their contents", () => {
  const first = Error("unavailable");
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
  for (const second of [first, Error(first.message), nested, opaque]) {
    const error = thrownBy(() => borrowService(refuse(first), refuse(second)));
    if (!(error instanceof AggregateError)) throw Error("expected both failures");
    expect(error.errors).toHaveLength(2);
    expect(Object.is(error.errors[0], first)).toBe(true);
    expect(Object.is(error.errors[1], second)).toBe(true);
    expect(reads).toBe(0);
  }
});
