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

export type Owner<T> = {
  methods: T;
  release: (() => void) | undefined;
  authorize: (() => boolean) | undefined;
};

function requireAccess({ authorize }: Owner<object>) {
  if (authorize && !authorize())
    throw new Error("Binding permission denied. Check the file grant.");
}

// Cached readers never close. Pin the owner even for a detached method
// without charging each call for reservations it will never need.
export function exposeCached<T extends object>(owner: Owner<T>): T {
  return capture(
    owner.methods,
    (method) =>
      function (...args: unknown[]) {
        requireAccess(owner);
        const result: unknown = Reflect.apply(method, owner.methods, args);
        if (isPromise(result)) pendingWork(result, () => owner);
        return result;
      },
  );
}

// Detached methods must pin the acquisition only until the last use. Capture
// a slot, never the producer function itself, which can own an entire instance.
export function exposeFresh<T extends object>(owner: Owner<T>): T & { close(): void } {
  const calls: Function[] = [];
  let live: Owner<T> | undefined = owner;
  // One reference for the service and one for each accepted call. A close
  // inside a callback blocks new entries but cannot unmap its own stack.
  let uses = 1;
  function close() {
    if (!calls.length) return;
    calls.length = 0;
    finish();
  }

  function finish() {
    if (--uses) return;
    const cleanup = live?.release;
    live = undefined;
    if (cleanup) releaseOnce(cleanup);
  }

  function guard(fn: Function) {
    const slot = calls.length;
    calls.push(fn);
    return function (...args: unknown[]) {
      if (!live || !calls.length) throw new Error("Binding closed. Open a new service.");
      requireAccess(live);
      const method = calls[slot];
      if (!method) throw new Error("Binding closed during authorization.");
      uses++;
      let result: unknown;
      try {
        result = Reflect.apply(method, live.methods, args);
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

  return capture(owner.methods, guard, close);
}

function capture<T extends object, C extends (() => void) | undefined = undefined>(
  methods: T,
  guard: (method: Function) => Function,
  close?: C,
): C extends undefined ? T : T & { close(): void } {
  if (methods === null || typeof methods !== "object")
    throw new TypeError("Return a method object.");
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
  if (close) view.close = close;
  return Object.freeze(view);
}
