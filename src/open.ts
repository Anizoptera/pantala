import { isPromise, releaseOnce, synchronous } from "./release";
import { retryStopped, stopRetry } from "./retry";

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
type Opened<T> = { readonly ok: true; readonly value: T } | Failure;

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

function exhausted(first: Error, second: Error): Error {
  // Keep one cause per attempt. Inspecting nested errors can run getters and
  // erase repeats.
  const FailureType = BindingCleanupError.is(second) ? BindingCleanupError : AggregateError;
  const error = new FailureType([first, second], "Binding unavailable. Check both causes.", {
    cause: first,
  });
  return retryStopped(second) ? stopRetry(error) : error;
}

const discard = () => undefined;

type Factory<T extends object> = () => T & (T extends PromiseLike<unknown> ? never : T);

function requireService<T extends object>(value: T): T {
  // Missing handoff is not evidence that native construction did nothing.
  if (!value || (typeof value !== "object" && typeof value !== "function"))
    throw stopRetry(
      new TypeError("Expected a native service object. Do not retry a lost handoff."),
    );
  return value;
}

function acquire<T extends object>(load: Factory<T>): T {
  const value = requireService(load());
  synchronous(value);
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
  function settle(): Opened<T> {
    if (settled) return settled;
    assertIdle();
    opening = true;
    try {
      // A sibling may own startup. Its refusal is local to this nested read.
      if (beforeOpen) synchronous(beforeOpen());
      try {
        settled = { ok: true, value: acquire(load) };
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
    const result = settle();
    if (!result.ok) throw result.error;
    return result.value;
  }
  function optional(): T | undefined {
    const result = settle();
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
    return acquire(create);
  } catch (cause) {
    throw stopRetry(asError(cause));
  }
}

// Never submit work inside a lookup. A throw starts the alternate but says
// nothing about rollback, so every unmarked failure must be safe to retry.
export function borrowService<T extends object>(
  primary: Factory<T>,
  alternate: Factory<NoInfer<T>>,
  report?: (cause: Error) => void,
): T {
  let cause: Error;
  try {
    return acquire(primary);
  } catch (failure) {
    cause = asError(failure);
  }
  if (terminal(cause)) throw cause;
  let service: T;
  try {
    service = acquire(alternate);
  } catch (failure) {
    throw exhausted(cause, asError(failure));
  }
  if (report) {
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
  return service;
}
