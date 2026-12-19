// A second route is authority to retry construction only. Never pass an operation
// that may have submitted work or left a partially acquired resource behind.
type Routes<R> = readonly [R] | readonly [R, R];
type Failure = { readonly ok: false; readonly error: Error };
type Opened<T> = { readonly ok: true; readonly value: T; readonly recoveredFrom?: Error } | Failure;

function permitted<R>(
  routes: Routes<R>,
): { ok: true; preferred: R; alternate: R | undefined } | Failure {
  // Neither iteration nor inheritance grants permission. Always write both
  // slots so even a forced open cannot inherit an alternate from the host.
  try {
    const length = Array.isArray(routes) ? routes.length : 0;
    if ((length !== 1 && length !== 2) || !Object.hasOwn(routes, 0)) return invalid();
    const preferred = routes[0];
    if (preferred == null) return invalid();
    if (length === 1) return { ok: true, preferred, alternate: undefined };
    if (!Object.hasOwn(routes, 1)) return invalid();
    const alternate = routes[1];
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
      "Pass one permitted binding route or two distinct routes in preference order.",
    ),
  };
}

function asError(cause: unknown): Error {
  try {
    if (cause instanceof Error) return cause;
  } catch {
    // A revoked proxy cannot expose its prototype. Keep it as evidence without coercion.
  }
  return new Error(typeof cause === "string" ? cause : "Binding open failed", { cause });
}

/** @deprecated Record attempts at loader entry. Error identity and nesting cannot recover them. */
function accountsFor(error: Error, failure: Error): boolean {
  if (error === failure) return true;
  try {
    return error instanceof AggregateError && error.errors.includes(failure);
  } catch {
    // The accessor can already have run user code before throwing.
    return false;
  }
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
  // This constraint cannot protect JavaScript or a loader widened to unknown.
  // A returned promise passes straight through as a successful value.
  const plan = permitted(routes);
  if (!plan.ok) return plan;
  const { preferred, alternate } = plan;
  let first: Error;
  try {
    return { ok: true, value: open(preferred) };
  } catch (cause) {
    first = asError(cause);
  }
  if (alternate === undefined) return { ok: false, error: first };
  try {
    // The first open can reveal a missing prerequisite. Reporting it through
    // exhausted loses whether the check failed or the alternate was entered.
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
  // As in the synchronous path, rejection cannot distinguish a failed close
  // from a clean refusal. Only loaders guaranteeing rollback can use two routes.
  const plan = permitted(routes);
  if (!plan.ok) return plan;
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
