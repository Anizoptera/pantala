import { isPromise } from "node:util/types";

export function synchronous(value: unknown): void {
  if (!isPromise(value)) return;
  // Do not inspect a foreign thenable or forward a late fulfillment.
  try {
    Promise.prototype.then.call(
      value,
      () => {},
      () => {},
    );
  } catch {
    // Even observing the promise can fail if its species was replaced.
  }
  throw new TypeError("Expected synchronous completion. Do not retry pending work.", {
    cause: value,
  });
}

export function releaseOnce(release: () => void): void {
  const result = release();
  synchronous(result);
  if (result !== undefined) throw new TypeError("Release must return void. Cleanup is uncertain.");
}

// A close inside a callback stops new entries but cannot unmap its own stack.
// A borrowed host has no release obligation here. The method closures keep
// the acquisition alive, even when detached from the returned object.
export function expose<T extends object>(
  methods: T,
  release: (() => void) | undefined,
  authorize: (() => boolean) | undefined,
  owned: boolean,
): T {
  synchronous(methods);
  if (methods === null || typeof methods !== "object")
    throw new TypeError("Return a method object.");
  let closed = false;
  let active = 0;
  function close() {
    if (closed) return;
    closed = true;
    if (!active && release) releaseOnce(release);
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
        synchronous(result);
      } catch (failure) {
        if (!--active && closed && release) {
          try {
            releaseOnce(release);
          } catch (cleanup) {
            throw new AggregateError(
              [failure, cleanup],
              "Call and release failed. Do not replay.",
              { cause: cleanup },
            );
          }
        }
        throw failure;
      }
      if (!--active && closed && release) releaseOnce(release);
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
  if (owned) view.close = close;
  return Object.freeze(view);
}
