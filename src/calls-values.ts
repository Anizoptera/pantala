// Turns the columns of calls/columns.rs into the values JSON would have given.
import { rollBack } from "./release";

/** The first byte of columns. No JSON starts with it. */
const COLUMNS = 1;
/** The first byte of JSON with something beside it, and the length of what precedes the JSON. */
const BESIDE = 2;
const HEADER = 16;
const NUMBERS = 1;
const TRUTHS = 2;
const TEXTS = 3;
const RECORDS = 4;
const LISTS = 5;
/** Why a row has no value. */
const NULL = 1;
const ABSENT = 2;

// A leading BOM is data. Replacement decoding would turn damage into an
// apparently valid field name or value that the producer never sent.
export const decoder = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true });
const aligned = (length: number) => Math.ceil(length / 8) * 8;

function invalidReply(): never {
  throw new RangeError("Invalid native reply layout.");
}

// Only decoded, never published values enter here. JSON cannot supply a
// callable own property, so a field named "close" cannot impersonate a handle.
// Reuse the abandoned batch as the work list. Byte views have no children.
export function discardUnread(batch: unknown[], at: number) {
  const failures: unknown[] = [];
  for (; at < batch.length; at++) {
    const item = batch[at];
    if (!item || typeof item !== "object" || ArrayBuffer.isView(item)) continue;
    if ("close" in item && Object.hasOwn(item, "close") && typeof item.close === "function") {
      try {
        item.close();
      } catch (error) {
        failures.push(error);
      }
    } else {
      for (const child of Object.values(item))
        if (child && typeof child === "object") batch.push(child);
    }
  }
  if (failures.length)
    throw new AggregateError(failures, "Could not release unread stream objects.");
}

/** Makes the object that stands for one Rust keeps. */
type Wrap = (type: string, id: number) => unknown;

/** JSON in which arrays that start with a secret number stand for objects, big integers, NaN, infinities and the bytes beside it. */
function readBeside(bytes: Uint8Array, wrap: Wrap): unknown {
  // The lane may contain a previous answer beyond this message. Both
  // DataView and slice would otherwise accept a truncated frame.
  if (bytes.length < HEADER) invalidReply();
  const header = new DataView(bytes.buffer, bytes.byteOffset, HEADER);
  const end = HEADER + header.getUint32(4, true);
  const secret = header.getFloat64(8, true);
  if (end > bytes.length || !Number.isSafeInteger(secret) || secret < 0) invalidReply();
  let handles: unknown[] | undefined;
  try {
    return JSON.parse(decoder.decode(bytes.subarray(HEADER, end)), revive);
  } catch (failure) {
    // Rust handed ownership over with the reply. A failed parse has no reader.
    if (handles) return rollBack(failure, () => discardUnread(handles!, 0));
    throw failure;
  }
  function revive(_: string, value: unknown) {
    if (!Array.isArray(value) || value[0] !== secret) return value;
    const [, first, second] = value as [number, number | string, number | string];
    // The digits of a big integer, or a number JSON has no word for.
    if (typeof first === "string") {
      if (value.length !== 2) invalidReply();
      if (first === "NaN" || first === "Infinity" || first === "-Infinity") return Number(first);
      if (!/^-?(0|[1-9][0-9]*)$/.test(first)) invalidReply();
      return BigInt(first);
    }
    if (value.length !== 3 || !Number.isSafeInteger(first) || first < 0) invalidReply();
    if (typeof second === "string") {
      if (!first || first > 0xffff_ffff || !second) invalidReply();
      const handle = wrap(second, first);
      (handles ??= []).push(handle);
      return handle;
    }
    if (!Number.isSafeInteger(second) || second < 0 || first > bytes.length - end - second)
      invalidReply();
    return bytes.slice(end + first, end + first + second);
  }
}

type Cells = ArrayLike<unknown>;
/** Rows without the field hold `undefined`, which JSON has no way to say. */
type Column = { cells: Cells; hasAbsent: boolean };
type Shape = {
  keys: string[];
  build: ((columns: Cells[], rows: unknown[], end: number) => void) | undefined;
};

// Keep one parser for direct and interruptible reads. Only collected answers
// own their bytes across a yield. A direct caller consumes all steps inline.
type Steps<T> = Generator<void, T, void>;
export const isColumns = (bytes: Uint8Array) => bytes[0] === COLUMNS;

