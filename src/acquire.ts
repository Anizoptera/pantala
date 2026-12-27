import type { Binding, BindingResult, Attempt, OpenFailure, incompatible } from "./binding";
import type { Owner } from "./ownership";
import { exposeCached } from "./ownership";
import { isPromise, pendingWork, releaseOnce } from "./release";
import { checkFiles } from "./native";
import { explained, explanation } from "./explained";
import { stopRetry } from "./retry";
import type { Discovery, DiscoveryState } from "./withdrawal";
import { waitForCheck, Withdrawal } from "./withdrawal";

type Acquisition = { exports: unknown; release?: () => void };
// JS can throw any value, including undefined.
export type ReleaseFailure = { cause: unknown };
// Only read-only discovery may outlive a withdrawal. A synchronous attempt
// must finish rollback before anyone can report what happened.
export type Opening = DiscoveryState & {
  steps: Attempt[];
  causes: unknown[];
  settleWithdrawals(): void;
  cleanup?: ReleaseFailure | undefined;
};

type Route<T> = {
  label: string;
  // A sibling already owns startup. Stop this request without poisoning the cache.
  acquire: () => Acquisition | null;
  project: (exports: unknown) => T | typeof incompatible;
  check?: (deferredFiles?: string[]) => string | undefined;
  checkAsync?: () => Discovery;
  authorize?: () => boolean;
  /** Promises are ordinary answers here. Keep the owner until they settle. */
  later?: boolean;
};

// The public plan is opaque. No client can replace an adapter, obtain the raw
// entry point or manufacture a clean refusal by returning a lookalike object.
type Offers<T> = {
  routes: readonly Route<T>[];
  cached<R>(attempt: (route: Route<T>) => R | undefined): R | undefined;
};
const installations = new WeakMap<object, Offers<object>>();
function plan<T extends object>(offers: Offers<T>): Binding<T> {
  const binding = Object.freeze({});
  installations.set(binding, offers);
  return binding as Binding<T>;
}

function offersFor<T extends object>(binding: Binding<T>) {
  const offers = installations.get(binding);
  if (!offers) throw new TypeError("Use a binding created by this installation.");
  return offers as Offers<T>;
}

export function hostBinding<T extends object>(
  label: string,
  acquire: Route<T>["acquire"],
  project: Route<T>["project"],
  options: Pick<Route<T>, "check" | "checkAsync" | "authorize" | "later"> = {},
): Binding<T> {
  // Callers pass a whole host adapter as options, and it has its own acquire.
  const route = { ...options, label, acquire, project };
  return plan({ routes: [route], cached: (attempt) => attempt(route) });
}

/** The same routes, with `adapt` run on each opened instance. It then owns the release. */
export function adapted<T extends object>(
  binding: Binding<T>,
  adapt: (exports: unknown, release: () => void) => Required<Acquisition>,
) {
  return alternatives(
    offersFor(binding).routes.map((route) =>
      hostBinding(
        route.label,
        () => {
          const opened = route.acquire();
          return opened && adapt(opened.exports, opened.release ?? (() => {}));
        },
        route.project,
        route,
      ),
    ),
  );
}

export function alternatives<T extends object>(bindings: Binding<T>[]) {
  // Flatten before opening. An outer choice must see a failed inner rollback,
  // and a repeated branch must not give an acquisition another attempt.
  const offers = new Set<Route<T>>();
  for (const binding of bindings) for (const offer of offersFor(binding).routes) offers.add(offer);
  const ordered = [...offers];
  return plan<T>({
    routes: ordered,
    cached(attempt) {
      for (const route of ordered) {
        const result = attempt(route);
        if (result !== undefined) return result;
      }
    },
  });
}

/** One binding per route, in order. */
export const eachRoute = <T extends object>(binding: Binding<T>) =>
  offersFor(binding).routes.map((route) =>
    plan<T>({ routes: [route], cached: (attempt) => attempt(route) }),
  );

function history(steps: readonly Attempt[]) {
  // Shared handoffs can fail after publication froze the same attempt list.
  if (Object.isFrozen(steps)) return steps;
  for (const step of steps) Object.freeze(step);
  return Object.freeze(steps);
}

