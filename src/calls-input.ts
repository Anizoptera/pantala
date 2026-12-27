import type { ArrayForm, CallForm } from "./binding";
import { arrayKind, byteSpan, elementCount, tag } from "./brands";

// Ordinary requests and replies fit without an allocation. Larger ones get their own buffer.
export const ROOM = 16_384;
const encoder = new TextEncoder();

export const ARRAYS = {
  u8: Uint8Array,
  i8: Int8Array,
  u16: Uint16Array,
  i16: Int16Array,
  u32: Uint32Array,
  i32: Int32Array,
  f32: Float32Array,
  f64: Float64Array,
};

/** The memory of an array of these numbers. A list of another kind is copied and checked. */
function arrayBytes(
  name: string,
  form: ArrayForm,
  value: unknown,
  lifetime: "borrow" | "snapshot",
  priorBytes: number,
  reserve?: (bytes: number) => void,
): Uint8Array {
  const Numbers = ARRAYS[form];
  const kind = arrayKind(value);
  const typed = kind !== undefined && ArrayBuffer.isView(value);
  if (typed && kind === Numbers.name) {
    const bytes = byteSpan(value);
    reserve?.(priorBytes + bytes.length);
    return lifetime === "snapshot" ? bytes.slice() : bytes;
  }
  // Text or a list in place of bytes is nearly always a mistake.
  if (form === "u8" || !(typed || Array.isArray(value)))
    throw new TypeError("Pass a " + Numbers.name + " to " + name + ".");
  const list = value as ArrayLike<unknown>;
  const length = typed ? elementCount(value) : list.length;
  // Charge the destination width. A plain array can have an enormous sparse length.
  if (!Number.isSafeInteger(length) || length < 0) throw lost("invalid array length", name);
  reserve?.(priorBytes + length * Numbers.BYTES_PER_ELEMENT);
  // Only numeric views can change float width in bulk without coercing
  // caller objects. Narrowing integers still needs an exact round trip.
  const floating = form === "f64" || form === "f32";
  if (floating && (typed || length * Numbers.BYTES_PER_ELEMENT > ROOM)) {
    const copy = new ARRAYS[form](length);
    if (typed && kind !== "BigInt64Array" && kind !== "BigUint64Array")
      copy.set(list as ArrayLike<number>);
    else captureFloats(list, copy, length, name, form);
    return new Uint8Array(copy.buffer);
  }
  const copy = new Numbers(length);
  for (let index = 0; index < length; index++) {
    // Read once, because reading can run the caller's code.
    const number = list[index];
    if (typeof number === "number") {
      copy[index] = number;
      // A typed array would turn 1.5 or 300 into another integer without a word.
      if (floating || copy[index] === number) continue;
    }
    invalidElement(name, index, number, form);
  }
  return new Uint8Array(copy.buffer);
}

// Small lists with accessors can slow later bulk reads at the same site
// on V8. Keep the large float loop independent of those reads. A separate
// validation pass would read getters twice and could copy a different value.
function captureFloats(
  list: ArrayLike<unknown>,
  copy: Float32Array | Float64Array,
  length: number,
  name: string,
  form: ArrayForm,
) {
  for (let index = 0; index < length; index++) {
    const number = list[index];
    if (typeof number !== "number") invalidElement(name, index, number, form);
    copy[index] = number;
  }
}

function invalidElement(name: string, index: number, value: unknown, form: ArrayForm): never {
  const found = typeof value === "number" ? value : typeof value;
  throw new TypeError(
    name + " did not run: element " + index + " is " + found + ", which is no " + form + ".",
  );
}

// Bit operators would lose the size of an array above 2 GB.
const aligned = (length: number) => Math.ceil(length / 8) * 8;

/** Bytes found inside JSON. */
type Beside = { parts: Uint8Array[]; length: number };

