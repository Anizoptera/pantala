import type { Attempt, Binding, BindingResult, OpenFailure } from "./binding";
import type { Owner } from "./ownership";
import { exposeCached } from "./ownership";
import { isPromise } from "./brands";
import { pendingWork } from "./release";
import { checkFiles, prepareLibrary } from "./native";
import { explained, explanation } from "./explained";
import { waitForCheck, Withdrawal } from "./withdrawal";
import { afterTimers } from "./turns";

type Acquisition = { exports: unknown; release?: () => void; callerMethods?: boolean };

/**
 * One build. Whatever can rule it out is known before `acquire`. Loading a library can already run
 * its code, so from then on it either answers or ends the search.
 */
type Route<T> = {
  label: string;
  /** What it loads. Only `causes` name it. */
  file?: string;
  acquire: () => Acquisition;
  project: (exports: unknown) => T;
  /** Why it cannot be used, or nothing. Files to look at later go into the list. */
  check?: (deferredFiles?: string[]) => string | undefined;
  checkAsync?: () => Promise<string | undefined>;
  authorize?: () => boolean;
  /** Promises are ordinary answers here. Keep the owner until they settle. */
  later?: boolean;
};

// The public binding is opaque, so nobody can replace a route or call it without its checks.
const installations = new WeakMap<object, readonly Route<object>[]>();
export const isBinding = (it: object) => installations.has(it);

function plan<T extends object>(routes: readonly Route<T>[]): Binding<T> {
  const binding = Object.freeze({});
  installations.set(binding, routes);
  return binding as Binding<T>;
}

function routesOf<T extends object>(binding: Binding<T>) {
  const routes = installations.get(binding);
  if (!routes) throw new TypeError("Use a binding created by this installation.");
  return routes as readonly Route<T>[];
}

export function hostBinding<T extends object>(
  label: string,
  acquire: Route<T>["acquire"],
  project: Route<T>["project"],
  options: Pick<Route<T>, "file" | "check" | "checkAsync" | "authorize" | "later"> = {},
): Binding<T> {
  // Callers pass a whole host adapter as options, and it has its own acquire.
  return plan([{ ...options, label, acquire, project }]);
}

// Absence is an opening result. Throwing while building an offer would
// discard every alternative before the selector could examine it.
export function unavailableBinding<T extends object>(label: string, reason: string): Binding<T> {
  function unavailable(): never {
    throw explained(reason);
  }
  return hostBinding<T>(label, unavailable, unavailable, { check: () => reason });
}

/**
 * The same routes, with `adapt` run on each opened instance. It then owns the release. `explain` can
 * say more about a build that did not load.
 */
export function adapted<T extends object>(
  binding: Binding<T>,
  adapt: (exports: unknown, release: () => void) => Acquisition & { release: () => void },
  explain: (cause: unknown) => unknown = (cause) => cause,
) {
  return plan(
    routesOf(binding).map((route) => ({
      ...route,
      acquire() {
        let opened;
        try {
          opened = route.acquire();
        } catch (cause) {
          throw explain(cause);
        }
        // The selector cannot clean up an owner it never received. Keep
        // projection and thread registration inside the same rollback scope.
        return prepareLibrary(opened, ({ exports, release = () => {} }) => adapt(exports, release));
      },
    })),
  );
}

/** All routes in order, each once, so nothing is opened a second time. */
export const alternatives = <T extends object>(bindings: Binding<T>[]) =>
  plan([...new Set(bindings.flatMap(routesOf))]);

/** One binding per route, in order. */
export const eachRoute = <T extends object>(binding: Binding<T>) =>
  routesOf(binding).map((route) => plan([route]));