export function failure(
  kind: OpenFailure["kind"],
  steps: readonly Attempt[],
  causes: unknown[],
  next = kind === "failed"
    ? (explanation(causes) ?? "Read error.causes for the reason.") +
      " Do not retry before checking effects and ownership."
    : kind === "cancelled"
      ? "Opening cancelled. Check effects before retrying."
      : "Check prerequisites and compatibility.",
) {
  // Only a clean refusal permits another attempt. A failed startup or
  // a ready service lost in handoff is therefore always last.
  const last = steps.at(-1)?.status;
  const effect: OpenFailure["effect"] =
    last === "failed" || last === "cancelled" || last === "ready" ? "uncertain" : "none";
  // One abort can wake many callers between routes. Only failures and
  // uncertain effects need a stack before anyone reads the result.
  let diagnostic: OpenFailure | undefined;
  if (kind === "cancelled" && effect === "none") {
    return Object.freeze({
      ok: false,
      get error() {
        return readError();
      },
      steps: history(steps),
    } as const);
  }
  return Object.freeze({ ok: false, error: readError(), steps: history(steps) } as const);

  function readError() {
    if (diagnostic) return diagnostic;
    let detail = "";
    for (const step of steps) {
      if (detail) detail += ", ";
      detail += step.route + " " + step.status;
      if (step.status === "blocked") detail += " (" + step.reason + ")";
    }
    // The formatter receives the error before freeze finishes. It must not
    // be able to change what took effect or advise an unsafe retry.
    const error = new Error();
    Object.defineProperty(error, "message", { value: detail ? detail + ". " + next : next });
    Object.defineProperty(error, "kind", { value: kind, enumerable: true });
    Object.defineProperty(error, "effect", { value: effect, enumerable: true });
    // An opaque native cause can expose file paths or run code when serialized.
    // Cache before freeze so a reentrant formatter sees the same error.
    diagnostic = Object.defineProperty(error, "causes", {
      value: Object.freeze(causes),
    }) as OpenFailure;
    if (kind !== "refused") stopRetry(diagnostic);
    try {
      Object.freeze(diagnostic);
    } catch {
      // Bun calls the application's stack formatter during freeze. If it throws,
      // Bun installs a fallback stack but leaves the error writable. Finish
      // freezing that same error so reporting cannot strand a waiting caller.
      Object.freeze(diagnostic);
    }
    return diagnostic;
  }
}

const deniedReason = "permission denied";
export function reuse<T extends object>(binding: Binding<T>, settled: BindingResult<T>) {
  // Only a live grant can invalidate a pinned installation. Keep the registered
  // host even across revocation. A denial before acquisition owns nothing.
  if (!settled.ok) {
    if (settled.error.kind === "refused") {
      for (const [i, step] of settled.steps.entries()) {
        if (step.status !== "blocked" || step.reason !== deniedReason) continue;
        try {
          if (offersFor(binding).routes[i]?.authorize?.()) return undefined;
        } catch (cause) {
          return failure("failed", [{ route: step.route, status: "check failed" }], [cause]);
        }
      }
    }
    return settled;
  }
  return deniedHandoff(binding, settled.steps, "reuse", failure) ?? settled;
}

export function deniedHandoff<T extends object, R>(
  binding: Binding<T>,
  steps: readonly Attempt[],
  phase: "open" | "reuse",
  deny: (kind: "refused" | "failed", steps: readonly Attempt[], causes: unknown[]) => R,
) {
  const route = offersFor(binding).routes[steps.length - 1];
  if (route?.authorize) {
    try {
      if (route.authorize()) return;
    } catch (cause) {
      if (phase === "open") return deny("failed", steps, [cause]);
      return deny("failed", [{ route: route.label, status: "check failed" }], [cause]);
    }
    // Startup already ran on initial publication. A denial on reuse
    // blocks a new borrower without executing the producer again.
    if (phase === "open") return deny("failed", steps, [explained("Permission denied.")]);
    return deny("refused", [{ route: route.label, status: "blocked", reason: deniedReason }], []);
  }
}

