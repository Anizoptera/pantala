import {
  acquireCached,
  acquireFresh,
  alternatives,
  deniedHandoff,
  eachRoute,
  failure,
  isBinding,
  reuse,
  unavailableBinding,
} from "./acquire";
import { moduleBinding } from "./wasm";
import { explained, withEffect } from "./explained";
import {
  addonCallsBinding,
  nativeCallsBinding,
  ownAddonBinding,
  wasmCallsBinding,
} from "./calls-hosts";
import { joinedTable, partsOf } from "./calls-tables";
import { fileHere } from "./files";
import { exposeFresh, serviceState } from "./ownership";
import { isPromise } from "./brands";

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
    | { status: "ready" | "failed" | "check failed" | "cancelled" }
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
 * while it downloads. A module exposes names and kinds but hides scalar signatures.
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
  return moduleBinding(source, exports, imports, (raw, instance) => {
    // The engine and the signature check establish these methods before
    // handoff. Startup may already have written shared memory, so even a
    // native mismatch sentinel from JS must stop selection.
    const methods = raw as WasmMethods<E>;
    instance.callerMethods = !!project;
    const service = project ? project(methods) : methods;
    if (typeof service !== "object" || service === null)
      throw new TypeError("Return Wasm service methods.");
    return service;
  });
}

/** The Rust number whose typed array carries the values. */
export type ArrayForm = "u8" | "i8" | "u16" | "i16" | "u32" | "i32" | "f32" | "f64";

export type CallForm = {
  readonly name: string;
  /**
   * How each argument crosses. A lone string is bare text. Numbers and booleans are named only
   * where nothing else stands beside them. Then each crosses as eight bytes, the object first.
   */
  readonly takes: readonly (
    | "text"
    | "json"
    | "function"
    | "interface"
    | "number"
    | "boolean"
    | ArrayForm
  )[];
  /** What Rust wants from each object of the caller, by the place of its argument. */
  readonly interfaces?: Readonly<
    Record<
      number,
      {
        readonly name: string;
        readonly optional?: true;
        /** In the order of their numbers. `later` ones may take their time and get a signal. */
        readonly methods: readonly {
          readonly name: string;
          readonly later?: true;
          /** Whether it answers with a result object. */
          readonly fails?: true;
        }[];
      }
    >
  >;
  readonly returns:
    | "nothing"
    | "text"
    | "json"
    | "object"
    | "stream"
    | "number"
    | "boolean"
    | ArrayForm;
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
  readonly marker?: string | undefined;
  readonly types: number;
  readonly limit?: number | undefined;
  readonly inputLimit?: number | undefined;
  /** Where its calls start in the table. */
  readonly first: number;
  /** Set once a build is opened that leaves the module out. */
  readonly absent?: boolean;
};
/** Generated by `#[native_boundary::calls::export]`. Never write one by hand. */
export type CallTable<T extends object> = {
  readonly symbol: string;
  /** The symbol that a build with this module has, whatever its signatures are. */
  readonly marker?: string;
  /** Whether Node.js can load the library itself as an addon. */
  readonly addon?: boolean;
  /** Changes with every field of every type in the signatures. */
  readonly types: number;
  /** Whether anything outlives a call: an object, a later answer or a function argument. */
  readonly port: boolean;
  /** Positive safe integer. Zero would leave even the first async call waiting forever. */
  readonly limit?: number;
  /**
   * Budget for encoded arguments and a per-call allowance, 256 MB by default. A lone call can
   * exceed it. Further calls that do not fit are refused with `effect: "none"`. A cancelled
   * function still running keeps its reservation. Stream reads bypass admission.
   * Supply a nonnegative safe integer before offering builds. Zero admits only a lone call.
   */
  readonly inputLimit?: number;
  readonly calls: readonly CallForm[];
  /** The modules `joinCalls` put together. */
  readonly parts?: readonly CallPart[];
  /** Carries the interface for inference. Never set. */
  readonly [serviceType]?: (service: T) => T;
};

/** The functions behind a generated table. */
export type FunctionsOf<Table> = Table extends CallTable<infer T> ? T : never;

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

/**
 * An absolute path, or a `file:` URL such as `new URL("./libsearch.so", import.meta.url)`. The text of
 * such a URL will do too.
 */
