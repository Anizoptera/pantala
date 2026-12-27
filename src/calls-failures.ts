import type { CallForm } from "./binding";
import { isNativeError } from "./brands";
import { REFUSED } from "./calls-wire";

// Nothing in this instance can run again. A new one can.
export const stopped = new WeakSet<object>();
export const moduleStopped = (error: unknown) => isNativeError(error) && stopped.has(error);

export function callFailure(message: string, effect: "none" | "uncertain", options?: ErrorOptions) {
  return Object.assign(new Error(message, options), { effect });
}

// Keep the producer's explanation separate from exceptions raised while
// collecting the reply. This private value never crosses the public API.
export class ProducerFailure extends Error {}

// Only the producer can establish refusal. Even a nested call's genuine
// refusal says nothing about the outer call that failed during delivery.
export function replyFailure(name: string, outcome: number, cause: unknown) {
  const refused = outcome === REFUSED;
  const message = name + (refused ? " did not run" : " ran, but its answer is lost");
  const effect = refused ? "none" : "uncertain";
  return isNativeError(cause) && cause instanceof ProducerFailure
    ? callFailure(message + ": " + cause.message, effect)
    : callFailure(message + ".", effect, { cause });
}

/**
 * A refusal by another call stays in `cause`. On the call around it, which ran, it would
 * promise that nothing did. Never execute an effect getter while handling a callback failure.
 */
export function asError(cause: unknown, name: string) {
  return isNativeError(cause) && Object.getOwnPropertyDescriptor(cause, "effect")?.value !== "none"
    ? cause
    : new Error("A function passed to " + name + " threw.", { cause });
}

export function cancelled(form: CallForm, started: boolean, cause: unknown) {
  const error = callFailure(
    form.name + (started ? " was cancelled after it started." : " was cancelled before it ran."),
    started ? "uncertain" : "none",
    { cause },
  );
  return Object.assign(error, { name: "AbortError" });
}
