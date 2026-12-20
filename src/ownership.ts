import { isPromise } from "node:util/types";

export { isPromise };

// A contract violation cannot prove last access. Hand the reservation to
// the promise before throwing, including when a callback already closed us.
export function pendingWork(value: Promise<unknown>, finish?: () => void): never {
  const error = new TypeError("Expected synchronous completion. Do not retry pending work.", {
    cause: value,
  });
  let releaseFailure: unknown;
  Object.defineProperty(error, "cleanup", { get: () => releaseFailure });
  function settled() {
    try {
      finish?.();
    } catch (cleanup) {
      releaseFailure = cleanup;
    }
  }
  try {
    Promise.prototype.then.call(value, settled, settled);
  } catch (observation) {
    // A broken species leaves the borrow outstanding. Never guess a safe time.
    throw new AggregateError(
      [error, observation],
      "Cannot observe completion. Keep the library loaded.",
      { cause: observation },
    );
  }
  throw error;
}

export function synchronous(value: unknown): void {
  if (isPromise(value)) pendingWork(value);
}

export function releaseOnce(release: () => void): void {
  const result = release();
  synchronous(result);
  if (result !== undefined) throw new TypeError("Release must return void. Cleanup is uncertain.");
}

// A close inside a callback stops new entries but cannot unmap its own stack.
// A borrowed host has no release obligation here. The method closures keep
// the acquisition alive, even when detached from the returned object.
export function expose<T extends object, L extends "cached" | "fresh">(
  methods: T,
  release: (() => void) | undefined,
  authorize: (() => boolean) | undefined,
  lifetime: L,
): L extends "fresh" ? T & { close(): void } : T {
  if (methods === null || typeof methods !== "object")
    throw new TypeError("Return a method object.");
  let closed = false;
  let active = 0;
  function close() {
    if (closed) return;
    closed = true;
    if (!active && release) releaseOnce(release);
  }

  function finish() {
    if (!--active && closed && release) releaseOnce(release);
  }
  function guard(method: Function) {
    return function (...args: unknown[]) {
      if (closed) throw new Error("Binding closed. Open a new service.");
      if (authorize && !authorize())
        throw new Error("Binding permission denied. Check the file grant.");
      if (closed) throw new Error("Binding closed during authorization.");
      active++;
      let result: unknown;
      try {
        result = Reflect.apply(method, methods, args);
      } catch (failure) {
        try {
          finish();
        } catch (cleanup) {
          throw new AggregateError([failure, cleanup], "Call and release failed. Do not replay.", {
            cause: cleanup,
          });
        }
        throw failure;
      }
      if (isPromise(result)) pendingWork(result, finish);
      finish();
      return result;
    };
  }

  // Read descriptors once. Looking up methods on every call would allow the
  // producer to replace one after validation. Never assimilate a then getter.
  const view = Object.create(null);
  let count = 0;
  for (const key of Reflect.ownKeys(methods)) {
    if (key === "then") continue;
    const fn = Object.getOwnPropertyDescriptor(methods, key)?.value;
    if (key === "close" || typeof fn !== "function") {
      throw new TypeError("Return own methods only. The binding owns close.");
    }
    view[key] = guard(fn);
    count++;
  }
  if (!count) throw new TypeError("Return at least one bound method.");
  if (lifetime === "fresh") view.close = close;
  return Object.freeze(view);
}
