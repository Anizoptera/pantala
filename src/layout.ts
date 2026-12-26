import type { Field, Scalar, Struct } from "./c";
import { structView } from "./brands";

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
} satisfies Record<Scalar, number>;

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
      return view.getBigUint64(at, true) || null;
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
  const raw = scalar(field, value);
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

/**
 * The number that stands for a value in C. Hosts wrap or reject a value that does not fit, each in
 * its own way, so refuse it here before anything runs.
 */
export function scalar(type: Scalar, value: unknown): number | bigint {
  if (type === "bool") {
    if (typeof value === "boolean") return Number(value);
  } else if (type === "f64" || type === "f32") {
    if (typeof value === "number") return value;
  } else if (sizes[type] === 8) {
    if (type === "pointer" && value === null) return 0n;
    const wide =
      typeof value === "number" && type !== "pointer" && Number.isSafeInteger(value)
        ? BigInt(value)
        : value;
    const fit = type === "i64" || type === "isize" ? BigInt.asIntN : BigInt.asUintN;
    if (typeof wide === "bigint" && fit(64, wide) === wide) return wide;
  } else if (typeof value === "number" && Number.isInteger(value)) {
    const range = 2 ** (8 * sizes[type]);
    const low = type.startsWith("i") ? -range / 2 : 0;
    if (value >= low && value < low + range) return value;
  }
  const given =
    typeof value === "bigint" || typeof value === "number" ? String(value) : typeof value;
  throw new TypeError("Pass a value that fits " + type + ", not " + given + ".");
}

/** The JavaScript value for what a host returned. */
export function fromScalar(type: Scalar, raw: number | bigint): unknown {
  if (type === "bool") return raw !== 0;
  if (type === "pointer") return raw || null;
  return sizes[type] === 8 && type !== "f64" ? BigInt(raw) : raw;
}