export function failure(
  kind: OpenFailure["kind"],
  steps: readonly Attempt[],
  causes: unknown[],
  next = kind === "failed"
    ? [explanation(causes), "error.causes has the details."].filter(Boolean).join(" ") +
      " Do not retry before checking effects and ownership."
    : kind === "cancelled"
      ? "Opening cancelled. Check effects before retrying."
      : "Nothing ran. error.causes has the details.",
) {
  // Only what stopped before loading leaves nothing behind. A failed startup or a ready service
  // lost in handoff is therefore always last.
  const last = steps.at(-1)?.status;
  const effect: OpenFailure["effect"] =
    last === "failed" || last === "cancelled" || last === "ready" ? "uncertain" : "none";
  const tried = steps.map(
    (step) => `${step.route} ${step.status}${step.status === "blocked" ? ` (${step.reason})` : ""}`,
  );
  const message = tried.length ? `${tried.join(", ")}. ${next}` : next;
  // A native cause can name file paths, so it stays out of whatever prints or serializes the error.
  const error = Object.defineProperty(
    Object.assign(new Error(message), { kind, effect }),
    "causes",
    {
      value: Object.freeze(causes),
    },
  ) as OpenFailure;
  // Cached readers consult these facts again after handing them to the caller.
  // Leave the caller's causes alone. Only the decision and its steps are ours.
  Object.freeze(error);
  return Object.freeze({ ok: false, error, steps: published(steps) } as const);
}

function published(steps: readonly Attempt[]) {
  for (const step of steps) Object.freeze(step);
  return Object.freeze(steps);
}

const deniedReason = "permission denied";

/** What a settled opening means now. A missing grant that is back asks for a new attempt. */
export function reuse<T extends object>(
  binding: Binding<T>,
  settled: BindingResult<T>,
): BindingResult<T> | undefined {
  if (settled.ok) return deniedHandoff(binding, settled, "reuse") ?? settled;
  // An earlier denied grant cannot undo a later initializer. Only a
  // search that exhausted its alternatives before entry may restart.
  if (settled.error.kind !== "refused") return settled;
  for (const [i, step] of settled.steps.entries()) {
    if (step.status !== "blocked" || step.reason !== deniedReason) continue;
    try {
      if (routesOf(binding)[i]?.authorize?.()) return undefined;
    } catch (cause) {
      return failure("failed", [{ route: step.route, status: "check failed" }], [cause]);
    }
  }
  return settled;
}

export function deniedHandoff<T extends object>(
  binding: Binding<T>,
  { steps }: BindingResult<T>,
  phase: "open" | "reuse",
) {
  const route = routesOf(binding)[steps.length - 1];
  if (!route?.authorize) return;
  // Right after opening, the library has run. A later refusal runs nothing.
  const opening = phase === "open";
  try {
    if (route.authorize()) return;
  } catch (cause) {
    return failure("failed", opening ? steps : [{ route: route.label, status: "check failed" }], [
      cause,
    ]);
  }
  return opening
    ? failure("failed", steps, [explained("Permission denied.")])
    : failure("refused", [{ route: route.label, status: "blocked", reason: deniedReason }], []);
}

export function acquireCached<T extends object>(binding: Binding<T>): BindingResult<T> {
  const owner = acquisition<T, T>(exposeCached);
  for (const route of routesOf(binding)) {
    try {
      const denied = route.authorize && !route.authorize();
      const result = owner.attempt(route, denied ? deniedReason : route.check?.());
      if (result) return result;
    } catch (cause) {
      return owner.checkFailed(route, cause);
    }
  }
  return owner.unavailable();
}

function discover(route: Route<object>) {
  if (route.authorize && !route.authorize()) return deniedReason;
  if (route.checkAsync) return route.checkAsync();
  if (route.check) return checkFiles(route.check);
}

let cancellations: WeakMap<AbortSignal, Withdrawal> | undefined;
// Opens and calls can overlap on one signal. A public listener can suppress
// a real abort or dispatch a synthetic one, so observe its private dependent.
export function callerWithdrawal(source: AbortSignal) {
  cancellations ??= new WeakMap();
  let caller = cancellations.get(source);
  if (!caller) {
    caller = new Withdrawal(AbortSignal.any([source]));
    cancellations.set(source, caller);
  }
  return caller;
}

