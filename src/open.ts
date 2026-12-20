import { isPromise, releaseOnce, synchronous } from "./release";
import { retryStopped, stopRetry } from "./retry";

// Never submit work inside a loader. Permit a second route only if every
// failure leaves no pending cleanup or uncertain effect and retry is safe.
// Even without a callback, initialization can write imported memory before
// trapping. A registered host stays with the runtime even if a factory fails.
type OneRouteOrRetrySafePair<R> = readonly [only: R] | readonly [preferred: R, alternate: R];

export class BindingCleanupError extends AggregateError {
  // A normal aggregate can represent two clean refusals. Inspecting its
  // causes or prototype could run loader code while deciding whether to retry.
  // oxlint-disable-next-line no-unused-private-class-members -- The private brand check below needs presence only.
  #cleanupFailed: undefined;

  static is(error: unknown): error is BindingCleanupError {
    return typeof error === "object" && error !== null && #cleanupFailed in error;
  }
}

export function closeBinding<R>(release: () => R & (R extends void ? void : never)): void {
  try {
    releaseOnce(release);
  } catch (cause) {
    throw new BindingCleanupError([cause], "Binding close failed. Do not retry.", { cause });
  }
}

export function rollbackBinding<const R extends [() => void, ...(() => void)[]]>(
  failure: unknown,
  ...releases: R & (ReturnType<R[number]> extends void ? R : never)
): never {
  // Only a completed rollback preserves the original permission to retry.
  // Independent owners still need release when a sibling fails.
  let errors: unknown[] | undefined;
  if (!releases.length)
    throw new BindingCleanupError([failure], "Pass a synchronous release. Do not retry.", {
      cause: failure,
    });
  for (const release of releases) {
    try {
      releaseOnce(release);
    } catch (cause) {
      (errors ??= [failure]).push(cause);
    }
  }
  if (!errors) throw failure;
  throw new BindingCleanupError(errors, "Binding cleanup failed. Do not retry.", {
    cause: failure,
  });
}

type Failure = { readonly ok: false; readonly error: Error };
type Opened<T> = { readonly ok: true; readonly value: T; readonly recoveredFrom?: Error } | Failure;

function routeAt<R>(routes: OneRouteOrRetrySafePair<R>, index: number): R | undefined {
  // hasOwn followed by routes[index] can still run a getter that swaps the
  // alternate. The descriptor gives us both presence and the captured value.
  const slot = Object.getOwnPropertyDescriptor(routes, index);
  return slot && Object.hasOwn(slot, "value") ? slot.value : undefined;
}

function permitted<R>(
  routes: OneRouteOrRetrySafePair<R>,
): { ok: true; preferred: R; alternate: R | undefined } | Failure {
  // A custom iterator or an inherited alternate can add a forbidden route.
  try {
    if (!Array.isArray(routes)) return invalid();
    const length = Object.getOwnPropertyDescriptor(routes, "length")?.value;
    if (length !== 1 && length !== 2) return invalid();
    const preferred = routeAt(routes, 0);
    if (preferred == null) return invalid();
    if (length === 1) return { ok: true, preferred, alternate: undefined };
    const alternate = routeAt(routes, 1);
    if (alternate == null || Object.is(preferred, alternate)) return invalid();
    return { ok: true, preferred, alternate };
  } catch (cause) {
    return { ok: false, error: asError(cause) };
  }
}

function invalid(): Failure {
  return {
    ok: false,
    error: new TypeError(
      "Pass a plain array of one or two distinct permitted routes in preference order. Use values, not getters.",
    ),
  };
}

// instanceof can execute a proxy trap. On hosts without the intrinsic,
// keep the value as an opaque cause instead of probing it.
const { isError } = Error as ErrorConstructor & { isError?: (value: unknown) => value is Error };

function terminal(cause: unknown) {
  return BindingCleanupError.is(cause) || retryStopped(cause);
}

// Caches and diagnostics can erase the veto before the next loader sees it.
// Expose only the decision. A negative answer establishes no safety guarantee.
export const blocksBindingFallback: (error: unknown) => boolean = terminal;

function asError(cause: unknown): Error {
  if (isError?.(cause) || terminal(cause)) return cause;
  return new Error(typeof cause === "string" ? cause : "Binding open failed", { cause });
}

function exhausted(first: Error, second: Error): Failure {
  // A dependency check can fail before the second open. Keep one cause per
  // failed step. Inspecting nested errors can run getters and erase repeats.
  const FailureType = BindingCleanupError.is(second) ? BindingCleanupError : AggregateError;
  const error = new FailureType([first, second], "Binding unavailable. Check both causes.", {
    cause: first,
  });
  return { ok: false, error: retryStopped(second) ? stopRetry(error) : error };
}

const discard = () => undefined;

function unexpectedPromise(promise: Promise<unknown>, message: string): TypeError {
  // Forwarding fulfillment would read the binding's then again. Observe both
  // outcomes without forwarding either or reading the promise's own then.
  try {
    Promise.prototype.then.call(promise, discard, discard);
  } catch {
    // A custom constructor can refuse subscription. Never retry the open.
  }
  return stopRetry(new TypeError(message, { cause: promise }));
}

