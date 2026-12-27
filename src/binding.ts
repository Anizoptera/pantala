import {
  acquireCached,
  acquireFresh,
  alternatives,
  deniedHandoff,
  eachRoute,
  failure,
  hostBinding,
  openingSignal,
  reuse,
} from "./acquire";
import { addon, library } from "./native";
import { moduleBinding } from "./wasm";
import { moduleStopped } from "./calls-failures";
import { explained } from "./explained";
import { stopRetry } from "./retry";
import { addonCallsBinding, nativeCallsBinding, wasmCallsBinding } from "./calls-hosts";
import { joinedTable } from "./calls-tables";
import { bunValues, nodeValues } from "./host-values";
import { share } from "./share";
import { exposeFresh } from "./ownership";
import { isPromise } from "./release";

// An installed producer supplies a projection, never an open or cleanup loop.
// Only a read-only check on an abandonable acquisition may return this value.
export const incompatible = Symbol("incompatible producer");
declare const serviceType: unique symbol;
declare const callTypes: unique symbol;
// Keep the mapped calls inline on a separate intersection member. Comparing
// T alone or through a generic wrapper can admit narrower method inputs.
// Check the whole argument tuple and box void to forbid arbitrary replies.
export type Binding<T extends object> = { readonly [serviceType]: T } & {
  readonly [callTypes]: {
    [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (args: A) => [R] : never;
  };
};
/**
 * Lets `using` close it. Empty in a project whose `lib` does not know `Symbol.dispose`, where naming
 * the symbol would not compile.
 */
export type ClosedByUsing = SymbolConstructor extends { readonly dispose: infer Key extends symbol }
  ? { readonly [K in Key]: () => void }
  : unknown;

/** What its caller has to close. */
export type Closable = { close(): void } & ClosedByUsing;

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

// Node-only projects can use native bindings without loading DOM declarations.
type ImportedMemory = typeof globalThis extends { WebAssembly: { Memory: { prototype: infer M } } }
  ? M
  : never;
type CompiledModule = typeof globalThis extends {
  WebAssembly: { Module: { prototype: infer M } };
}
  ? // Its declaration is empty, so without this a promise or a buffer would pass for one.
    M & { readonly then?: never; readonly byteLength?: never }
  : never;
/**
 * A WebAssembly build: its bytes, or a `WebAssembly.Module`. Cloudflare Workers hand out only the
 * latter. A browser gets it from `await WebAssembly.compileStreaming(fetch(url))`, which compiles
 * while it downloads. A module does not tell its signatures, so only names are checked then.
 */
export type WasmSource = Uint8Array | CompiledModule;
type Scalar = "i32" | "i64" | "f32" | "f64";
export type WasmSignature = {
  readonly parameters: readonly Scalar[];
  readonly result: Scalar | "void";
};
type Value<S> = S extends "i64" ? bigint : S extends "void" ? void : number;
type ArgumentsFor<P extends readonly Scalar[]> = { -readonly [K in keyof P]: Value<P[K]> };
type WasmMethods<E extends Record<string, WasmSignature>> = {
  [K in keyof E]: (...args: ArgumentsFor<E[K]["parameters"]>) => Value<E[K]["result"]>;
};
export type WasmCallback<S extends WasmSignature = WasmSignature> = S & {
  readonly call: (...args: ArgumentsFor<S["parameters"]>) => Value<S["result"]>;
  readonly failure: Value<S["result"]>;
};
export type WasmImports = Readonly<
  Record<
    string,
    Readonly<
      Record<
        string,
        (WasmSignature & { call: (...args: never[]) => unknown; failure: unknown }) | ImportedMemory
      >
    >
  >
>;
// A contextual void return accepts async functions. Check the actual return
// type before widening the callback to its declared signature.
type ImportCheck<F> = F extends WasmSignature & { call: (...args: never[]) => infer R }
  ? [R] extends [Value<F["result"]>]
    ? WasmCallback<F>
    : never
  : ImportedMemory;
type HostImports<I extends WasmImports> = {
  [M in keyof I]: {
    [K in keyof I[M]]: ImportCheck<I[M][K]>;
  };
};

export function wasmBinding<
  const E extends Record<string, WasmSignature>,
  const I extends WasmImports,
>(source: WasmSource, exports: E, imports?: I & HostImports<I>): Binding<WasmMethods<E>>;
export function wasmBinding<
  const E extends Record<string, WasmSignature>,
  const I extends WasmImports,
  T extends object,
>(
  source: WasmSource,
  exports: E,
  imports: I & HostImports<I>,
  project: (methods: WasmMethods<E>) => T & SyncMethods<T>,
): Binding<T>;
export function wasmBinding<E extends Record<string, WasmSignature>>(
  source: WasmSource,
  exports: E,
  imports: WasmImports = {},
  project?: (methods: WasmMethods<E>) => object,
): Binding<object> {
  return moduleBinding(source, exports, imports, (raw) => {
    // The engine and the signature check establish these methods before
    // handoff. Startup may already have written shared memory, so even a
    // native mismatch sentinel from JS must stop selection.
    const methods = raw as WasmMethods<E>;
    const service = project ? project(methods) : methods;
    if (typeof service !== "object" || service === null)
      throw new TypeError("Return Wasm service methods.");
    return service;
  });
}

export function nativeAddon<T extends object>(file: string, project: Projection<T>): Binding<T> {
  const host = addon(file);
  return hostBinding("Node-API", host.acquire, project, host);
}

export function bunHostValues<T extends object>(
  file: string,
  bridge: { shim: string; address: string },
  project: Projection<T>,
): Binding<T> {
  const host = bunValues(file, bridge);
  return hostBinding("Bun host values", host.acquire, project, host);
}

export function nodeHostValues<T extends object>(
  file: string,
  bridge: { bridge: string; abi: string; register: string; name: string },
  project: Projection<T>,
): Binding<T> {
  const host = nodeValues(file, bridge, incompatible);
  return hostBinding<T>(
    "Node host values",
    host.acquire,
    (raw) => (raw === incompatible ? incompatible : project(raw)),
    host,
  );
}

export function nativeLibrary<T extends object>(
  file: string,
  symbols: NativeSymbols,
  project: Projection<T>,
): Binding<T> {
  const host = library(file, symbols);
  return hostBinding("FFI", host.acquire, project, host);
}

/** How one generated method encodes its arguments and reads its answer. */
/** The Rust number whose typed array carries the values. */
export type ArrayForm = "u8" | "i8" | "u16" | "i16" | "u32" | "i32" | "f32" | "f64";

export type CallForm = {
  readonly name: string;
  /** How each argument crosses. A lone string is bare text. */
  readonly takes: readonly ("text" | "json" | "function" | ArrayForm)[];
  readonly returns: "nothing" | "text" | "json" | "object" | "stream" | ArrayForm;
  /** Whether the answer is a result object. */
  readonly fails: boolean;
  /** The class that has this method. */
  readonly on?: string;
  /** The class of the object or stream it returns. */
  readonly object?: string;
  /** Whether it returns a promise. */
  readonly later?: true;
  /** Whether it cleans up after a cancellation and then still answers. */
  readonly endsItself?: true;
  /** Whether it starts at once, however many calls run. */
  readonly unlimited?: true;
  /** Whether bytes or big integers can lie inside its arguments. */
  readonly packs?: true;
};
/** One module of a joined table. */
type CallPart = {
  readonly name: string;
  readonly symbol: string;
  readonly types: number;
  readonly limit?: number | undefined;
  readonly inputLimit?: number | undefined;
  /** Where its calls start in the table. */
  readonly first: number;
};
/** Generated by `#[native_boundary::calls::export]`. Never write one by hand. */
export type CallTable<T extends object> = {
  readonly symbol: string;
  /** Changes with every field of every type in the signatures. */
  readonly types: number;
  /** Whether anything outlives a call: an object, a later answer or a function argument. */
  readonly port: boolean;
  /** How many async calls run at once. Further ones wait. */
  readonly limit?: number;
  /**
   * How many bytes of arguments the async calls that have not ended may hold, 256 MB by default. The
   * next call is refused with `effect: "none"`. Set your own with `{ ...table, inputLimit }`.
   */
  readonly inputLimit?: number;
  readonly calls: readonly CallForm[];
  /** The modules `joinCalls` put together. */
  readonly parts?: readonly CallPart[];
  /** Carries the interface for inference. Never set. */
  readonly [serviceType]?: (service: T) => T;
};

/** A table whose Rust module promises that no call depends on an earlier one. */
export type StatelessTable<T extends object> = CallTable<T> & { readonly stateless: true };

/**
 * Open several modules of one library as one service, `{ first, second }`. An object from one can be
 * passed to another, and closing the service closes all of them.
 */
export function joinCalls<T extends Record<string, object>>(tables: {
  readonly [Name in keyof T]: CallTable<T[Name]>;
}): CallTable<T> {
  return joinedTable(tables) as CallTable<T>;
}

/** Offer a generated service from a Rust library through FFI. */
export function nativeCalls<T extends object>(file: string, table: CallTable<T>): Binding<T> {
  return nativeCallsBinding(file, table);
}

/**
 * Offer the same generated service from a Node-API addon, for a host without FFI. `serve` names the
 * addon's function that forwards to the module's `serve_call`.
 *
 * If this thread already uses the addon, return its exports from `exportsInUse`. Without it the file
 * is loaded again, and a runtime that keeps state per environment may not survive the second one.
 */
export function addonCalls<T extends object>(
  file: string,
  serve: string,
  table: CallTable<T>,
  exportsInUse?: () => object,
): Binding<T> {
  return addonCallsBinding(file, serve, table, exportsInUse);
}

/**
 * Offer the same generated service from a WebAssembly build. Pass a function that reads it, and it
 * runs only when this route is needed.
 */
export function wasmCalls<T extends object>(
  source: WasmSource | (() => WasmSource),
  table: CallTable<T>,
): Binding<T> {
  return wasmCallsBinding(source, table);
}

/** The builds of one Rust library that you ship. Leave out the others, or pass `undefined`. */
export type ServiceBuilds = {
  /** The absolute path of the library. */
  readonly native?: string | undefined;
  /** What `addonCalls` takes. */
  readonly addon?:
    | {
        readonly file: string;
        readonly serve: string;
        readonly exportsInUse?: (() => object) | undefined;
      }
    | undefined;
  /** What `wasmCalls` takes. */
  readonly wasm?: WasmSource | (() => WasmSource) | undefined;
};

/**
 * Offer the supplied builds in the default order for this host and callback contract.
 * Use `prefer` for a different order.
 */
export function offerBuilds<T extends object>(
  table: CallTable<T>,
  builds: ServiceBuilds,
): Binding<T> {
  const { native, wasm } = builds;
  const offers: Binding<T>[] = [];
  if (native !== undefined) offers.push(nativeCalls(native, table));
  if (builds.addon) {
    const { file, serve, exportsInUse } = builds.addon;
    // The addon led FFI on small Node calls, but cannot run a function before the call returns.
    // Permission and actual availability are checked on open.
    const node = typeof Bun === "undefined" && !("Deno" in globalThis);
    const first =
      node && !table.calls.some(({ later, takes }) => !later && takes.includes("function"));
    offers.splice(first ? 0 : offers.length, 0, addonCalls(file, serve, table, exportsInUse));
  }
  // This build polls on the JS thread. It can still serve callbacks an addon refuses.
  if (wasm) offers.push(wasmCalls(wasm, table));
  if (!offers.length) throw new TypeError("Name at least one build: `native`, `addon` or `wasm`.");
  return alternatives(offers);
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
    if (opening) return failure("failed", [], [explained("Reentrant binding open.")]);
    opening = true;
    try {
      if (settled) {
        const current = reuse(binding, settled);
        if (current) return current;
      }
      const result = acquireCached(binding, incompatible);
      if ("pending" in result) return result.pending;
      settled = result;
    } finally {
      opening = false;
    }
    if (settled.ok && settled.steps.length > 1 && onRecovery) {
      try {
        // TypeScript accepts async reporters in a void slot. An unobserved
        // rejection could end the process after a successful recovery.
        const report: unknown = onRecovery(settled.steps);
        if (isPromise(report)) Promise.prototype.then.call(report, undefined, () => {});
      } catch {
        /* Reporting cannot undo publication. */
      }
      return deniedHandoff(binding, settled.steps, "open", failure) ?? settled;
    }
    return settled;
  };
}

