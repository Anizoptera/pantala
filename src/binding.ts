import { acquire, alternatives, failure, hostBinding } from "./acquire";
import { addon, library } from "./native";

// An installed producer supplies a projection, never an open or cleanup loop.
// Only a read-only check on an abandonable acquisition may return this value.
export const incompatible = Symbol("incompatible producer");
declare const service: unique symbol;
export interface Binding<T extends object> {
  readonly [service]: T;
}
export type Attempt = Readonly<
  { route: string } & (
    | { status: "blocked"; reason: string }
    | { status: "ready" | "refused" | "failed" | "check failed" | "cancelled" }
  )
>;
export type OpenFailure = Error & {
  readonly kind: "refused" | "failed" | "cancelled";
  readonly effect: "uncertain" | "none";
  readonly causes: readonly unknown[];
};
export type BindingResult<T> = (
  | { readonly ok: true; readonly value: T; readonly route: string }
  | { readonly ok: false; readonly error: OpenFailure }
) & { readonly steps: readonly Attempt[] };

type SyncMethods<T> = {
  [K in keyof T]: K extends "close" | "then"
    ? never
    : T[K] extends (...args: never[]) => infer R
      ? Extract<R, PromiseLike<unknown>> extends never
        ? T[K]
        : never
      : never;
};
type Projection<T extends object> = (
  exports: unknown,
) => (T & SyncMethods<T>) | typeof incompatible;
export type NativeSymbols = Readonly<
  Record<
    string,
    | { readonly args: readonly string[]; readonly returns: string }
    | { readonly arguments: readonly string[]; readonly return: string }
    | { readonly parameters: readonly string[]; readonly result: string }
  >
>;

export function nativeAddon<T extends object>(file: string, project: Projection<T>): Binding<T> {
  const host = addon(file);
  return hostBinding("Node-API", host.acquire, project, host);
}

export function nativeLibrary<T extends object>(
  file: string,
  symbols: NativeSymbols,
  project: Projection<T>,
): Binding<T> {
  const host = library(file, symbols);
  return hostBinding("FFI", host.acquire, project, host);
}

export function prefer<T extends object>(
  first: Binding<T>,
  second: Binding<NoInfer<T>>,
  ...rest: Binding<NoInfer<T>>[]
): Binding<T> {
  return alternatives([first, second, ...rest]);
}

export function cachedBinding<T extends object>(
  binding: Binding<T>,
  onRecovery?: (steps: readonly Attempt[]) => void,
): () => BindingResult<T> {
  // Reserve before discovery. A native initializer may call back into this very
  // reader. Neither that call nor a reporter can own the outer attempt.
  let settled: BindingResult<T> | undefined;
  let opening = false;
  return () => {
    if (settled) return settled;
    if (opening) return failure("failed", [], [new Error("Reentrant binding open.")]);
    opening = true;
    try {
      settled = acquire(binding, incompatible, "cached");
    } finally {
      opening = false;
    }
    if (settled.ok && settled.steps.length > 1 && onRecovery) {
      try {
        onRecovery(settled.steps);
      } catch {
        /* Reporting cannot undo publication. */
      }
    }
    return settled;
  };
}

export async function openService<T extends object>(
  binding: Binding<T>,
  signal?: AbortSignal,
): Promise<BindingResult<T & { close(): void }>> {
  return acquire(binding, incompatible, "fresh", signal);
}
