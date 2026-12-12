// A second route is authority to retry construction only. Never pass an operation
// that may have submitted work or left a partially acquired resource behind.
type Routes<R> = readonly [R] | readonly [R, R];
type Failure = { readonly ok: false; readonly error: Error };
type Opened<T> = { readonly ok: true; readonly value: T; readonly recoveredFrom?: Error } | Failure;

function permitted<R>(routes: Routes<R>): { preferred: R; alternate?: R } | Failure {
  // Read each authorized slot once. Iteration can supply a second route even for a forced open.
  const length = Array.isArray(routes) ? routes.length : 0;
  if (length !== 1 && length !== 2) return invalid();
  const preferred = routes[0];
  if (preferred == null) return invalid();
  if (length === 1) return { preferred };
  const alternate = routes[1];
  if (alternate == null || Object.is(preferred, alternate)) return invalid();
  return { preferred, alternate };
}

function invalid(): Failure {
  return {
    ok: false,
    error: new TypeError(
      "Pass one permitted binding route or two distinct routes in preference order.",
    ),
  };
}

function asError(cause: unknown): Error {
  // Native loaders can reject with arbitrary values. Do not invoke user coercion while recovering.
  return cause instanceof Error
    ? cause
    : new Error(typeof cause === "string" ? cause : "Binding open failed", { cause });
}

function accountsFor(error: Error, failure: Error): boolean {
  // Only a loader's own observation proves shared failure. Equal messages can describe independent files.
  return error === failure || (error instanceof AggregateError && error.errors.includes(failure));
}

function exhausted(first: Error, second: Error): Failure {
  if (accountsFor(first, second)) return { ok: false, error: first };
  if (accountsFor(second, first)) return { ok: false, error: second };
  return {
    ok: false,
    error: new AggregateError([first, second], "Neither permitted binding could open", {
      cause: first,
    }),
  };
}

export function openBinding<R extends NonNullable<unknown>, T>(
  routes: Routes<R>,
  open: (route: R) => T & (T extends PromiseLike<unknown> ? never : T),
  failedDependency?: (route: R) => Error | undefined,
): Opened<T> {
  const plan = permitted(routes);
  if ("error" in plan) return plan;
  const { preferred, alternate } = plan;
  let first: Error;
  try {
    return { ok: true, value: open(preferred) };
  } catch (cause) {
    first = asError(cause);
  }
  if (alternate === undefined) return { ok: false, error: first };
  try {
    // The first open can reveal a missing prerequisite of the second.
    const unavailable = failedDependency?.(alternate);
    if (unavailable) return exhausted(first, unavailable);
    return { ok: true, value: open(alternate), recoveredFrom: first };
  } catch (cause) {
    return exhausted(first, asError(cause));
  }
}

export async function openBindingAsync<R extends NonNullable<unknown>, T>(
  routes: Routes<R>,
  open: (route: R) => Promise<T>,
): Promise<Opened<T>> {
  // Snapshot authority before yielding. Starting both opens would acquire an unwanted owner.
  const plan = permitted(routes);
  if ("error" in plan) return plan;
  const { preferred, alternate } = plan;
  try {
    return { ok: true, value: await open(preferred) };
  } catch (cause) {
    const first = asError(cause);
    if (alternate === undefined) return { ok: false, error: first };
    try {
      return { ok: true, value: await open(alternate), recoveredFrom: first };
    } catch (failure) {
      return exhausted(first, asError(failure));
    }
  }
}
