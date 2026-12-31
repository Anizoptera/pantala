import type { ArrayForm, CallForm } from "./binding";
import type { Lane } from "./calls-lanes";
import { arrayKind, byteSpan, elementCount, isShared, tag } from "./brands";
import { ANSWERED, NAMES } from "./calls-numbers";
import { ownField } from "./own-field";

// Ordinary requests and replies fit without an allocation. Larger ones get their own buffer.
export const ROOM = 16_384;
const encoder = new TextEncoder();
const NOTHING = new Uint8Array(0);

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
  fits?: (bytes: number) => void,
): Uint8Array {
  const Numbers = ARRAYS[form];
  const kind = arrayKind(value);
  const typed = kind !== undefined && ArrayBuffer.isView(value);
  if (typed && kind === Numbers.name) {
    const bytes = byteSpan(value);
    fits?.(bytes.length);
    return lifetime === "snapshot" ? bytes.slice() : bytes;
  }
  // Text or a list in place of bytes is nearly always a mistake.
  if (form === "u8" || !(typed || Array.isArray(value)))
    throw new TypeError("Pass a " + Numbers.name + " to " + name + ".");
  const list = value as ArrayLike<unknown>;
  const length = typed ? elementCount(value) : list.length;
  fits?.(length * Numbers.BYTES_PER_ELEMENT);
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

/** Rust reads no deeper, and a value that contains itself never ends. */
const DEEPEST = 128;

const REMEDIES: Record<string, string> = {
  Promise: "Await it first.",
  Map: "Pass Object.fromEntries(map).",
  Set: "Pass [...set].",
  function: "Only an argument of its own can be a function.",
};

const lost = (kind: string, key: string | number) =>
  new TypeError(
    "JSON would lose this " +
      kind +
      (key !== "" ? " at " + JSON.stringify(key) : "") +
      ". " +
      (REMEDIES[kind] ??
        "Pass null for no value, a plain object, a list, or numbers as an argument of their own."),
  );

/** Most fields. Judging them without a call saves Bun a fifth of the time a list takes. */
const crossesAsIs = (value: unknown) =>
  typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);

