// A browser has none of Node's modules, and importing one by name stops the whole library from
// loading there. So code that every route shares asks the host while it runs. Only the native routes
// need a server, and they ask when they load a library.
const types = /* @__PURE__ */ (() => globalThis.process?.getBuiltinModule?.("node:util/types"))();

// Without the server's exact checks, the name a value gives itself decides. A forged name can only
// come from the caller, who gains nothing: a promise is waited for and an error is passed on.
export const tag = (value: unknown) => Object.prototype.toString.call(value).slice(8, -1);

export const isPromise: (value: unknown) => value is Promise<unknown> =
  types?.isPromise ?? ((value): value is Promise<unknown> => tag(value) === "Promise");

export const isNativeError: (value: unknown) => value is Error =
  types?.isNativeError ?? ((value): value is Error => tag(value) === "Error");

export const isShared: (value: unknown) => boolean =
  types?.isSharedArrayBuffer ?? ((value) => tag(value) === "SharedArrayBuffer");

// Read internal slots even across realms and on subclasses such as Buffer. A view can
// shadow its name and extent independently of the address a native host uses.
const typedArray = Object.getPrototypeOf(Uint8Array.prototype);
const slot = (key: PropertyKey, owner = typedArray) =>
  Object.getOwnPropertyDescriptor(owner, key)!.get!;
const kind = slot(Symbol.toStringTag);
const buffer = slot("buffer");
const offset = slot("byteOffset");
const extent = slot("byteLength");
const count = slot("length");
const viewBuffer = slot("buffer", DataView.prototype);
const viewOffset = slot("byteOffset", DataView.prototype);
const viewExtent = slot("byteLength", DataView.prototype);
const bufferExtent = slot("byteLength", ArrayBuffer.prototype);

// Shrinking a buffer can leave a view out of bounds. Its size then reads
// as zero, but the intrinsic rejects it and accepts a genuinely empty view.
const typedArrayAt = Uint8Array.prototype.at;
function liveSize(value: ArrayBufferView, measure: () => number) {
  const size = measure.call(value);
  if (!size) typedArrayAt.call(value, 0);
  return size;
}

// DataView checks the backing allocation. The caller lent only this view.
export function structView(bytes: ArrayBufferView, at: number, size: number): DataView {
  const typed = arrayKind(bytes) !== undefined;
  const length: number = typed ? liveSize(bytes, extent) : viewExtent.call(bytes);
  if (!Number.isSafeInteger(at) || at < 0 || at > length - size)
    throw new RangeError(
      `Fit the entire ${size}-byte struct inside the ${length}-byte view at a nonnegative integer offset.`,
    );
  return new DataView(
    (typed ? buffer : viewBuffer).call(bytes),
    (typed ? offset : viewOffset).call(bytes) + at,
    size,
  );
}

export const arrayKind = (value: unknown): string | undefined => kind.call(value);
export const elementCount = (value: ArrayBufferView) => liveSize(value, count);

/** The bytes behind any view or buffer, or nothing for another value. */
export function spanOf(value: unknown): Uint8Array | undefined {
  if (arrayKind(value) !== undefined) return byteSpan(value as ArrayBufferView);
  if (ArrayBuffer.isView(value))
    return new Uint8Array(viewBuffer.call(value), viewOffset.call(value), viewExtent.call(value));
  try {
    bufferExtent.call(value);
  } catch {
    return undefined;
  }
  return new Uint8Array(value as ArrayBuffer);
}

/**
 * Whether this lends its own bytes as they are, which saves making a view of them. On Bun a small
 * array can move when something first asks for its buffer. Asking now keeps the address if a callback
 * asks during the call. Named after bytes because whoever takes it uses only its address and size.
 */
export function lendable(value: unknown, ofAnyKind: boolean): value is Uint8Array {
  const named = arrayKind(value);
  if (named !== "Uint8Array" && (named === undefined || !ofAnyKind)) return false;
  buffer.call(value);
  liveSize(value as Uint8Array, extent);
  return true;
}

/** Alias just the live span so native writes still reach the original storage. */
export const byteSpan = (value: ArrayBufferView) =>
  new Uint8Array(buffer.call(value), offset.call(value), liveSize(value, extent));

export const isUint8Array = (value: unknown): value is Uint8Array =>
  arrayKind(value) === "Uint8Array";
