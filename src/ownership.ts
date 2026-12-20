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
  const view = Object.create(null);
  eachMethod(owner.methods, (key, method) => {
    view[key] = function (...args: unknown[]) {
      requireAccess(owner);
      const result: unknown = Reflect.apply(method, owner.methods, args);
      if (isPromise(result)) pendingWork(result, () => owner);
      return result;
    };
  });
  return Object.freeze(view);
}

// A service owns one reservation and each admitted call owns another.
// Closing inside a callback cannot unmap its own stack.
function activeCalls<T extends object>(owner: Owner<T>) {
  const calls: Function[] = [];
  let uses = 1;
  function finish() {
    if (!--uses && owner.release) releaseOnce(owner.release);
  }

  function invoke(method: Function, args: unknown[]) {
    uses++;
    let result: unknown;
    try {
      result = Reflect.apply(method, owner.methods, args);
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
  }
  return { owner, calls, invoke, release: finish };
}

type Reservation = { release(): void };

// Detached methods must release every reference to the instance on close.
// Only the slot survives. A sibling may still own the very same calls.
function serviceView(
  calls: ReturnType<typeof activeCalls>,
  closed: string,
  borrower?: Reservation,
) {
  let live: typeof calls | undefined = calls;
  function call(slot: number, args: unknown[]) {
    if (!live) throw new Error(closed);
    requireAccess(live.owner);
    const method = live?.calls[slot];
    if (!method) throw new Error("Binding closed during authorization.");
    return live.invoke(method, args);
  }
  function close() {
    const held = borrower ?? live;
    live = borrower = undefined;
    held?.release();
  }
  return { call, close };
}

export function exposeFresh<T extends object>(owner: Owner<T>): T & { close(): void } {
  const live = activeCalls(owner);
  const { call, close } = serviceView(live, "Binding closed. Open a new service.");
  const view = Object.create(null);
  eachMethod(owner.methods, (key, fn) => {
    view[key] = freshMethod(call, live.calls.push(fn) - 1);
  });
  view.close = close;
  return Object.freeze(view);
}

// Capture only the slot and revocable call. Keep the existing function
// shape here and the non-constructible methods on borrowed views.
function freshMethod(call: ReturnType<typeof serviceView>["call"], slot: number) {
  return function (...args: unknown[]) {
    return call(slot, args);
  };
}

// Capture once per instance. A borrower needs only its own close right and
// a method per slot, never a second dispatch through a fresh service.
export function exposeShared<T extends object>(owner: Owner<T>) {
  const live = activeCalls(owner);
  const keys: (string | symbol)[] = [];
  eachMethod(owner.methods, (key, fn) => {
    keys.push(key);
    live.calls.push(fn);
  });
  function borrow(reservation: Reservation) {
    const access = serviceView(live, "Borrow closed. Borrow the service again.", reservation);
    return borrowedMethods<T>(keys, access);
  }
  return { borrow, close: live.release };
}

// The factory retains the producer. Keep saved methods outside its scope
// so a closed borrower pins neither the instance nor its opening signal.
function borrowedMethods<T>(
  keys: (string | symbol)[],
  { call, close }: ReturnType<typeof serviceView>,
): T & { close(): void } {
  const view = Object.create(null);
  let slot = 0;
  for (const key of keys) {
    const index = slot++;
    view[key] = (...args: unknown[]) => call(index, args);
  }
  view.close = () => close();
  return Object.freeze(view);
}

function eachMethod(methods: object, bind: (key: string | symbol, method: Function) => void) {
  if (methods === null || typeof methods !== "object")
    throw new TypeError("Return a method object.");
  // Read descriptors once. Looking up methods on every call would allow the
  // producer to replace one after validation. Never assimilate a then getter.
  let count = 0;
  for (const key of Reflect.ownKeys(methods)) {
    if (key === "then") continue;
    const fn = Object.getOwnPropertyDescriptor(methods, key)?.value;
    if (key === "close" || typeof fn !== "function") {
      throw new TypeError("Return own methods only. The binding owns close.");
    }
    bind(key, fn);
    count++;
  }
  if (!count) throw new TypeError("Return at least one bound method.");
}
