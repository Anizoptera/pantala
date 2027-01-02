import type { WasmImports, WasmSignature, WasmSource } from "./binding";
import { isPromise, isUint8Array } from "./brands";
import { hostBinding } from "./acquire";
import { withEffect } from "./explained";
import { pendingWork } from "./release";
import { isFunctionImport, scalarTypes, verifySignatures } from "./wasm-signatures";

type ImportField = WasmImports[string][string];

function valid(type: WasmSignature["result"], value: unknown) {
  switch (type) {
    case "void":
      return value === undefined;
    case "i64":
      return typeof value === "bigint" && BigInt.asIntN(64, value) === value;
    case "i32":
      return typeof value === "number" && (value | 0) === value;
    case "f32":
    case "f64":
      return typeof value === "number";
    default:
      return false;
  }
}

function signature({ parameters, result }: WasmSignature): WasmSignature {
  if (!Array.isArray(parameters)) throw new TypeError("Provide the Wasm parameter types.");
  const captured = [...parameters];
  if (
    captured.some((type) => !scalarTypes.includes(type)) ||
    (result !== "void" && !scalarTypes.includes(result))
  )
    throw new TypeError("Provide the Wasm parameters and result type.");
  return { parameters: captured, result };
}

/**
 * Node.js 22.3 to 22.8 can miss the end of a compilation while nothing else wakes its event loop, and
 * then waits for ever. A timer wakes it.
 */
function keepAwake<T>(compiling: Promise<T>) {
  if (!/^v22\.[3-8]\./.test(globalThis.process?.version)) return compiling;
  const timer = setInterval(() => {}, 20);
  return compiling.finally(() => clearInterval(timer));
}

function capture(imports: WasmImports) {
  const snapshot: Record<string, Record<string, ImportField>> = Object.create(null);
  for (const [module, fields] of Object.entries(imports)) {
    const group: Record<string, ImportField> = Object.create(null);
    snapshot[module] = group;
    for (const [name, field] of Object.entries(fields)) {
      if (!isFunctionImport(field)) {
        group[name] = field;
        continue;
      }
      const { call, failure } = field;
      const sig = signature(field);
      if (typeof call !== "function" || !valid(sig.result, failure))
        throw new TypeError("Supply the callback and its producer-defined failure reply.");
      group[name] = { ...sig, call, failure };
    }
  }
  return snapshot;
}

/** What a projection can use of the instance it was called for. */
export type WasmInstance = {
  readonly memory: { readonly buffer: ArrayBuffer } | undefined;
  /** A caller-defined method can have effects outside any single export. */
  callerMethods?: boolean;
  /** Runs when the service closes. Set it while projecting. */
  release?: () => void;
};

/** The host compiled it before we got it, so its signatures are out of reach. */
function incompatibleModule(
  build: WebAssembly.Module,
  exports: ReadonlyMap<string, WasmSignature>,
  imports: ReturnType<typeof capture>,
  needsMemory: boolean,
) {
  const declared = WebAssembly.Module.exports(build);
  if (needsMemory && !declared.some(({ kind, name }) => kind === "memory" && name === "memory"))
    return "missing Wasm memory export";
  const callable = new Set<string | false>(
    declared.map(({ kind, name }) => kind === "function" && name),
  );
  if ([...exports.keys()].some((name) => !callable.has(name))) return "missing Wasm export";
  for (const { module, name, kind } of WebAssembly.Module.imports(build)) {
    const field = imports[module]?.[name];
    if (!field) return "missing Wasm import";
    if (kind !== (isFunctionImport(field) ? "function" : "memory"))
      return "incompatible Wasm import";
  }
}

