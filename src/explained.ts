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

/** Preserve an ordinary error's identity. Frozen errors and thrown values still need an effect. */
export function withEffect(error: unknown, effect: "none" | "uncertain", nested = false): unknown {
  if (isNativeError(error)) {
    const own = Object.getOwnPropertyDescriptor(error, "effect");
    // An inner refusal says nothing about work the outer method already did.
    // Wrap it below so its own caller still sees the original effect.
    if ((!nested && own?.value === "none") || own?.value === "uncertain") return error;
    if (
      !own &&
      Reflect.defineProperty(error, "effect", {
        value: effect,
        writable: true,
        enumerable: true,
        configurable: true,
      })
    )
      return error;
  }
  return Object.assign(
    new Error(
      effect === "none" ? "The call did not run." : "The call may have run. Do not retry blindly.",
      { cause: error },
    ),
    { effect },
  );
}
