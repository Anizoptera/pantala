import type { CallForm } from "./binding";
import { isNativeError } from "./brands";
import { LOST, REFUSED } from "./calls-wire";
import { stopRetry } from "./retry";

// Nothing in this instance can run again. A new one can.
export const stopped = new WeakSet<object>();
export const moduleStopped = (error: unknown) => isNativeError(error) && stopped.has(error);

export function callFailure(message: string, effect: "none" | "uncertain", options?: ErrorOptions) {
  const error = Object.assign(new Error(message, options), { effect });
  return effect === "none" ? error : stopRetry(error);
}

// The low two bits describe the outcome. A negative length would count
// backwards from the end of the reusable buffer, exposing stale bytes.
export function receiptOutcome(packed: number) {
  if (!Number.isSafeInteger(packed) || packed < 0)
    throw callFailure("Invalid native call receipt. Do not retry.", "uncertain");
  return packed % 4;
}

// Keep the producer's explanation separate from exceptions raised while
// collecting the reply. This private value never crosses the public API.
export class ProducerFailure extends Error {}

// Only the producer can establish refusal. Even a nested call's genuine
// refusal says nothing about the outer call that failed during delivery.
export function replyFailure(name: string, outcome: number, cause: unknown) {
  if (outcome > LOST)
    return callFailure(name + " returned an unknown outcome. Do not retry.", "uncertain", {
      cause,
    });
  const refused = outcome === REFUSED;
  const message = name + (refused ? " did not run" : " ran, but its answer is lost");
  const effect = refused ? "none" : "uncertain";
  return isNativeError(cause) && cause instanceof ProducerFailure
    ? callFailure(message + ": " + cause.message, effect)
    : callFailure(message + ".", effect, { cause });
}

export function asError(cause: unknown, name: string) {
  return isNativeError(cause)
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