export function moduleBinding(
  given: WasmSource | (() => WasmSource),
  required: Record<string, WasmSignature>,
  imports: WasmImports,
  // The last two are for a caller whose arguments cannot be wrong. Every call must go through
  // `guard`, or a failed import stays hidden and all later ones answer with their failure value.
  project: (
    methods: unknown,
    instance: WasmInstance,
    bare: WebAssembly.Instance["exports"],
    guard: <T>(operation: () => T) => T,
  ) => object,
  {
    memory: needsMemory = false,
    later = false,
    unneeded,
  }: {
    memory?: boolean;
    later?: boolean;
    /** Which of the required exports a module that has `names` may lack. */
    unneeded?: (names: ReadonlySet<string>) => Iterable<string>;
  } = {},
) {
  // A function waits until this route is needed. Most opens never get here.
  let pending = typeof given === "function" ? (given as () => WasmSource) : undefined;
  let source: Uint8Array<ArrayBuffer> | undefined;
  let compiled: WebAssembly.Module | undefined;
  let checking: Promise<string | undefined> | undefined;
  let refusal: string | undefined;
  const fields = capture(imports);
  const exports = new Map<string, WasmSignature>();
  for (const [name, sig] of Object.entries(required)) exports.set(name, signature(sig));
  if (!exports.size || exports.has("close") || exports.has("then"))
    throw new TypeError("Provide at least one callable Wasm export. Reserve close and then.");
  function settleExports(module: WebAssembly.Module) {
    if (!unneeded) return;
    const names = new Set(WebAssembly.Module.exports(module).map(({ name }) => name));
    for (const name of unneeded(names)) exports.delete(name);
  }
  function take(build: WasmSource) {
    if (isUint8Array(build)) {
      // A mutable subview can be replaced during compilation. Copy only its span.
      source = new Uint8Array(build);
    } else if (Object.prototype.toString.call(build) === "[object WebAssembly.Module]") {
      settleExports(build);
      refusal = incompatibleModule(build, exports, fields, needsMemory);
      compiled = build;
    } else
      throw new TypeError(
        "Pass the Wasm build as a Uint8Array or a WebAssembly.Module. Await a promise first.",
      );
  }
  if (!pending) take(given as WasmSource);
  /** The bytes until they are verified. A failed read can be repeated. */
  function unverified() {
    if (pending) take(pending());
    pending = undefined;
    return source;
  }
  function verify(module: WebAssembly.Module) {
    // A synchronous reader can finish while asynchronous compilation is pending.
    if (!source) return refusal;
    settleExports(module);
    refusal = verifySignatures(source, exports, fields, needsMemory);
    // A refused plan needs only its verdict on reuse, never the compiled code.
    if (!refusal) compiled = module;
    source = undefined;
    return refusal;
  }

  function instantiate() {
    if (!compiled) throw new Error("Missing compiled module.");
    const environment: Bun.WebAssembly.Imports = Object.create(null);
    // A module may turn its failure reply into an ordinary-looking number.
    // Carry callback failure back to the JS caller after Wasm returns.
    let fault: Error | undefined;
    function invoke<T>(operation: () => T): T {
      const previous = fault;
      fault = undefined;
      try {
        let answer: T;
        try {
          answer = operation();
        } catch (trap) {
          if (fault)
            throw new AggregateError(
              [fault, trap],
              "Wasm callback and module failed. Do not replay.",
              { cause: trap },
            );
          throw trap;
        }
        if (fault) throw fault;
        return answer;
      } finally {
        fault = previous;
      }
    }
    for (const [module, fieldsForModule] of Object.entries(fields)) {
      const group: Bun.WebAssembly.ModuleImports = Object.create(null);
      environment[module] = group;
      for (const [name, field] of Object.entries(fieldsForModule)) {
        if (!isFunctionImport(field)) {
          group[name] = field;
          continue;
        }
        // Give Wasm only a validated reply or its declared failure value.
        // An ordinary JS promise can otherwise become integer zero.
        group[name] = (...args: never[]) => {
          if (fault) return field.failure;
          try {
            const answer = field.call(...args);
            if (isPromise(answer)) pendingWork(answer);
            if (valid(field.result, answer)) return answer;
            fault = new TypeError("Invalid Wasm callback result. Do not replay.");
          } catch (cause) {
            fault = new Error("Wasm callback failed. Do not replay.", { cause });
          }
          return field.failure;
        };
      }
    }
    const module = compiled;
    const instance = invoke(() => new WebAssembly.Instance(module, environment));
    const methods: Record<string, Function> = Object.create(null);
    for (const [name, sig] of exports) {
      const call = instance.exports[name];
      if (typeof call !== "function") throw new Error("Expected a callable Wasm export.");
      methods[name] = (...args: unknown[]) => {
        if (
          args.length !== sig.parameters.length ||
          !sig.parameters.every((type, i) => valid(type, args[i]))
        )
          throw withEffect(
            new TypeError("Pass exact scalar arguments matching the Wasm signature."),
            "none",
          );
        return invoke(() => call(...args));
      };
    }
    // Keep projection on this acquisition. The binding outlives every
    // opening and must never retain an instance's memory or release hook.
    // The selector reads exports only after checking for abort during start.
    const opening: WasmInstance & { readonly exports: object } = {
      memory: instance.exports.memory as WasmInstance["memory"],
      get exports() {
        return project(methods, opening, instance.exports, invoke);
      },
    };
    return opening;
  }
  return hostBinding("Wasm", instantiate, (methods) => methods as object, {
    later,
    check() {
      const unread = unverified();
      return unread ? verify(new WebAssembly.Module(unread)) : refusal;
    },
    checkAsync() {
      const unread = unverified();
      if (!unread) return Promise.resolve(refusal);
      return (checking ??= keepAwake(WebAssembly.compile(unread)).then(verify));
    },
  });
}