const unanswered = (name: string, errors: Error[], effect: OpenFailure["effect"]) =>
  Object.assign(
    // Each is an opening of this library, so its message names no path.
    new AggregateError(
      errors,
      `${name} did not run. ${errors.map(({ message }) => message).join(" ")}`,
    ),
    { effect },
  );

/**
 * Call a stateless service without opening it. Each call takes the first binding that can run it,
 * so a revoked permission or a stopped module costs no call. A binding that was missing is passed
 * over while another one answers, and looked for again before a call fails.
 */
export function statelessService<T extends object>(
  table: StatelessTable<T>,
  ...bindings: [Binding<NoInfer<T>>, ...Binding<NoInfer<T>>[]]
): T {
  if (table.stateless !== true || !bindings.length)
    throw new TypeError(
      "Pass a table from `#[calls::export(stateless)]` and at least one binding.",
    );
  // A reader settles on one route. Give each its own, or a composed binding could never move on.
  const routes = bindings
    .flatMap(eachRoute)
    .map((binding) => ({ binding, read: cachedBinding(binding), loaded: false }));
  // Opening can call back into this service. Only the outermost call may start over.
  let opening = false;
  function run(name: string, args: unknown[], again = opening): unknown {
    const errors: Error[] = [];
    for (const route of routes) {
      const { read, binding } = route;
      const outer = opening;
      opening = true;
      const opened = read();
      opening = outer;
      if (!opened.ok) {
        errors.push(opened.error);
        // Keep why the others were passed over.
        if (opened.error.effect !== "none")
          throw stopRetry(unanswered(name, errors, opened.error.effect));
        if (opened.error.kind === "refused") continue;
        break;
      }
      route.loaded = true;
      const restart = (error: unknown) => {
        if (!moduleStopped(error)) throw error;
        // An overlapping call may have replaced it already.
        if (route.read === read) {
          route.read = cachedBinding(binding);
          route.loaded = false;
        }
        return run(name, args);
      };
      try {
        const method = Reflect.get(opened.value, name) as (...args: unknown[]) => unknown;
        const answer = method(...args);
        return isPromise(answer) ? answer.catch(restart) : answer;
      } catch (error) {
        return restart(error);
      }
    }
    if (again) throw unanswered(name, errors, "none");
    // A reader keeps its refusal. Nothing ran, so whatever was missing may be there by now.
    // A loaded library stays: its reader asks for the permission it lost on every call.
    for (const route of routes) if (!route.loaded) route.read = cachedBinding(route.binding);
    return run(name, args, true);
  }
  const service: Record<string, unknown> = Object.create(null);
  for (const { name } of table.calls) service[name] = (...args: unknown[]) => run(name, args);
  return Object.freeze(service) as T;
}

export function openService<T extends object>(
  binding: Binding<T>,
  signal?: AbortSignal,
): Promise<BindingResult<T & Closable>> {
  const cancellation = openingSignal(signal);
  if (cancellation && "error" in cancellation) return Promise.resolve(cancellation);
  return acquireFresh(binding, incompatible, exposeFresh, cancellation);
}

export function shareService<T extends object>(
  binding: Binding<T>,
): (signal?: AbortSignal) => Promise<BindingResult<T & Closable>> {
  return share(binding, incompatible);
}