// Bound the snapshot without reading user fields twice or implementing another JSON
// serializer. Charge only bytes guaranteed to survive printing. UTF-8 needs at least
// one byte per UTF-16 unit. The final encoding accounts for escapes and wider text.
type Charge = (additional: number) => void;

/** Rust reads no deeper, and a value that contains itself never ends. */
const DEEPEST = 128;

const REMEDIES: Record<string, string> = {
  Promise: "Await it first.",
  Map: "Pass Object.fromEntries(map).",
  Set: "Pass [...set].",
  function: "Only an argument of its own can be a function.",
};

const lost = (kind: string, key: string) =>
  new TypeError(
    "JSON would lose this " +
      kind +
      (key ? " at " + JSON.stringify(key) : "") +
      ". " +
      (REMEDIES[kind] ??
        "Pass null for no value, a plain object, a list, or numbers as an argument of their own."),
  );

const prototypeOf = Object.getPrototypeOf as (value: object) => object | null;

// A caller can install Array.prototype.toJSON even after a list was checked. Keep it
// off the argument tuple, byte offsets and finished lists. Caller lists still get their hook.
function wireList<T extends unknown[]>(values: T): T {
  Object.setPrototypeOf(values, null);
  return values;
}

/**
 * The one judge of what crosses inside JSON. It returns what to print, or throws while nothing ran.
 *
 * Printing alone gives {} or null for whatever it has no word for, and Rust would run as if the
 * caller had given nothing. So this names what is allowed, and everything else is refused. A list of
 * what is lost would miss the next class a host adds. Bytes become their place beside the JSON and
 * big integers their digits, where the call has room for them.
 */
function cross(
  value: unknown,
  beside: Beside | undefined,
  key: string,
  depth: number,
  charge?: Charge,
): unknown {
  switch (typeof value) {
    case "string":
      charge?.(value.length);
      return value;
    case "boolean":
    case "undefined":
      return value;
    case "number":
      if (Number.isFinite(value)) return value;
      throw lost(String(value), key);
    case "bigint":
      if (beside) return String(value);
  }
  if (typeof value !== "object") throw lost(typeof value, key);
  if (value === null) return value;
  if (depth === DEEPEST)
    throw new TypeError("This value contains itself or lies deeper than " + DEEPEST + " levels.");
  // Storage survives a prototype change. Enumerating a view as a record
  // would turn its elements into fields or silently erase a DataView.
  const view = ArrayBuffer.isView(value) ? value : undefined;
  const numbers = view ? arrayKind(value) : undefined;
  if (view && beside && numbers === "Uint8Array") {
    // A later getter can change this span or return it again with different contents.
    const span = byteSpan(view);
    charge?.((beside.parts.length ? 0 : 8) + span.length);
    const bytes = new Uint8Array(span);
    const place = wireList([beside.length, bytes.length]);
    beside.parts.push(bytes);
    beside.length += bytes.length;
    return place;
  }
  if (numbers) throw lost(numbers, key);
  // Objects of the service and dates say themselves what they are.
  const describe: unknown = Reflect.get(value, "toJSON");
  if (typeof describe === "function") {
    const said: unknown = Reflect.apply(describe, value, [key]);
    if (said === null && tag(value) === "Date") throw lost("invalid Date", key);
    return cross(said, beside, key, depth + 1, charge);
  }
  // Only print owned data. A second read, even through slice or spread, can run a getter
  // again or observe a change made by a later field after the first one passed validation.
  if (Array.isArray(value)) {
    const list: unknown[] = [];
    const length = value.length;
    if (!Number.isSafeInteger(length) || length < 0) throw lost("invalid array length", key);
    // One byte per item and one separator or bracket. Leave the other bracket
    // for the parent's item charge, even if this list is itself inside a list.
    charge?.(2 * length);
    for (let index = 0; index < length; index++)
      list.push(cross(value[index], beside, String(index), depth + 1, charge));
    return wireList(list);
  }
  if (view) throw lost("DataView", key);
  const prototype = prototypeOf(value);
  // The second test finds the plain objects of another page or realm.
  const plain =
    prototype === Object.prototype || prototype === null || prototypeOf(prototype) === null;
  if (!plain) {
    const kind = tag(value);
    if (/^(Number|String|Boolean)$/.test(kind))
      return cross(value.valueOf(), beside, key, depth + 1, charge);
    if (kind !== "Object") throw lost(kind, key);
  }
  let empty = true;
  // A field named __proto__ is data too. Keep it even if its value is another object.
  const fields: Record<string, unknown> = Object.create(null);
  for (const name of Object.keys(value)) {
    empty = false;
    const item: unknown = name === "toJSON" ? describe : Reflect.get(value, name);
    const field = cross(item, beside, name, depth + 1, charge);
    // An omitted field contributes neither its name nor a colon.
    if (field !== undefined) charge?.(name.length + 3);
    fields[name] = field;
  }
  // A class that shows no fields keeps its state where printing cannot see it.
  if (empty && !plain) throw lost("object without fields of its own", key);
  return fields;
}

