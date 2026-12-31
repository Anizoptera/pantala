import type { CallForm, CallTable } from "./binding";
import { LISTEN, PROTOCOL, TYPES, operationOf } from "./calls-wire";
import type { Entry } from "./calls-wire";
import { explained } from "./explained";

/** A table without its interface, which only the compiler reads. */
export type RawTable = Pick<
  CallTable<object>,
  "symbol" | "marker" | "addon" | "types" | "port" | "limit" | "inputLimit" | "calls" | "parts"
>;

/** The modules behind a table. Every host asks before it loads anything. */
export function partsOf({ parts, symbol, marker, types, limit, inputLimit }: RawTable) {
  const modules: NonNullable<RawTable["parts"]> = parts ?? [
    { name: "", symbol, marker, types, limit, inputLimit, first: 0 },
  ];
  for (const part of modules) {
    // No place for the first call would leave it waiting forever, and NaN bounds nothing.
    if (part.limit !== undefined && !(Number.isSafeInteger(part.limit) && part.limit > 0))
      throw new RangeError("Use a positive safe integer for limit, or omit it.");
    if (part.inputLimit !== undefined && !(part.inputLimit >= 0))
      throw new RangeError("Use a number of bytes for inputLimit, or omit it.");
  }
  return modules;
}

/**
 * The table for a build that leaves some modules out, such as one that cannot exist on this system,
 * or nothing if that is not what is wrong. A module from other source still says that it is there,
 * so the build stays refused.
 */
export function builtTable(table: RawTable, has: (symbol: string) => boolean) {
  const { parts } = table;
  if (!parts) return;
  const built = parts.map((part) => ({
    ...part,
    absent: part.marker !== undefined && !has(part.marker),
  }));
  const first = built.find(({ absent }) => !absent);
  if (!first || built.every(({ absent }) => !absent)) return;
  return { ...table, symbol: first.symbol, types: first.types, parts: built };
}

/** How an addon tells its services apart: the last 52 bits of the symbol. */
export const serviceNumber = (symbol: string) => Number("0x" + symbol.slice(-13));

/** Streams have a class of their own, which no other module can name. */
export const isClass = (on: string | undefined) => on !== undefined && !on.endsWith("()");

export function joinedTable(tables: Readonly<Record<string, RawTable>>) {
  const entries = Object.entries(tables);
  const [first] = entries;
  if (!first) throw new TypeError("Join at least one table.");
  const calls: CallForm[] = [];
  const parts = [];
  const owners = new Map<string, string>();
  for (const [name, table] of entries) {
    if (name === "close") throw new TypeError("Rename this group. The service owns close.");
    if (table.parts) throw new TypeError("Join the tables inside " + name + " here instead.");
    for (const { on } of table.calls) {
      if (on === undefined || !isClass(on)) continue;
      const owner = owners.get(on) ?? name;
      // An answer names only the class.
      if (owner !== name)
        throw new TypeError(owner + " and " + name + " both export " + on + ". Rename one.");
      owners.set(on, name);
    }
    const { symbol, marker, types, limit, inputLimit } = table;
    parts.push({ name, symbol, marker, types, limit, inputLimit, first: calls.length });
    calls.push(...table.calls);
  }
  if (calls.length >= LISTEN)
    throw new TypeError("These tables hold " + calls.length + " calls. Join fewer.");
  const port = entries.some(([, table]) => table.port);
  const addon = entries.every(([, table]) => table.addon);
  const { symbol, types } = first[1];
  return { symbol, types, addon, port, calls, parts };
}

/**
 * One entry for all modules. Every host gets it here, so none can skip the check. The symbol names only the signatures. A library with a renamed field has the same one, and
 * its answers would lack that field without a word. `nothing` is an empty buffer on this host.
 */
export function checkedEntry(
  table: RawTable,
  entries: Entry[],
  nothing: Uint8Array | number,
): Entry {
  const parts = partsOf(table);
  for (const [index, { name, types, absent }] of parts.entries()) {
    if (absent) continue;
    // The library adds its protocol to its types. An addon answers NaN when the symbol differs too.
    const spoken = entries[index]!(TYPES, nothing, 0, nothing, 0) - types;
    if (spoken === PROTOCOL) continue;
    // Other types differ by about as much as the numbers themselves.
    throw explained(
      spoken > 0 && spoken < 1000
        ? `The library speaks protocol ${spoken} and this JavaScript package protocol ${PROTOCOL}. Install the Rust crate and the package from one release, rebuild the library and run cargo test to regenerate the tables.`
        : `Type mismatch for ${name || "this service"}. The library and TypeScript came from different source. Check which library loaded. Rebuild it and run cargo test to regenerate the tables.`,
    );
  }
  return routed(table, entries);
}

/** Send each call to the entry of its module. */
export function routed(table: RawTable, entries: Entry[]): Entry {
  const parts = partsOf(table);
  const [only] = entries;
  if (only && entries.length === 1) return only;
  // The join groups consecutive call numbers. Look each module up once.
  const present = parts.findIndex(({ absent }) => !absent);
  const shared = { entry: entries[present]!, first: 0 };
  let route = shared;
  let next = 0;
  const routes = table.calls.map((_, number) => {
    // Empty modules can share a start with the following module.
    while (parts[next]?.first === number) {
      route = { entry: entries[next]!, first: number };
      next++;
    }
    return route;
  });
  return (call, request, length, reply, capacity) => {
    // Runtime requests use the first module. Subtraction preserves the port bits.
    const { entry, first } = routes[operationOf(call)] ?? shared;
    return entry(call - first, request, length, reply, capacity);
  };
}
