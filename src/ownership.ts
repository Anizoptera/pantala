import { isPromise } from "./brands";
import { withEffect } from "./explained";
import { pendingWork, rollBack } from "./release";
import type { Closable } from "./binding";

// Generated services count every admission themselves, including calls through objects.
// The cached view must see a trap in the same instance before it reads another argument.
export type ServiceState = { phase: "open" | "closing" | "stopped" };
export const serviceState = new WeakMap<object, Readonly<ServiceState>>();

/**
 * Methods that need nothing around them, each with what it keeps open. They never return a promise
 * and say themselves what a failure proves. Anything around a call into C costs more than the call.
 */
export const selfContained = new WeakMap<Function, object>();

export type Owner<T> = {
  methods: T;
  callerMethods?: boolean | undefined;
  release: (() => void) | undefined;
  authorize: (() => boolean) | undefined;
  later?: boolean | undefined;
};

/** Shared by everything a caller has to close, so `using` works without a cost per object. */
export const closedByUsing: object | null = Symbol.dispose
  ? Object.freeze(
      Object.assign(Object.create(null), {
        [Symbol.dispose](this: { close(): void }) {
          this.close();
        },
      }),
    )
  : null;

export function requireAccess(authorize: Owner<object>["authorize"]) {
  if (authorize && !authorize())
    throw withEffect(new Error("Binding permission denied. Check the file grant."), "none");
}

// Cached readers never close. Pin the owner even for a detached method
// without charging each call for reservations it will never need.
export function exposeCached<T extends object>(owner: Owner<T>): T {
  const view = newView<T>();
  const state = serviceState.get(owner.methods);
  // A generated service asks itself, right before it enters. Asking takes longer than many calls.
  const authorize = state ? undefined : owner.authorize;
  eachMethod(owner.methods, (place, method) => {
    if (!authorize && selfContained.has(method)) return view.put(place, method);
    view.put(place, function (...args: unknown[]) {
      requireAccess(authorize);
      try {
        const result: unknown = Reflect.apply(method, owner.methods, args);
        if (isPromise(result) && !owner.later) pendingWork(result, () => owner);
        return result;
      } catch (failure) {
        throw withEffect(failure, "uncertain", owner.callerMethods);
      }
    });
  });
  const cached = view.done();
  if (state) serviceState.set(cached, state);
  return cached;
}

// The service and every admitted call count as a use. The last one to end releases the library, so
// closing inside a callback cannot unmap its own stack.
export function exposeFresh<T extends object>(owner: Owner<T>): T & Closable {
  let uses = 1;
  // Delaying a generated service's close here leaves its detached objects open during drain.
  const countsAdmissions = serviceState.has(owner.methods);
  const { callerMethods } = owner;
  // A method that was taken off a closed service must not keep the instance alive.
  let live: { owner: Owner<T>; calls: Function[] } | undefined = { owner, calls: [] };

  function invoke({ methods, release, later }: Owner<T>, method: Function, args: unknown[]) {
    const finish = () => {
      if (!--uses) release?.();
    };
    uses++;
    let result: unknown;
    try {
      result = Reflect.apply(method, methods, args);
    } catch (failure) {
      return rollBack(failure, finish);
    }
    if (isPromise(result)) {
      if (!later) pendingWork(result, finish);
      // A failed release has no caller left. Let it surface as an unhandled rejection.
      void result.then(finish, finish);
      return result;
    }
    // A reentrant close can leave this successful call responsible for cleanup.
    finish();
    return result;
  }

  const view = newView<T & Closable>(closedByUsing);
  eachMethod(owner.methods, (place, fn) => {
    // It asks for the grant, counts for nothing, and lets go of the service by itself.
    if (countsAdmissions && selfContained.has(fn)) return view.put(place, fn);
    const slot = live!.calls.push(fn) - 1;
    view.put(place, function (...args: unknown[]) {
      // A generated service asks itself, right before it enters.
      if (live && !countsAdmissions) requireAccess(live.owner.authorize);
      // Asking for the grant can close the service.
      if (!live) throw withEffect(new Error("Binding closed. Open a new service."), "none");
      try {
        if (countsAdmissions) return Reflect.apply(live.calls[slot]!, live.owner.methods, args);
        return invoke(live.owner, live.calls[slot]!, args);
      } catch (failure) {
        // Only what refused the call knows that nothing ran, and it said so.
        throw withEffect(failure, "uncertain", callerMethods);
      }
    });
  });
  view.put({ key: "close" }, () => {
    const held = live?.owner;
    live = undefined;
    if (held && !--uses) held.release?.();
  });
  return view.done();
}

/** Where a caller finds a method. The modules of a joined service are groups. */
type Place = { key: string | symbol; group?: string | symbol | undefined };

function newView<T>(inherits: object | null = null) {
  const view = Object.create(inherits);
  const groups = new Set<Record<string | symbol, unknown>>();
  return {
    put({ key, group }: Place, method: Function) {
      if (group === undefined) view[key] = method;
      else {
        groups.add((view[group] ??= Object.create(null)));
        view[group][key] = method;
      }
    },
    done(): T {
      for (const group of groups) Object.freeze(group);
      return Object.freeze(view);
    },
  };
}

function eachMethod(
  methods: object,
  bind: (place: Place, method: Function) => void,
  group?: string | symbol,
) {
  if (methods === null || typeof methods !== "object")
    throw new TypeError("Return a method object.");
  // Read descriptors once. Looking up methods on every call would allow the
  // producer to replace one after validation. Never assimilate a then getter.
  let count = 0;
  for (const key of Reflect.ownKeys(methods)) {
    const fn: unknown = Object.getOwnPropertyDescriptor(methods, key)?.value;
    // A group called then is an ordinary object. Only a callable then can assimilate the view.
    if (key === "then" && (!fn || typeof fn !== "object")) continue;
    if (key !== "close" && typeof fn === "function") bind({ key, group }, fn);
    else if (key !== "close" && group === undefined && typeof fn === "object" && fn)
      eachMethod(fn, bind, key);
    else throw new TypeError("Return own methods only. The binding owns close.");
    count++;
  }
  if (!count) throw new TypeError("Return at least one bound method.");
}