function framed(text: string, beside?: Beside, offset = 0): Uint8Array {
  const json = encoder.encode(text);
  if (!beside && !offset) return json;
  // Leave room for aligned arrays so the completed frame needs no second copy.
  const start = beside ? offset + 8 : offset;
  const frame = new Uint8Array(start + json.length + (beside?.length ?? 0));
  frame.set(json, start);
  if (!beside) return frame;
  // Four zero bytes distinguish a packed payload from plain JSON.
  new DataView(frame.buffer).setUint32(offset + 4, json.length, true);
  let at = start + json.length;
  for (const part of beside.parts) {
    frame.set(part, at);
    at += part.length;
  }
  return frame;
}

/** The service whose arguments are being printed. It accepts only objects of its own. */
export let printing: object | undefined;

function print(
  service: object,
  value: unknown,
  beside?: Beside,
  charge?: Charge,
): string | undefined {
  const outer = printing;
  printing = service;
  try {
    return JSON.stringify(cross(value, beside, "", 0, charge));
  } finally {
    printing = outer;
  }
}

/** A finished request. Without `bytes` it lies in the shared room. */
export type Request = { length: number; bytes?: Uint8Array | undefined };

export function encode(
  service: object,
  form: CallForm,
  args: unknown[],
  object: number | undefined,
  // Only an immediate call has a lane. A queued request must own every byte.
  share?: () => Uint8Array,
  reserve?: (bytes: number) => void,
): Request {
  const { takes } = form;
  if (args.length > takes.length)
    throw new TypeError(
      form.name + " takes " + takes.length + " arguments, not " + args.length + ".",
    );
  let text = "";
  let beside: Beside | undefined;
  const arrays: Uint8Array[] = [];
  let arraySize = 0;
  if (takes[0] === "text") {
    const [only] = args;
    // The encoder would replace half of a surrogate pair without a word.
    if (typeof only !== "string" || /\p{Surrogate}/u.test(only))
      throw new TypeError("Pass a well-formed string to " + form.name + ".");
    text = only;
  } else {
    const json: unknown[] = object === undefined ? [] : [object];
    // Only a lone immediate view reaches dispatch without another argument running JS.
    const lifetime = share && takes.length === 1 ? "borrow" : "snapshot";
    for (const [index, crosses] of takes.entries()) {
      // A missing argument becomes null, which Rust reads as None or refuses.
      // A function has become its number by now.
      if (crosses === "json" || crosses === "function") json.push(args[index]);
      else if (crosses !== "text") {
        const bytes = arrayBytes(form.name, crosses, args[index], lifetime, arraySize, reserve);
        arrays.push(bytes);
        arraySize += aligned(bytes.length);
      }
    }
    if (json.length) {
      let minimum = aligned(4 * arrays.length) + arraySize;
      const charge = reserve && ((bytes: number) => reserve((minimum += bytes)));
      if (form.packs) beside = { parts: [], length: 0 };
      text = print(service, wireList(json), beside, charge) ?? "";
      if (!beside?.parts.length) beside = undefined;
    }
  }
  const [array] = arrays;
  // UTF-8 needs at least one byte per UTF-16 unit. Never refuse on worst-case
  // capacity. The actual byte count decides admission after encoding.
  if (text)
    reserve?.(
      aligned(4 * arrays.length) + arraySize + text.length + (beside ? 8 + beside.length : 0),
    );
  if (!array) {
    if (!beside && share && text.length * 3 <= ROOM)
      return { length: encoder.encodeInto(text, share()).written };
    const bytes = framed(text, beside);
    return { length: bytes.length, bytes };
  }
  // Rust can read a lone array where it is.
  if (!text && arrays.length === 1) return { length: array.length, bytes: array };
  // The lengths of the arrays, the arrays and the JSON. Each starts at a multiple of eight, so Rust
  // can read numbers in place.
  let at = aligned(4 * arrays.length);
  const prefix = at + arraySize;
  // Direct calls encode into the destination. A queued call must not
  // retain the worst-case UTF-8 capacity for its entire wait.
  const frame = beside || (!share && text) ? framed(text, beside, prefix) : undefined;
  const room = prefix + 3 * text.length;
  const shared = !frame && share && room <= ROOM ? share() : undefined;
  const target = frame ?? shared ?? new Uint8Array(room);
  for (const [index, part] of arrays.entries()) {
    for (let byte = 0; byte < 4; byte++) target[4 * index + byte] = part.length >>> (8 * byte);
    target.set(part, at);
    at += aligned(part.length);
  }
  if (frame) return { length: frame.length, bytes: frame };
  if (text) at += encoder.encodeInto(text, target.subarray(at)).written;
  return { length: at, bytes: shared ? undefined : at === room ? target : target.subarray(0, at) };
}