export function acquireCached<T extends object>(
  binding: Binding<T>,
  mismatch: typeof incompatible,
): BindingResult<T> | { pending: BindingResult<T> } {
  const owner = acquisition<T, T>(mismatch, exposeCached);
  const result = offersFor(binding).cached((route) => {
    try {
      const denied = route.authorize && !route.authorize();
      const attempt = owner.attempt(route, denied ? deniedReason : route.check?.());
      return attempt === null ? { pending: owner.busy(route) } : attempt;
    } catch (cause) {
      return owner.checkFailed(route, cause);
    }
  });
  return result ?? owner.unavailable();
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

export function openingSignal(source?: AbortSignal) {
  if (source === undefined) return;
  // Validate before starting discovery (a rejected compile needs a reader)
  // and before lending an existing instance to an uncancellable caller.
  try {
    const caller = callerWithdrawal(source);
    return caller.aborted ? failure("cancelled", [], [caller.reason]) : caller;
  } catch (cause) {
    return failure("failed", [], [cause], "Pass controller.signal or omit the signal.");
  }
}

// Suspend only for host discovery. Enter, project and hand off in the same
// continuation so there is no intermediate promise carrying an unowned service.
// Only a caller supplying a sharing group can get its unfinished history back.
export async function acquireFresh<
  T extends object,
  V extends object,
  Group extends Opening = never,
>(
  binding: Binding<T>,
  mismatch: typeof incompatible,
  expose: (owner: Owner<T>) => V,
  signal?: Withdrawal,
  opening?: Group,
): Promise<BindingResult<V> | NoInfer<Group>> {
  const owner = acquisition(mismatch, expose, signal, opening);
  for (const route of offersFor(binding).routes) {
    if (signal?.aborted) break;
    try {
      const check = discover(route);
      // The host can cancel a borrower and then throw. Only the wait on
      // a returned prerequisite can safely outlive that borrower.
      opening?.settleWithdrawals();
      let blocked: string | undefined;
      if (typeof check === "object") {
        blocked = await waitForCheck(check, signal, opening);
        if (opening) opening.awaitingCheck = false;
      } else blocked = check;
      if (signal?.aborted) break;
      // Discovery may have yielded or called the host since the first check.
      const denied = blocked === undefined && route.authorize && !route.authorize();
      // A caller lost during authorization never joined the sibling's startup.
      opening?.settleWithdrawals();
      const result = owner.attempt(route, denied ? deniedReason : blocked);
      if (result === null) return owner.busy(route);
      // Only a clean refusal ends this attempt here. A ready service can
      // still need rollback if no borrower accepts it during publication.
      if (result) return result;
      opening?.settleWithdrawals();
    } catch (cause) {
      if (opening) opening.awaitingCheck = false;
      return owner.checkFailed(route, cause);
    }
  }
  return owner.unavailable();
}

function acquisition<T extends object, V extends object, Group extends Opening = never>(
  mismatch: typeof incompatible,
  expose: (owner: Owner<T>) => V,
  signal?: Withdrawal,
  opening?: Group,
) {
  const steps = opening?.steps ?? [];
  const causes = opening?.causes ?? [];

  function checkFailed(route: Route<T>, cause: unknown) {
    steps.push({ route: route.label, status: "check failed" });
    causes.push(cause);
    return unavailable("failed");
  }

  function unavailable(kind?: OpenFailure["kind"], cleanup?: ReleaseFailure) {
    // Withdrawal can follow a failed check or startup. Keep that failure
    // first. Shared borrowers insert their own reasons at delivery.
    const aborted = signal?.aborted;
    if (opening && cleanup) opening.cleanup = cleanup;
    // Nobody can receive a group error after the last withdrawal.
    // Freeze the shared history once for all private reports.
    if (opening && aborted) {
      history(steps);
      return opening;
    }
    if (aborted) causes.push(signal.reason);
    if (cleanup && opening) return failure("failed", steps, [...causes, cleanup.cause]);
    if (cleanup) causes.push(cleanup.cause);
    return failure(kind ?? (aborted ? "cancelled" : "refused"), steps, causes);
  }

  function attempt(route: Route<T>, blocked: string | undefined) {
    if (blocked !== undefined) {
      steps.push({ route: route.label, status: "blocked", reason: blocked });
      causes.push(new Error(blocked));
      return;
    }
    if (signal?.aborted) return unavailable();
    let acquired: Acquisition | undefined;
    let status: "failed" | "refused" | "cancelled" = "refused";
    try {
      const current = route.acquire();
      if (current === null) return null;
      acquired = current;
      const methods = signal?.aborted ? mismatch : route.project(acquired.exports);
      if (isPromise(methods)) {
        const release = acquired.release;
        acquired = undefined;
        pendingWork(methods, release && (() => releaseOnce(release)));
      }
      if (methods !== mismatch && !signal?.aborted) {
        const value = expose({
          methods,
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
            steps: history(steps),
          } as const);
        }
      }
      if (!signal?.aborted) causes.push(new Error("Incompatible producer."));
    } catch (cause) {
      causes.push(cause);
      status = "failed";
    }

    // Roll back once, outside the acquisition catch. Release itself can
    // withdraw a caller, then throw any value (including undefined).
    let cleanup: ReleaseFailure | undefined;
    try {
      if (acquired?.release) releaseOnce(acquired.release);
    } catch (cause) {
      cleanup = { cause };
    }
    if (cleanup) status = "failed";
    else if (status === "refused" && signal?.aborted) status = "cancelled";
    steps.push({ route: route.label, status });
    if (status !== "refused") return unavailable(status, cleanup);
  }
  function busy(route: Route<T>) {
    return checkFailed(route, explained("Registration still in progress."));
  }
  return { attempt, busy, checkFailed, unavailable };
}
