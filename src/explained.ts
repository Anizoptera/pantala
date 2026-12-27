import { isNativeError } from "./brands";

// A caller may show only the message of a failed opening, so its message repeats these words. A
// loader's own error can name a private path and stays in `causes`.
let written: WeakMap<object, string> | undefined;

/** An error whose words this library wrote. `file` goes into the error and is never repeated. */
export function explained(words: string, file?: string, options?: ErrorOptions): Error {
  const error = new Error(file === undefined ? words : words + " File: " + file, options);
  (written ??= new WeakMap()).set(error, words);
  return error;
}

/** The first explanation among the causes. It reads no property, since a cause can run code. */
export function explanation(causes: readonly unknown[]): string | undefined {
  for (const cause of causes) {
    const words = typeof cause === "object" && cause !== null ? written?.get(cause) : undefined;
    if (words) return words;
  }
  return undefined;
}

/** Say what a failure proves, unless it says so itself. Changes nothing on a caller's frozen error. */
export function withEffect(error: unknown, effect: "none" | "uncertain"): unknown {
  if (isNativeError(error) && !("effect" in error)) Reflect.set(error, "effect", effect);
  return error;
}