// Suspend only for host discovery. Enter, project and hand off in the same
// continuation so there is no intermediate promise carrying an unowned service.
export async function acquireFresh<T extends object, V extends object>(
  binding: Binding<T>,
  expose: (owner: Owner<T>) => V,
  source?: AbortSignal,
): Promise<BindingResult<V>> {
  let signal: Withdrawal | undefined;
  try {
    signal = source && callerWithdrawal(source);
  } catch (cause) {
    return failure("failed", [], [cause], "Pass controller.signal or omit the signal.");
  }
  const owner = acquisition(expose, signal);
  for (const route of routesOf(binding)) {
    if (signal?.aborted) break;
    try {
      const check = discover(route);
      const blocked = typeof check === "object" ? await waitForCheck(check, signal) : check;
      // Loading follows a check at once, and a cold process then does both in one long turn.
      if (typeof check === "object" && blocked === undefined) await new Promise<void>(afterTimers);
      if (signal?.aborted) break;
      // Discovery may have yielded or called the host since the first check.
      const denied = blocked === undefined && route.authorize && !route.authorize();
      const result = owner.attempt(route, denied ? deniedReason : blocked);
      if (result) return result;
    } catch (cause) {
      return owner.checkFailed(route, cause);
    }
  }
  return owner.unavailable();
}

function acquisition<T extends object, V extends object>(
  expose: (owner: Owner<T>) => V,
  signal?: Withdrawal,
) {
  const steps: Attempt[] = [];
  const causes: unknown[] = [];

  function checkFailed(route: Route<T>, cause: unknown) {
    steps.push({ route: route.label, status: "check failed" });
    causes.push(cause);
    return unavailable("failed");
  }

  function unavailable(kind?: OpenFailure["kind"]) {
    // Withdrawal can follow a failed check or startup. Keep that failure first.
    if (signal?.aborted) causes.push(signal.reason);
    return failure(kind ?? (signal?.aborted ? "cancelled" : "refused"), steps, causes);
  }

  /** The service, the end of the search, or nothing: this route was not entered, try the next. */
  function attempt(route: Route<T>, blocked: string | undefined) {
    if (blocked !== undefined) {
      steps.push({ route: route.label, status: "blocked", reason: blocked });
      causes.push(new Error(route.file ? `${blocked}: ${route.file}` : blocked));
      return;
    }
    if (signal?.aborted) return unavailable();
    let acquired: Acquisition | undefined;
    let status: "failed" | "cancelled" = "cancelled";
    try {
      acquired = route.acquire();
      if (!signal?.aborted) {
        const methods = route.project(acquired.exports);
        if (isPromise(methods)) {
          const { release } = acquired;
          acquired = undefined;
          pendingWork(methods, release);
        }
        const value = expose({
          methods,
          callerMethods: acquired.callerMethods,
          release: acquired.release,
          authorize: route.authorize,
          later: route.later,
        });
        if (route.authorize && !route.authorize())
          throw explained("Permission revoked during open.");
        if (!signal?.aborted) {
          steps.push({ route: route.label, status: "ready" });
          return Object.freeze({
            ok: true,
            value,
            route: route.label,
            steps: published(steps),
          } as const);
        }
      }
    } catch (cause) {
      causes.push(cause);
      status = "failed";
    }
    // Release can withdraw the caller too, and then throw anything, even undefined.
    let cleanup: { cause: unknown } | undefined;
    try {
      acquired?.release?.();
    } catch (cause) {
      cleanup = { cause };
      status = "failed";
    }
    steps.push({ route: route.label, status });
    if (signal?.aborted) causes.push(signal.reason);
    if (cleanup) causes.push(cleanup.cause);
    return failure(status, steps, causes);
  }
  return { attempt, checkFailed, unavailable };
}
