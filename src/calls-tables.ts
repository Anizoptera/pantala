import type { CallForm, CallTable } from "./binding";
import { TYPES } from "./calls-wire";
import type { Entry } from "./calls-wire";
import { explained } from "./explained";

/** A table without its interface, which only the compiler reads. */
type RawTable = Pick<
  CallTable<object>,
  "symbol" | "types" | "port" | "limit" | "inputLimit" | "calls" | "parts"
>;

/** The modules behind a table. */
export const partsOf = ({ parts, symbol, types, limit, inputLimit }: RawTable) =>
  parts ?? [{ name: "", symbol, types, limit, inputLimit, first: 0 }];

// A zero concurrency limit queues even the first call forever. NaN makes every
// byte comparison false. Reject both before loading, even for one member of a join.
function checkedLimits<T extends { limit?: number | undefined; inputLimit?: number | undefined }>(
  part: T,
): T {
  const { limit, inputLimit } = part;
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw new RangeError("Use a positive safe integer for limit, or omit it.");
  if (inputLimit !== undefined && (!Number.isSafeInteger(inputLimit) || inputLimit < 0))
    throw new RangeError("Use a nonnegative safe integer for inputLimit, or omit it.");
  return part;
}

// The fingerprint identifies argument positions and the reply decoder as
// well as the method name. Keep the same description from choice to dispatch.
export function captureTable<T extends object>(table: CallTable<T>): CallTable<T> {
  const copy = checkedLimits({ ...table });
  const calls = copy.calls.map(({ takes, ...form }) => ({ ...form, takes: [...takes] }));
  return copy.parts
    ? { ...copy, calls, parts: copy.parts.map((part) => checkedLimits({ ...part })) }
    : { ...copy, calls };
}

/** Streams have a class of their own, which no other module can name. */
export const isClass = (on: string | undefined) => on !== undefined && !on.endsWith("()");

export function joinedTable(tables: Readonly<Record<string, RawTable>>) {
  const entries = Object.entries(tables).map(
    ([name, table]) => [name, captureTable(table)] as const,
  );
  const [first] = entries;
  if (!first) throw new TypeError("Join at least one table.");
  const calls: CallForm[] = [];
  const parts = [];
  const owners = new Map<string, string>();
  for (const [name, table] of entries) {
    if (name === "close") throw new TypeError("Rename this group. The service owns close.");
    if (table.parts) throw new TypeError("Join the tables inside " + name + " here instead.");
    for (const { on = "" } of table.calls.filter((form) => isClass(form.on))) {
      const owner = owners.get(on) ?? name;
      // An answer names only the class.
      if (owner !== name)
        throw new TypeError(owner + " and " + name + " both export " + on + ". Rename one.");
      owners.set(on, name);
    }
    const { symbol, types, limit, inputLimit } = table;
    parts.push({ name, symbol, types, limit, inputLimit, first: calls.length });
    calls.push(...table.calls);
  }
  if (calls.length >= TYPES)
    throw new TypeError("These tables hold " + calls.length + " calls. Join fewer.");
  const port = entries.some(([, table]) => table.port);
  const { symbol, types } = first[1];
  return { symbol, types, port, calls, parts };
}

/**
 * Send each call to the symbol of its module. Every host gets its entry here, so none can skip the
 * check. The symbol names only the signatures. A library with a renamed field has the same one, and
 * its answers would lack that field without a word. `nothing` is an empty buffer on this host.
 */
export function checkedEntry(
  table: RawTable,
  entries: Entry[],
  nothing: Uint8Array | number,
): Entry {
  const parts = partsOf(table);
  for (const [index, { name, types }] of parts.entries())
    // An addon answers NaN when the symbol differs too.
    if (entries[index]!(TYPES, nothing, 0, nothing, 0) !== types)
      throw explained(
        `Type mismatch for ${name || "this service"}. The library and TypeScript came from different source. Check which library loaded. Rebuild it and run cargo test to regenerate the tables.`,
      );
  const [only] = entries;
  if (only && entries.length === 1) return only;
  // Snapshot each offset once. A later edit to the caller's table must
  // never redirect a live call. The join groups consecutive call numbers.
  const shared = { entry: entries[0]!, first: 0 };
  let route = shared;
  let next = 1;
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
    const { entry, first } = routes[call & 0xfff] ?? shared;
    return entry(call - first, request, length, reply, capacity);
  };
}
