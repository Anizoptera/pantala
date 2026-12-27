// Turns the columns of calls/columns.rs into the values JSON would have given.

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
export function discardUnread(batch: unknown[], at: number, interrupted?: unknown[]) {
  const failures = interrupted ?? [];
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
  if (interrupted) {
    if (failures.length === 1) throw failures[0];
    throw new AggregateError(failures, "Native reply delivery failed.", { cause: failures[0] });
  }
  if (failures.length)
    throw new AggregateError(failures, "Could not release unread stream objects.");
}

type ReplyHandles = {
  wrap(type: string, id: number): unknown;
  release(id: number): void;
};

/** JSON in which arrays that start with a secret number stand for objects, big integers, NaN, infinities and the bytes beside it. */
function readBeside(bytes: Uint8Array, handles: ReplyHandles): unknown {
  if (bytes.length < HEADER) invalidReply();
  const header = new DataView(bytes.buffer, bytes.byteOffset, HEADER);
  const end = HEADER + header.getUint32(4, true);
  if (end > bytes.length) invalidReply();
  const secret = header.getFloat64(8, true);
  let failures: unknown[] | undefined;
  const result: unknown = JSON.parse(decoder.decode(bytes.subarray(HEADER, end)), (_, value) => {
    if (!Array.isArray(value) || value[0] !== secret) return value;
    // Rust transferred every handle together. Finish visiting the reply so
    // later handles can be released too. Successful reads need no second list.
    try {
      return revive(value);
    } catch (error) {
      (failures ??= []).push(error);
      return null;
    }
  });
  if (failures) discardUnread([result], 0, failures);
  return result;

  function revive(value: unknown[]) {
    const [, first, second] = value as [number, number | string, number | string];
    // The digits of a big integer, or a number JSON has no word for.
    if (typeof first === "string")
      return failures ? null : /\d/.test(first) ? BigInt(first) : Number(first);
    if (!Number.isSafeInteger(first) || first < 0) invalidReply();
    if (typeof second === "string")
      return failures ? handles.release(first) : handles.wrap(second, first);
    if (failures) return null;
    if (!Number.isSafeInteger(second) || second < 0 || first + second > bytes.length - end)
      invalidReply();
    return bytes.slice(end + first, end + first + second);
  }
}

type Cells = ArrayLike<unknown>;
/** Rows without the field hold `undefined`, which JSON has no way to say. */
type Column = { cells: Cells; hasAbsent: boolean };
type Shape = { keys: string[]; build: ((columns: Cells[], rows: number) => unknown[]) | undefined };

export function readValue(bytes: Uint8Array, handles: ReplyHandles): unknown {
  if (bytes[0] === BESIDE) return readBeside(bytes, handles);
  if (bytes[0] !== COLUMNS) return JSON.parse(decoder.decode(bytes));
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

  function column(): Column {
    const [kind, filled, rows, size] = part(Uint32Array, 4, 4) as ArrayLike<number> as [
      number,
      number,
      number,
      number,
    ];
    const gaps = rows ? part(Uint8Array, rows, 1) : undefined;
    const cells = values(kind, filled, size);
    if (!gaps) return { cells, hasAbsent: false };
    let next = 0;
    let hasAbsent = false;
    const spread = Array.from(gaps, (gap) => {
      if (!gap) return cells[next++];
      if (gap === NULL) return null;
      if (gap !== ABSENT) invalidReply();
      hasAbsent = true;
      return undefined;
    });
    if (next !== filled) invalidReply();
    return { cells: spread, hasAbsent };
  }

  function values(kind: number, filled: number, size: number): Cells {
    switch (kind) {
      case NUMBERS:
        return part(Float64Array, filled, 8);
      case TRUTHS:
        return Array.from(part(Uint8Array, filled, 1), Boolean);
      case TEXTS: {
        const lengths = part(Uint32Array, filled, 4);
        // One decode for the column. One for each text takes several times as long.
        return cut(text(size), lengths);
      }
      case RECORDS: {
        const shape = shapeOf(text(size));
        const fields = shape.keys.map(() => {
          const field = column();
          if (field.cells.length !== filled) invalidReply();
          return field;
        });
        return records(shape, fields, filled);
      }
      case LISTS: {
        const lengths = part(Uint32Array, filled, 4);
        const { cells } = column();
        const all = Array.isArray(cells) ? cells : Array.from(cells);
        if (filled !== 1) return cut(all, lengths);
        if (all.length !== lengths[0]) invalidReply();
        return [all];
      }
      case 0:
        if (filled) invalidReply();
        return [];
      default:
        return invalidReply();
    }
  }

  const root = column();
  if (root.cells.length !== 1 || at !== end) invalidReply();
  return root.cells[0];
}

function cut<T extends string | unknown[]>(whole: T, lengths: Uint32Array): T[] {
  const parts: T[] = [];
  let at = 0;
  for (const length of lengths) parts.push(whole.slice(at, (at += length)) as T);
  if (at !== whole.length) invalidReply();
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

function records({ keys, build }: Shape, columns: Column[], length: number): unknown[] {
  if (build && !columns.some(({ hasAbsent }) => hasAbsent))
    return build(
      columns.map(({ cells }) => cells),
      length,
    );
  const rows = Array.from({ length }, () => ({}) as Record<string, unknown>);
  // Column by column. Row by row takes Node.js 20 times as long on a long list.
  for (const [index, { cells }] of columns.entries())
    for (let row = 0; row < length; row++)
      if (cells[row] !== undefined) rows[row]![keys[index]!] = cells[row];
  return rows;
}

/** An object written out in code takes half as long to make as one filled by name. */
function compile(keys: string[]): Shape["build"] {
  const fields = keys.map((key, index) => JSON.stringify(key) + ": c" + index + "[row]");
  try {
    return new Function(
      "[" + keys.map((_, index) => "c" + index) + "]",
      "length",
      "const rows = []; for (let row = 0; row < length; row++) rows.push({ " +
        fields +
        " }); return rows;",
    ) as Shape["build"];
  } catch {
    // The host forbids code made from text.
    return undefined;
  }
}
