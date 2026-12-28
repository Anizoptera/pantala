import type { Field, Scalar, Struct } from "./c";
import { structView } from "./brands";
import { elementCount } from "./brands";
import { cSpan } from "./c-arguments";
import { cHost } from "./c-hosts";

/** Every supported host is 64-bit and little-endian. */
const sizes = {
  bool: 1,
  i8: 1,
  u8: 1,
  i16: 2,
  u16: 2,
  i32: 4,
  u32: 4,
  f32: 4,
  f64: 8,
  i64: 8,
  u64: 8,
  isize: 8,
  usize: 8,
  pointer: 8,
  cstring: 8,
  bytes: 8,
} satisfies Record<Extract<Field, string>, number>;

// C reads the text long after the struct was written, and an address alone keeps nothing alive. So
// whatever a struct points to lives as long as its memory, or until the field changes.
const lent = new WeakMap<ArrayBufferLike, Map<number, Uint8Array>>();
function lend(view: DataView, at: number, type: "cstring" | "bytes", value: unknown) {
  const span = cSpan("the struct", value, type);
  const place = view.byteOffset + at;
  let owned = lent.get(view.buffer);
  if (!owned) lent.set(view.buffer, (owned = new Map()));
  if (span) owned.set(place, span);
  else owned.delete(place);
  view.setBigUint64(at, span && elementCount(span) ? cHost().addressOf(span) : 0n, true);
}

// A changed array length would shift native fields without moving their JS offsets.
export function captureField(field: Field): Field {
  if (!isArray(field)) return field;
  const [element, count] = field;
  if (!Number.isSafeInteger(count) || count < 0)
    throw new RangeError("Give each C array a nonnegative integer length.");
  return Object.freeze([captureField(element), count] as const);
}