const prototypeOf = Object.getPrototypeOf as (value: object) => object | null;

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
  // A list passes the index as it is. Making text of each one costs a third of a long list.
  key: string | number,
  depth: number,
): unknown {
  switch (typeof value) {
    case "string":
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
    const bytes = byteSpan(view);
    const place = [beside.length, bytes.length];
    beside.parts.push(bytes);
    beside.length += bytes.length;
    return place;
  }
  if (numbers) throw lost(numbers, key);
  // Objects of the service and dates say themselves what they are.
  const describe: unknown = Reflect.get(value, "toJSON");
  if (typeof describe === "function") {
    const said: unknown = Reflect.apply(describe, value, [String(key)]);
    if (said === null && tag(value) === "Date") throw lost("invalid Date", key);
    return cross(said, beside, key, depth + 1);
  }
  // Only print owned data. A second read, even through slice or spread, can run a getter
  // again or observe a change made by a later field after the first one passed validation.
  if (Array.isArray(value)) {
    const list: unknown[] = [];
    const { length } = value;
    for (let index = 0; index < length; index++) {
      const item: unknown = value[index];
      list.push(crossesAsIs(item) ? item : cross(item, beside, index, depth + 1));
    }
    return list;
  }
  if (view) throw lost("DataView", key);
  const prototype = prototypeOf(value);
  // The second test finds the plain objects of another page or realm.
  const plain =
    prototype === Object.prototype || prototype === null || prototypeOf(prototype) === null;
  if (!plain) {
    const kind = tag(value);
    if (/^(Number|String|Boolean)$/.test(kind))
      return cross(value.valueOf(), beside, key, depth + 1);
    if (kind !== "Object") throw lost(kind, key);
  }
  let empty = true;
  // An object without a prototype would print several times slower on V8.
  const fields: Record<string, unknown> = {};
  for (const name of Object.keys(value)) {
    empty = false;
    const item: unknown = name === "toJSON" ? describe : Reflect.get(value, name);
    const field = crossesAsIs(item) ? item : cross(item, beside, name, depth + 1);
    // Asking of every name whether it is inherited would add a step to each field. The language
    // refuses to assign the others aloud. It accepts this one and loses the data.
    if (name === "__proto__") ownField(fields, name, field);
    else
      try {
        fields[name] = field;
      } catch {
        ownField(fields, name, field);
      }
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

/** Stands for an opened service while arguments are printed. */
export type Printer = {
  request(): Uint8Array;
  /** Where every object that is printed leaves its number. */
  named?: number[] | undefined;
};

/** The service whose arguments are being printed. It accepts only objects of its own. */
export let printing: Printer | undefined;

function print(service: Printer, value: unknown, beside?: Beside): string | undefined {
  const outer = printing;
  printing = service;
  try {
    return JSON.stringify(cross(value, beside, "", 0));
  } finally {
    printing = outer;
  }
}

/** A finished request. Without `bytes` it lies in the shared room. */
export type Request = { length: number; bytes?: Uint8Array | undefined };

function requireCount({ name, takes }: CallForm, args: unknown[]) {
  if (args.length > takes.length)
    throw new TypeError(name + " takes " + takes.length + " arguments, not " + args.length + ".");
}

/** Without a value the empty request says it all, whatever the function takes. */
export const takesSingles = ({ takes }: CallForm) =>
  takes.every((crosses) => crosses === "number" || crosses === "boolean");

/** Runs no code of the caller, unlike everything that reads an object. */
export function encodeSingles(
  _service: object,
  form: CallForm,
  args: unknown[],
  object: number | undefined,
  share?: Lane,
): Request {
  requireCount(form, args);
  const { name, takes } = form;
  const first = object === undefined ? 0 : 1;
  const length = 8 * (first + takes.length);
  const bytes = share ? undefined : new Uint8Array(length);
  const values = share ? share.fields() : new DataView(bytes!.buffer);
  if (object !== undefined) values.setFloat64(0, object, true);
  for (let index = 0; index < takes.length; index++) {
    const value = args[index];
    const kind = takes[index];
    if (typeof value !== kind || (kind === "number" && !Number.isFinite(value)))
      throw new TypeError(
        `${name} did not run: argument ${index + 1} is ${typeof value === "number" ? value : typeof value}, not a ${kind === "number" ? "finite number" : kind}.`,
      );
    values.setFloat64(8 * (first + index), Number(value), true);
  }
  return { length, bytes };
}

export function encode(
  service: Printer,
  form: CallForm,
  args: unknown[],
  object: number | undefined,
  // Only an immediate call has a lane. A queued request must own every byte.
  share?: Lane,
  // Refuses numbers that cannot fit before copying them.
  fits?: (bytes: number) => void,
): Request {
  const { takes } = form;
  requireCount(form, args);
  if (takes[0] === "text") {
    const only = args[0];
    // The encoder would replace half of a surrogate pair without a word.
    if (typeof only !== "string" || !only.isWellFormed())
      throw new TypeError("Pass a well-formed string to " + form.name + ".");
    if (share && only.length * 3 <= ROOM)
      return { length: encoder.encodeInto(only, share.request()).written };
    // Bun keeps a joined text in pieces and `encode` then takes up to 25 times longer, every time.
    // `encodeInto` joins them, even into nothing. Merely reading a character would be optimized away.
    encoder.encodeInto(only, NOTHING);
    const bytes = encoder.encode(only);
    return { length: bytes.length, bytes };
  }
  let text = "";
  let beside: Beside | undefined;
  const arrays: Uint8Array[] = [];
  let arraySize = 0;
  const json: unknown[] = object === undefined ? [] : [object];
  // A composite request copies its views into the frame before yielding.
  const lifetime = share || takes.length > 1 || object !== undefined ? "borrow" : "snapshot";
  for (const [index, crosses] of takes.entries()) {
    // A missing argument becomes null, which Rust reads as None or refuses.
    // A function or an object of the caller has become its number by now.
    if (crosses === "json" || crosses === "function" || crosses === "interface")
      json.push(args[index]);
    else {
      // Text and single values stand beside no other kind.
      const kind = crosses as ArrayForm;
      const bytes = arrayBytes(form.name, kind, args[index], lifetime, fits);
      arrays.push(bytes);
      arraySize += aligned(bytes.length);
    }
  }
  if (json.length) {
    if (form.packs) beside = { parts: [], length: 0 };
    text = print(service, json, beside) ?? "";
    if (!beside?.parts.length) beside = undefined;
  }
  const [array] = arrays;
  if (!array) {
    if (!beside && share && text.length * 3 <= ROOM)
      return { length: encoder.encodeInto(text, share.request()).written };
    const bytes = framed(text, beside);
    return { length: bytes.length, bytes };
  }
  // Rust can read a lone array where it is, unless another worker could change it meanwhile. Safe Rust
  // relies on a slice that stands still: text it has checked must still be text when it reads on.
  if (!text && arrays.length === 1)
    return { length: array.length, bytes: isShared(array.buffer) ? array.slice() : array };
  // The lengths of the arrays, the arrays and the JSON. Each starts at a multiple of eight, so Rust
  // can read numbers in place.
  let at = aligned(4 * arrays.length);
  const prefix = at + arraySize;
  // Direct calls encode into the destination. A queued call must not
  // retain the worst-case UTF-8 capacity for its entire wait.
  const frame = beside || (!share && text) ? framed(text, beside, prefix) : undefined;
  const room = prefix + 3 * text.length;
  const shared = !frame && share && room <= ROOM ? share.request() : undefined;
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
  reply[4] = status === "answer" ? ANSWERED : 0;
  // The shared lane already holds the bytes. Passing its view as an
  // owned request would make Wasm copy the reply onto itself.
  return written === undefined
    ? { length: reply.length, bytes: reply }
    : { length: CALLBACK_HEADER + written };
}

/** Throws where the value cannot cross, so the caller of an immediate call learns it as well as Rust. */
export function callbackAnswer(id: number, service: Printer, value: unknown): Request {
  const beside: Beside = { parts: [], length: 0 };
  const outer = service.named;
  const named: number[] = (service.named = []);
  let text: string;
  try {
    text = print(service, value, beside) ?? "null";
  } finally {
    service.named = outer;
  }
  // Printing can reenter Rust and grow Wasm memory. Borrow only after
  // conversion, through the synchronous send that consumes this reply.
  const packed = beside.parts.length ? beside : undefined;
  if (id && named.length) {
    // Rust reads this answer later on another thread. By then JavaScript can have closed or
    // forgotten the objects, so Rust takes them as the answer arrives.
    const numbers = new Uint32Array([named.length, ...named]);
    const start = CALLBACK_HEADER + numbers.byteLength;
    const frame = framed(text, packed, start);
    frame.set(new Uint8Array(numbers.buffer), CALLBACK_HEADER);
    const reply = callbackReply(id, "answer", frame);
    frame[4]! |= NAMES;
    return reply;
  }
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