export function readValue(bytes: Uint8Array, wrap: Wrap): unknown {
  if (bytes[0] === BESIDE) return readBeside(bytes, wrap);
  if (!isColumns(bytes)) return JSON.parse(decoder.decode(bytes));
  const steps = readColumns(bytes);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export function* readColumns(bytes: Uint8Array): Steps<unknown> {
  // Numbers are read in place, and WebAssembly memory can put the reply anywhere.
  const { buffer, byteOffset } = bytes.byteOffset % 8 ? bytes.slice() : bytes;
  let at = byteOffset + 8;
  const end = byteOffset + bytes.byteLength;
  function part<T>(
    View: new (from: ArrayBufferLike, at: number, length: number) => T,
    length: number,
    size: number,
  ) {
    // The allocation can contain a complete older reply past this view.
    const next = at + aligned(length * size);
    if (next > end) invalidReply();
    const view = new View(buffer, at, length);
    at = next;
    return view;
  }
  const text = (length: number) => decoder.decode(part(Uint8Array, length, 1));

  function* column(): Steps<Column> {
    const [kind, filled, rows, size] = part(Uint32Array, 4, 4) as ArrayLike<number> as [
      number,
      number,
      number,
      number,
    ];
    const gaps = rows ? part(Uint8Array, rows, 1) : undefined;
    const cells = yield* values(kind, filled, size);
    if (!gaps) return { cells, hasAbsent: false };
    let next = 0;
    let hasAbsent = false;
    const spread: unknown[] = [];
    for (const gap of gaps) {
      if (!gap) spread.push(cells[next++]);
      else if (gap === NULL) spread.push(null);
      else if (gap === ABSENT) {
        hasAbsent = true;
        spread.push(undefined);
      } else invalidReply();
      if (spread.length % BLOCK === 0) yield;
    }
    if (next !== filled) invalidReply();
    return { cells: spread, hasAbsent };
  }

  function* values(kind: number, filled: number, size: number): Steps<Cells> {
    switch (kind) {
      case NUMBERS:
        return part(Float64Array, filled, 8);
      case TRUTHS: {
        const flags: boolean[] = [];
        for (const value of part(Uint8Array, filled, 1)) {
          flags.push(Boolean(value));
          if (flags.length % BLOCK === 0) yield;
        }
        return flags;
      }
      case TEXTS: {
        const lengths = part(Uint32Array, filled, 4);
        // One decode for the column. One for each text takes several times as long.
        return yield* splitColumn(text(size), lengths);
      }
      case RECORDS: {
        const shape = shapeOf(text(size));
        const fields: Column[] = [];
        while (fields.length < shape.keys.length) {
          const field = yield* column();
          if (field.cells.length !== filled) invalidReply();
          fields.push(field);
        }
        return yield* records(shape, fields, filled);
      }
      case LISTS: {
        const lengths = part(Uint32Array, filled, 4);
        const { cells } = yield* column();
        if (filled === 1 && Array.isArray(cells)) {
          if (cells.length !== lengths[0]) invalidReply();
          return [cells];
        }
        return yield* splitColumn(cells, lengths);
      }
      case 0:
        if (filled) invalidReply();
        return [];
      default:
        return invalidReply();
    }
  }

  const root = yield* column();
  if (root.cells.length !== 1 || at !== end) invalidReply();
  return root.cells[0];
}

// Amortize the clock over a block of cells. No block is published separately.
const BLOCK = 1024;
function* splitColumn(cells: string | Cells, lengths: Uint32Array): Steps<Cells> {
  const parts: (string | unknown[])[] = [];
  let at = 0;
  for (const length of lengths) {
    if (length > cells.length - at) invalidReply();
    if (typeof cells === "string") {
      parts.push(cells.slice(at, at + length));
      at += length;
    } else {
      // Numeric columns borrow the reply. Copy straight into the caller's
      // lists and yield even when a single list spans the entire column.
      // oxlint-disable-next-line unicorn/no-new-array -- Reserve the checked length once. Array.from fills every slot before we can yield.
      const list = new Array<unknown>(length);
      for (let i = 0; i < length; i++) {
        list[i] = cells[at++];
        if (at % BLOCK === 0) yield;
      }
      parts.push(list);
    }
    if (parts.length % BLOCK === 0) yield;
  }
  if (at !== cells.length) invalidReply();
  return parts;
}

/** By the names of the fields, which are constants in the Rust code. */
const shapes = new Map<string, Shape>();

function shapeOf(names: string): Shape {
  let shape = shapes.get(names);
  if (!shape) {
    const keys = JSON.parse(names) as string[];
    shapes.set(names, (shape = { keys, build: compile(keys) }));
  }
  return shape;
}

function* records({ keys, build }: Shape, columns: Column[], length: number): Steps<unknown[]> {
  const rows: Record<string, unknown>[] = [];
  if (build && !columns.some(({ hasAbsent }) => hasAbsent)) {
    const data = columns.map(({ cells }) => cells);
    while (rows.length < length) {
      build(data, rows, Math.min(length, rows.length + BLOCK));
      if (rows.length < length) yield;
    }
    return rows;
  }
  while (rows.length < length) {
    rows.push({});
    if (rows.length % BLOCK === 0) yield;
  }
  // Column by column. Row by row takes Node.js 20 times as long on a long list.
  for (const [index, { cells }] of columns.entries())
    for (let row = 0; row < length; row++) {
      if (cells[row] !== undefined) rows[row]![keys[index]!] = cells[row];
      if ((row + 1) % BLOCK === 0) yield;
    }
  return rows;
}

/** An object written out in code takes half as long to make as one filled by name. */
function compile(keys: string[]): Shape["build"] {
  const fields = keys.map((key, index) => JSON.stringify(key) + ": c" + index + "[row]");
  try {
    return new Function(
      "[" + keys.map((_, index) => "c" + index) + "]",
      "rows",
      "length",
      "for (let row = rows.length; row < length; row++) rows.push({ " + fields + " });",
    ) as Shape["build"];
  } catch {
    // The host forbids code made from text.
    return undefined;
  }
}
