// Never submit work inside a loader. Permit a second route only if every
// failure leaves no pending cleanup or uncertain effect and retry is safe.
// Even without a callback, initialization can write imported memory before
// trapping. A registered host stays with the runtime even if a factory fails.
type Routes<R> = readonly [R] | readonly [R, R];
type Failure = { readonly ok: false; readonly error: Error };
type Opened<T> = { readonly ok: true; readonly value: T; readonly recoveredFrom?: Error } | Failure;

function permitted<R>(
  routes: Routes<R>,
): { ok: true; preferred: R; alternate: R | undefined } | Failure {
  // A custom iterator can add a forbidden route. Read only the array's own
  // entries. They must be plain values because a getter can swap the alternate.
  // Set a missing alternate to undefined so the prototype cannot supply one.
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
  // Even instanceof can run a proxy's getPrototypeOf trap. Catching a throw
  // keeps the original cause but cannot undo the trap's effects.
  try {
    if (cause instanceof Error) return cause;
  } catch {
    // Keep a revoked proxy as the cause without coercing it.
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

/** @deprecated Keep each failed step even when its cause appears inside an earlier error. */
function exhausted(first: Error, second: Error): Failure {
  // The second error can come from the dependency check before a second open.
  // Two opens can also throw the same object. Only loader entry proves an attempt.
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
  // Only a throw signals loader failure. Even a returned error counts as success.
  // JS and `unknown` bypass the promise type check. Reading `then` can run user code.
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
    // The first open can expose a shared failure. Only undefined should let
    // the alternate run. This truthiness check also admits false from JS.
    // Neither the check nor the first throw establishes clean rollback.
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
    if (alternate === undefined) return { ok: false, error: first };
    try {
      return { ok: true, value: await open(alternate), recoveredFrom: first };
    } catch (failure) {
      return exhausted(first, asError(failure));
    }
  }
}
