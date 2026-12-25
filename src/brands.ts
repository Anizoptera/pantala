// A browser has none of Node's modules, and importing one by name stops the whole library from
// loading there. So code that every route shares asks the host while it runs. Only the native routes
// need a server, and they ask when they load a library.
const types = /* @__PURE__ */ (() => globalThis.process?.getBuiltinModule?.("node:util/types"))();

// Without the server's exact checks, the name a value gives itself decides. A forged name can only
// come from the caller, who gains nothing: a promise is waited for and an error is passed on.
const tag = (value: unknown) => Object.prototype.toString.call(value).slice(8, -1);

export const isPromise: (value: unknown) => value is Promise<unknown> =
  types?.isPromise ?? ((value): value is Promise<unknown> => tag(value) === "Promise");

export const isNativeError: (value: unknown) => value is Error =
  types?.isNativeError ?? ((value): value is Error => tag(value) === "Error");

/** Also from another realm, and also a subclass such as `Buffer`. */
export const isUint8Array = (value: unknown): value is Uint8Array =>
  ArrayBuffer.isView(value) && (value as Uint8Array)[Symbol.toStringTag] === "Uint8Array";
