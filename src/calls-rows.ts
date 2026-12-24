// Turns the columns of calls/columns.rs into the objects JSON would have given.

/** The first byte of columns. No JSON starts with it. */
const COLUMNS = 1;
/** Four numbers. */
const HEADER = 16;
const NUMBERS = 1;
const TRUTHS = 2;
const TEXTS = 3;
const NULL = 1;
const ABSENT = 2;

const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
const aligned = (length: number) => Math.ceil(length / 8) * 8;

type Column = { cells: ArrayLike<unknown>; states: Uint8Array | undefined };
type Build = (cells: readonly ArrayLike<unknown>[], rows: number) => unknown[];

/** The list, or nothing when the bytes are JSON. */
export function readRows(bytes: Uint8Array): unknown[] | undefined {
  if (bytes[0] !== COLUMNS) return undefined;
  // Numbers are read in place, and WebAssembly memory can put the reply anywhere.
  const { buffer, byteOffset, length } = bytes.byteOffset % 8 ? bytes.slice() : bytes;
  const words = new Uint32Array(buffer, byteOffset, length / 4);
  const rows = words[1]!;
  let at = HEADER;
  const part = <T>(
    View: new (from: ArrayBufferLike, at: number, length: number) => T,
    count: number,
    size: number,
  ) => {
    const view = new View(buffer, byteOffset + at, count);
    at += aligned(count * size);
    return view;
  };

  const names = decoder.decode(part(Uint8Array, words[3]!, 1));
  const columns: Column[] = [];
  for (let left = words[2]!; left; left--) {
    const [kind, hasStates, textLength] = part(Uint32Array, 3, 4) as unknown as [
      number,
      number,
      number,
    ];
    const states = hasStates ? part(Uint8Array, rows, 1) : undefined;
    let cells: ArrayLike<unknown>;
    if (kind === NUMBERS) cells = part(Float64Array, rows, 8);
    else if (kind === TRUTHS) cells = Array.from(part(Uint8Array, rows, 1), Boolean);
    else if (kind === TEXTS) {
      const lengths = part(Uint32Array, rows, 4);
      // One decode for the column. One for each text takes several times as long.
      cells = cut(decoder.decode(part(Uint8Array, textLength, 1)), lengths);
    } else cells = Array<null>(rows).fill(null);
    if (kind && states?.includes(NULL))
      cells = Array.from(cells, (cell, row) => (states[row] === NULL ? null : cell));
    columns.push({ cells, states });
  }
  // Bare values have no names.
  return names ? build(names, columns, rows) : Array.from(columns[0]!.cells);
}

function cut(text: string, lengths: Uint32Array): string[] {
  const texts: string[] = [];
  let at = 0;
  for (const length of lengths) texts.push(text.slice(at, (at += length)));
  return texts;
}

/** By the names of the fields, which are constants in the Rust code. */
const builders = new Map<string, Build | undefined>();

function build(names: string, columns: readonly Column[], length: number): unknown[] {
  if (!columns.some(({ states }) => states?.includes(ABSENT))) {
    if (!builders.has(names)) builders.set(names, compile(names));
    const compiled = builders.get(names);
    if (compiled)
      return compiled(
        columns.map(({ cells }) => cells),
        length,
      );
  }
  const keys = JSON.parse(names) as string[];
  const rows = Array.from({ length }, () => ({}) as Record<string, unknown>);
  // Column by column. Row by row takes Node.js 20 times as long on a long list.
  for (const [index, { cells, states }] of columns.entries())
    for (let row = 0; row < length; row++)
      if (states?.[row] !== ABSENT) rows[row]![keys[index]!] = cells[row];
  return rows;
}

/** An object written out in code takes half as long to make as one filled by name. */
function compile(names: string): Build | undefined {
  const keys = JSON.parse(names) as string[];
  const fields = keys.map((key, index) => JSON.stringify(key) + ": c" + index + "[row]");
  try {
    return new Function(
      "[" + keys.map((_, index) => "c" + index) + "]",
      "length",
      "const rows = []; for (let row = 0; row < length; row++) rows.push({ " +
        fields +
        " }); return rows;",
    ) as Build;
  } catch {
    // The host forbids code made from text.
    return undefined;
  }
}
