import type { CallForm, CallTable } from "./binding";
import { TYPES, operationOf } from "./calls-wire";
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

// Only our own joins contain detached, immutable data throughout. A caller's
// frozen object can still have getters. Keep no join alive for the next build.
const joined = /* @__PURE__ */ new WeakSet<object>();

function copyCall(call: CallForm) {
  // Read each property once even when a declaration has accessors.
  const form = { ...call };
  form.takes = [...form.takes];
  return form;
}

// The fingerprint identifies argument positions and the reply decoder as
// well as the method name. Keep the same description from choice to dispatch.
export function captureTable<T extends object>(table: CallTable<T>): CallTable<T> {
  if (joined.has(table)) return table;
  const copy = checkedLimits({ ...table });
  const calls = copy.calls.map(copyCall);
  return copy.parts
    ? { ...copy, calls, parts: copy.parts.map((part) => checkedLimits({ ...part })) }
    : { ...copy, calls };
}

/** Streams have a class of their own, which no other module can name. */
export const isClass = (on: string | undefined) => on !== undefined && !on.endsWith("()");

export function joinedTable(tables: Readonly<Record<string, RawTable>>) {
  let port = false;
  const calls: CallForm[] = [];
  const parts = [];
  const owners = new Map<string, string>();
  for (const [name, declaration] of Object.entries(tables)) {
    const table = checkedLimits({ ...declaration });
    if (name === "close") throw new TypeError("Rename this group. The service owns close.");
    if (table.parts) throw new TypeError("Join the tables inside " + name + " here instead.");
    const { symbol, types, limit, inputLimit } = table;
    parts.push(Object.freeze({ name, symbol, types, limit, inputLimit, first: calls.length }));
    port ||= table.port;
    for (const call of table.calls) {
      const form = copyCall(call);
      Object.freeze(form.takes);
      calls.push(Object.freeze(form));
      const { on } = form;
      if (on === undefined || !isClass(on)) continue;
      const owner = owners.get(on) ?? name;
      // An answer names only the class.
      if (owner !== name)
        throw new TypeError(owner + " and " + name + " both export " + on + ". Rename one.");
      owners.set(on, name);
    }
  }
  const [first] = parts;
  if (!first) throw new TypeError("Join at least one table.");
  if (calls.length >= TYPES)
    throw new TypeError("These tables hold " + calls.length + " calls. Join fewer.");
  const { symbol, types } = first;
  const result = Object.freeze({
    symbol,
    types,
    port,
    calls: Object.freeze(calls),
    parts: Object.freeze(parts),
  });
  joined.add(result);
  return result;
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
    const { entry, first } = routes[operationOf(call)] ?? shared;
    return entry(call - first, request, length, reply, capacity);
  };
}