export type FilePlace = string | { readonly href: string };
/** What a library is built for. Linux has two C libraries, and each needs its own build. */
export type Platform =
  | `darwin-${"arm64" | "x64"}`
  | `linux-${"arm64" | "x64"}-${"gnu" | "musl"}`
  | `win32-${"arm64" | "x64"}`;
/** The one file you ship, or one for each platform. */
export type LibraryFile = FilePlace | { readonly [P in Platform]?: FilePlace | undefined };

/** Offer a generated service from a Rust library through FFI. */
export function nativeCalls<T extends object>(file: FilePlace, table: CallTable<T>): Binding<T> {
  return nativeCallsBinding(file, table);
}

/** Offer the same library through Node-API, which a host without FFI has too. */
export function addonCalls<T extends object>(file: FilePlace, table: CallTable<T>): Binding<T>;
/**
 * Offer it from an addon that another crate made. `serve` names the addon's function that forwards to
 * the module's `serve_call`.
 *
 * If this thread already uses the addon, return its exports from `exportsInUse`. Without it the file
 * is loaded again, and a runtime that keeps state per environment may not survive the second one.
 */
export function addonCalls<T extends object>(
  file: FilePlace,
  serve: string,
  table: CallTable<T>,
  exportsInUse?: () => object,
): Binding<T>;
export function addonCalls<T extends object>(
  file: FilePlace,
  ...how: [CallTable<T>] | [serve: string, CallTable<T>, exportsInUse?: (() => object) | undefined]
): Binding<T> {
  const [first, table, exportsInUse] = how;
  return typeof first === "string"
    ? addonCallsBinding(file, first, table!, exportsInUse)
    : ownAddonBinding(file, first);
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
  /** The library. It serves every host, a Node.js without FFI included. */
  readonly native?: LibraryFile | undefined;
  /** What `addonCalls` takes. Only for a library that another crate makes an addon. */
  readonly addon?:
    | {
        readonly file: FilePlace;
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
  const { native, wasm, addon: offeredAddon } = builds;
  const offers: Binding<T>[] = [];
  // An opened service owns all its objects. Pick a build that can answer the whole table
  // before loading, when switching instances is still possible.
  const immediate = table.calls.some(
    ({ later, takes, interfaces }) =>
      (!later && takes.includes("function")) ||
      // Rust can run such a function in any later call too.
      Object.values(interfaces ?? {}).some(({ methods }) =>
        methods.some((method) => !method.later),
      ),
  );
  // Node calls its FFI experimental and prints a warning once it is used. Its addons are stable.
  const node = typeof Bun === "undefined" && !("Deno" in globalThis);
  if (native !== undefined) {
    const here = fileHere(native);
    if ("missing" in here) offers.push(unavailableBinding("FFI", here.missing));
    else {
      const own = table.addon && !offeredAddon;
      if (own && node) offers.push(ownAddonBinding(here.file, table));
      offers.push(nativeCallsBinding(here.file, table, immediate && (own || !!wasm)));
      // Also where FFI refuses callbacks: Deno wants a grant for every file there, and for an addon
      // only one for its own.
      if (own && !node) offers.push(ownAddonBinding(here.file, table));
    }
  }
  if (immediate && wasm) offers.push(wasmCallsBinding(wasm, table));
  if (offeredAddon) {
    const { file, serve, exportsInUse } = offeredAddon;
    // Through a forwarding function Rust cannot run a function of the caller before the call
    // returns. Permission and actual availability are checked on open.
    const addon = addonCallsBinding(file, serve, table, exportsInUse);
    if (node && !immediate) offers.unshift(addon);
    else offers.push(addon);
  }
  // Wasm polls on the JS thread. Keep it last when the other builds can do the same job.
  if (!immediate && wasm) offers.push(wasmCallsBinding(wasm, table));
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
      settled = acquireCached(binding);
    } finally {
      opening = false;
    }
    if (settled.ok && settled.steps.length > 1 && onRecovery) {
      try {
        // TypeScript accepts async reporters in a void slot. An unobserved
        // rejection could end the process after a successful recovery.
        const report: unknown = onRecovery(settled.steps);
        if (isPromise(report)) void Promise.prototype.then.call(report, undefined, () => {});
      } catch {
        /* Reporting cannot undo publication. */
      }
      return deniedHandoff(binding, settled, "open") ?? settled;
    }
    return settled;
  };
}