// Rust uses zero for a direct callback and a question ID for an async one.
// Reserve the ID and status up front to avoid copying the payload to prepend them.
const CALLBACK_HEADER = 5;
function callbackReply(
  id: number,
  status: "answer" | "failure",
  reply: Uint8Array,
  written?: number,
): Request {
  // Wasm lends a view at an offset inside the instance's memory.
  new DataView(reply.buffer, reply.byteOffset).setUint32(0, id, true);
  reply[4] = status === "answer" ? 1 : 0;
  // The shared lane already holds the bytes. Passing its view as an
  // owned request would make Wasm copy the reply onto itself.
  return written === undefined
    ? { length: reply.length, bytes: reply }
    : { length: CALLBACK_HEADER + written };
}

/** Throws where the value cannot cross, so the caller of an immediate call learns it as well as Rust. */
export function callbackAnswer(
  id: number,
  service: { request(): Uint8Array },
  value: unknown,
): Request {
  const beside: Beside = { parts: [], length: 0 };
  const text = print(service, value, beside) ?? "null";
  // Printing can reenter Rust and grow Wasm memory. Borrow only after
  // conversion, through the synchronous send that consumes this reply.
  const packed = beside.parts.length ? beside : undefined;
  if (packed || CALLBACK_HEADER + 3 * text.length > ROOM)
    return callbackReply(id, "answer", framed(text, packed, CALLBACK_HEADER));
  const room = service.request();
  const { written } = encoder.encodeInto(text, room.subarray(CALLBACK_HEADER));
  return callbackReply(id, "answer", room, written);
}

export function callbackFailure(id: number, error: unknown) {
  // Even a plain object with no prototype can throw during conversion.
  // Rust still needs its failure reply or the pending call never resumes.
  let bytes: Uint8Array;
  try {
    bytes = framed(String(error), undefined, CALLBACK_HEADER);
  } catch {
    bytes = framed(
      "The JS callback threw a value without a printable message.",
      undefined,
      CALLBACK_HEADER,
    );
  }
  return callbackReply(id, "failure", bytes);
}
