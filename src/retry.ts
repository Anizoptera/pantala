// Keep the decision across cached rethrows without reading caller-controlled
// properties, retaining failures or changing the public error type.
let terminal: WeakSet<object> | undefined;
declare const noRetry: unique symbol;

export function stopRetry<T extends Error>(error: T): T {
  (terminal ??= new WeakSet()).add(error);
  return error;
}

export function retryStopped(error: unknown): error is Error & { readonly [noRetry]: true } {
  return typeof error === "object" && error !== null && terminal?.has(error) === true;
}