/** Hears which builds were passed over, and why. */
export type PassedOver = (steps: readonly Attempt[]) => void;

/**
 * The functions of a library, ready to call. The generated `connect` calls this.
 *
 * Nothing loads before the first call. It opens the library and puts the real functions in place of
 * the ones that opened it, so every later call goes straight to them. A binding of your own in place
 * of the builds decides their order.
 */
export function connectLibrary<T extends object>(
  library: CallTable<T>,
  builds: ServiceBuilds | Binding<T>,
  passedOver?: PassedOver,
): T {
  const offer = () =>
    isBinding(builds) ? (builds as Binding<T>) : offerBuilds(library, builds as ServiceBuilds);
  type Functions = Record<string, (...args: unknown[]) => unknown>;
  const groups: Record<string, Functions> = {};
  let read: (() => BindingResult<T>) | undefined;
  let opened: Readonly<Record<string, Functions>> | undefined;
  function open() {
    try {
      read ??= cachedBinding(offer(), passedOver);
    } catch (cause) {
      // The builds were named wrongly, so nothing was touched.
      throw withEffect(cause, "none");
    }
    const result = read();
    if (!result.ok) throw result.error;
    // One that somebody took off its group before still comes here, and finds it open.
    opened = result.value as unknown as Record<string, Functions>;
    for (const [name, group] of Object.entries(groups))
      Object.freeze(Object.assign(group, opened[name]));
    return opened;
  }
  const parts = partsOf(library);
  for (const [at, { name: module, first }] of parts.entries()) {
    const group: Functions = (groups[module] = {});
    for (const { name, on, later } of library.calls.slice(first, parts[at + 1]?.first)) {
      if (on !== undefined) continue;
      group[name] = (...args) => {
        try {
          return (opened ?? open())[module]![name]!(...args);
        } catch (error) {
          // Whoever waits for a promise looks for the failure there.
          if (later && !opened) return Promise.reject(error);
          throw error;
        }
      };
    }
  }
  return Object.freeze(groups) as T;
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
  // An initializer failure is permanent. A failed supplier can try
  // again on the next public call. Never erase a live instance because
  // a later permission check threw.
  const routes = eachRoute(alternatives<T>(bindings));
  const settled: (BindingResult<T> | undefined)[] = [];
  function open(i: number) {
    const result = acquireCached(routes[i]!);
    settled[i] =
      !result.ok && result.error.kind === "failed" && result.error.effect === "none"
        ? undefined
        : result;
    return result;
  }
  // Discovery may run caller code. Nobody else can refresh this search
  // until its result is known. Calls themselves may nest freely.
  let opening = false;
  function choose(name: string): T {
    let errors: OpenFailure[] | undefined;
    let stale: number[] | undefined;
    for (let i = 0; i < routes.length; i++) {
      const previous = settled[i];
      const stopped = previous?.ok && serviceState.get(previous.value)?.phase === "stopped";
      const cached = previous && !stopped ? reuse(routes[i]!, previous) : undefined;
      const opened = cached ?? open(i);
      if (opened.ok) return opened.value;
      (errors ??= []).push(opened.error);
      if (opened.error.effect !== "none") throw unanswered(name, errors, opened.error.effect);
      if (opened.error.kind !== "refused") break;
      if (opened === previous) (stale ??= []).push(i);
    }
    if (errors && stale)
      for (const i of stale) {
        const fresh = open(i);
        if (fresh.ok) return fresh.value;
        errors[i] = fresh.error;
        if (fresh.error.kind !== "refused") throw unanswered(name, errors, fresh.error.effect);
      }
    throw unanswered(name, errors ?? [], "none");
  }
  const service: Record<string, unknown> = Object.create(null);
  for (const { name } of table.calls)
    service[name] = (...args: unknown[]) => {
      if (opening) throw unanswered(name, [explained("Reentrant binding open.")], "none");
      let owner: T;
      opening = true;
      try {
        owner = choose(name);
      } finally {
        opening = false;
      }
      // Never let an argument getter's failure restart selection.
      const method = Reflect.get(owner, name) as (...args: unknown[]) => unknown;
      return method(...args);
    };
  return Object.freeze(service) as T;
}

export function openService<T extends object>(
  binding: Binding<T>,
  signal?: AbortSignal,
): Promise<BindingResult<T & Closable>> {
  return acquireFresh(binding, exposeFresh, signal);
}