export function layout(declaration: Readonly<Record<string, Field>>): Struct<object> {
  const offsets: Record<string, number> = Object.create(null);
  let end = 0;
  let align = 1;
  // Integer keys move to the front of an object, which would silently change the layout.
  const fields = Object.entries(declaration);
  for (const entry of fields) {
    const name = entry[0];
    const field = captureField(entry[1]);
    entry[1] = field;
    if (/^\d+$/.test(name)) throw new TypeError("Name every field. A number loses its place.");
    const own = alignOf(field);
    end = up(end, own);
    offsets[name] = end;
    end += sizeOf(field);
    align = Math.max(align, own);
  }
  if (!end) throw new TypeError("Give the struct at least one field.");
  const size = up(end, align);
  return Object.freeze({
    size,
    align,
    fields: Object.freeze(Object.fromEntries(fields)),
    offsets: Object.freeze(offsets),
    read(bytes: ArrayBufferView, at = 0) {
      const view = structView(bytes, at, size);
      const value: Record<string, unknown> = {};
      for (const [name, field] of fields) {
        const decoded = load(view, offsets[name] ?? 0, field);
        // A C field must shadow inherited setters such as __proto__.
        if (name in value)
          Object.defineProperty(value, name, {
            value: decoded,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        else value[name] = decoded;
      }
      return value;
    },
    write(value: object, bytes = new Uint8Array(size), at = 0) {
      const view = structView(bytes, at, size);
      for (const [name, field] of fields)
        store(view, offsets[name] ?? 0, field, Reflect.get(value, name));
      return bytes;
    },
  });
}

const up = (offset: number, align: number) => Math.ceil(offset / align) * align;
const isArray = (field: Field): field is readonly [Field, number] => Array.isArray(field);

export function sizeOf(field: Field): number {
  if (typeof field === "string") return sizes[field];
  return isArray(field) ? sizeOf(field[0]) * field[1] : field.size;
}
function alignOf(field: Field): number {
  if (typeof field === "string") return sizes[field];
  return isArray(field) ? alignOf(field[0]) : field.align;
}

export function load(view: DataView, at: number, field: Field): unknown {
  if (typeof field !== "string") {
    if (!isArray(field)) return field.read(view, at);
    const [element, count] = field;
    const step = sizeOf(element);
    return Array.from({ length: count }, (_, i) => load(view, at + i * step, element));
  }
  switch (field) {
    case "bool":
      return view.getUint8(at) !== 0;
    case "i8":
      return view.getInt8(at);
    case "u8":
      return view.getUint8(at);
    case "i16":
      return view.getInt16(at, true);
    case "u16":
      return view.getUint16(at, true);
    case "i32":
      return view.getInt32(at, true);
    case "u32":
      return view.getUint32(at, true);
    case "f32":
      return view.getFloat32(at, true);
    case "f64":
      return view.getFloat64(at, true);
    case "i64":
    case "isize":
      return view.getBigInt64(at, true);
    case "u64":
    case "usize":
      return view.getBigUint64(at, true);
    case "pointer":
    case "bytes":
      return view.getBigUint64(at, true) || null;
    case "cstring": {
      const address = view.getBigUint64(at, true);
      return address ? cHost().text(address) : null;
    }
  }
}

function store(view: DataView, at: number, field: Field, value: unknown): void {
  if (typeof field !== "string") {
    if (!isArray(field))
      return void field.write(
        value as object,
        new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
        at,
      );
    const [element, count] = field;
    if (!Array.isArray(value) || value.length !== count)
      throw new TypeError("Pass exactly " + count + " elements.");
    const step = sizeOf(element);
    // forEach skips holes, silently passing stale bytes from a previous write.
    for (let i = 0; i < count; i++) store(view, at + i * step, element, value[i]);
    return;
  }
  if (field === "cstring" || field === "bytes") return lend(view, at, field, value);
  const raw = toC[field](value);
  if (typeof raw === "bigint") {
    if (field === "i64" || field === "isize") view.setBigInt64(at, raw, true);
    else view.setBigUint64(at, raw, true);
  } else if (field === "f64") view.setFloat64(at, raw, true);
  else if (field === "f32") view.setFloat32(at, raw, true);
  // Negative numbers keep their two's complement bytes.
  else if (sizes[field] === 4) view.setUint32(at, raw, true);
  else if (sizes[field] === 2) view.setUint16(at, raw, true);
  else view.setUint8(at, raw);
}

const refuse = (type: Scalar, value: unknown): never => {
  const given =
    typeof value === "bigint" || typeof value === "number" ? String(value) : typeof value;
  throw new TypeError("Pass a value that fits " + type + ", not " + given + ".");
};
const whole = (type: Scalar, low: number, high: number) => (value: unknown) =>
  typeof value === "number" && value >= low && value <= high && Number.isInteger(value)
    ? // Node refuses -0 for an integer.
      value + 0
    : refuse(type, value);
const real = (type: Scalar) => (value: unknown) =>
  typeof value === "number" ? value : refuse(type, value);
function wide(type: Scalar, fit: (bits: number, value: bigint) => bigint) {
  return (value: unknown) => {
    const big = typeof value === "number" && Number.isSafeInteger(value) ? BigInt(value) : value;
    return typeof big === "bigint" && fit(64, big) === big ? big : refuse(type, value);
  };
}
const address = wide("pointer", BigInt.asUintN);

/**
 * The number that stands for a value in C. Hosts wrap or reject a value that does not fit, each in
 * its own way, so refuse it here before anything runs. A call looks its converters up once.
 */
export const toC: Record<Scalar, (value: unknown) => number | bigint> = {
  bool: (value) => (typeof value === "boolean" ? Number(value) : refuse("bool", value)),
  i8: whole("i8", -(2 ** 7), 2 ** 7 - 1),
  u8: whole("u8", 0, 2 ** 8 - 1),
  i16: whole("i16", -(2 ** 15), 2 ** 15 - 1),
  u16: whole("u16", 0, 2 ** 16 - 1),
  i32: whole("i32", -(2 ** 31), 2 ** 31 - 1),
  u32: whole("u32", 0, 2 ** 32 - 1),
  f32: real("f32"),
  f64: real("f64"),
  i64: wide("i64", BigInt.asIntN),
  isize: wide("isize", BigInt.asIntN),
  u64: wide("u64", BigInt.asUintN),
  usize: wide("usize", BigInt.asUintN),
  pointer: (value) =>
    value === null ? 0n : typeof value === "bigint" ? address(value) : refuse("pointer", value),
};

/** The JavaScript value for what a host returned. */
export const fromC: Record<Scalar, (raw: number | bigint) => unknown> = {
  bool: (raw) => raw !== 0,
  i8: Number,
  u8: Number,
  i16: Number,
  u16: Number,
  i32: Number,
  u32: Number,
  f32: Number,
  f64: Number,
  i64: BigInt,
  isize: BigInt,
  u64: BigInt,
  usize: BigInt,
  pointer: (raw) => BigInt(raw) || null,
};