function synchronousResult<T>(value: T, first?: Error): Opened<T> {
  // JS and unknown bypass the type check. Probing a binding's then can run
  // user code after acquisition. Only reject values the host knows are promises.
  if (!isPromise(value)) {
    return first ? { ok: true, value, recoveredFrom: first } : { ok: true, value };
  }
  const error = unexpectedPromise(
    value,
    "Synchronous loader returned a promise. Await error.cause. Close only a binding you own. Use openBindingAsync for async loaders.",
  );
  return first ? exhausted(first, error) : { ok: false, error };
}

export function openBinding<R extends NonNullable<unknown>, T>(
  routes: OneRouteOrRetrySafePair<R>,
  open: (route: R) => T & (T extends PromiseLike<unknown> ? never : T),
  failedDependency?: (route: R) => Error | undefined,
): Opened<T> {
  // A throw triggers fallback but says nothing about rollback. Pass one route
  // unless every first-loader failure is safe to retry. Returned errors are bindings.
  const plan = permitted(routes);
  if (!plan.ok) return plan;
  const { preferred, alternate } = plan;
  let first: Error;
  try {
    return synchronousResult<T>(open(preferred));
  } catch (cause) {
    first = asError(cause);
  }
  if (alternate === undefined || terminal(first)) return { ok: false, error: first };
  try {
    // JS can supply a malformed check or a falsy verdict. Neither grants
    // permission. Even a valid check says nothing about rollback.
    if (failedDependency !== undefined) {
      const reason: unknown = failedDependency(alternate);
      if (reason !== undefined) {
        if (isError?.(reason) || terminal(reason)) return exhausted(first, reason);
        const message = "Return an Error or undefined synchronously from the dependency check.";
        const error = isPromise(reason)
          ? unexpectedPromise(reason, message)
          : new TypeError(message, { cause: reason });
        return exhausted(first, error);
      }
    }
    return synchronousResult<T>(open(alternate), first);
  } catch (cause) {
    return exhausted(first, asError(cause));
  }
}

type Factory<T extends object> = () => T & (T extends PromiseLike<unknown> ? never : T);

function requireService<T extends object>(value: T): T {
  // Missing handoff is not evidence that native construction did nothing.
  if (!value || (typeof value !== "object" && typeof value !== "function"))
    throw stopRetry(
      new TypeError("Expected a native service object. Do not retry a lost handoff."),
    );
  return value;
}

// A process-owned host may lend constructors and asynchronous methods. Only
// acquisition is synchronous. Wrapping its members would change their receivers.
export function pinService<T extends object>(
  load: Factory<T>,
  { retry, beforeOpen }: { retry?: "clean"; beforeOpen?: () => void } = {},
) {
  let settled: Opened<T> | undefined;
  let opening = false;
  function assertIdle() {
    if (opening) throw stopRetry(new Error("Native host initialization is already in progress"));
  }
  function acquire(): Opened<T> {
    if (settled) return settled;
    assertIdle();
    opening = true;
    try {
      // A sibling may own startup. Its refusal is local to this nested read.
      if (beforeOpen) synchronous(beforeOpen());
      try {
        const value = requireService(load());
        synchronous(value);
        settled = { ok: true, value };
      } catch (cause) {
        const error = asError(cause);
        if (retry === "clean" && !terminal(error)) return { ok: false, error };
        settled = { ok: false, error };
      }
      return settled;
    } finally {
      opening = false;
    }
  }
  function read(): T {
    const result = acquire();
    if (!result.ok) throw result.error;
    return result.value;
  }
  function optional(): T | undefined {
    const result = acquire();
    if (result.ok) return result.value;
    if (terminal(result.error)) throw result.error;
    return undefined;
  }
  return Object.assign(read, { optional, assertIdle });
}

// Resolve an interchangeable borrow before any product work. A lost
// constructor return is not a refusal, even inside another selector.
export function constructService<T extends object>(create: Factory<T>): T {
  try {
    const value = requireService(create());
    synchronous(value);
    return value;
  } catch (cause) {
    throw stopRetry(asError(cause));
  }
}

export function borrowService<T extends object>(
  primary: Factory<T>,
  alternate: Factory<NoInfer<T>>,
  report?: (cause: Error) => void,
): T {
  const opened = openBinding<Factory<T>, T>([primary, alternate], (load) => requireService(load()));
  if (!opened.ok) throw opened.error;
  const cause = opened.recoveredFrom;
  if (cause && report) {
    // Let the enclosing reader publish before a warning can reenter.
    queueMicrotask(() => {
      try {
        const result: unknown = report(cause);
        if (isPromise(result)) Promise.prototype.then.call(result, discard, discard);
      } catch {
        /* Reporting cannot undo a borrow. */
      }
    });
  }
  return opened.value;
}

export async function openBindingAsync<R extends NonNullable<unknown>, T>(
  routes: OneRouteOrRetrySafePair<R>,
  open: (route: R) => Promise<T>,
): Promise<Opened<T>> {
  // Capture routes before await. Parallel opens could acquire both bindings.
  // Any resolved value counts as success, even an error object. Return
  // { binding } at creation if reading `then` could throw and trigger fallback
  // after acquisition. Two routes require safe rollback on every failure.
  const plan = permitted(routes);
  if (!plan.ok) return plan;
  const { preferred, alternate } = plan;
  try {
    return { ok: true, value: await open(preferred) };
  } catch (cause) {
    const first = asError(cause);
    if (alternate === undefined || terminal(first)) return { ok: false, error: first };
    try {
      return { ok: true, value: await open(alternate), recoveredFrom: first };
    } catch (failure) {
      return exhausted(first, asError(failure));
    }
  }
}
