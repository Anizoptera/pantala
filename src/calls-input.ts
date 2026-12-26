import type { ArrayForm, CallForm } from "./binding";
import { arrayKind, byteSpan, elementCount, isUint8Array, tag } from "./brands";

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
): Uint8Array {
  const Numbers = ARRAYS[form];
  const kind = arrayKind(value);
  const typed = kind !== undefined && ArrayBuffer.isView(value);
  if (typed) {
    // Refuses a buffer the caller gave away. Its length alone would pass for an empty list.
    const bytes = byteSpan(value);
    if (kind === Numbers.name) return lifetime === "snapshot" ? bytes.slice() : bytes;
  }
  // Text or a list in place of bytes is nearly always a mistake.
  if (form === "u8" || !(typed || Array.isArray(value)))
    throw new TypeError("Pass a " + Numbers.name + " to " + name + ".");
  const list = value as ArrayLike<unknown>;
  const copy = new Numbers(typed ? elementCount(value) : list.length);
  for (let index = 0; index < copy.length; index++) {
    // Read once, because reading can run the caller's code.
    const number = list[index];
    if (typeof number === "number") {
      copy[index] = number;
      // A typed array would turn 1.5 or 300 into another integer without a word.
      if (form === "f64" || form === "f32" || copy[index] === number) continue;
    }
    const found = typeof number === "number" ? number : typeof number;
    throw new TypeError(
      name + " did not run: element " + index + " is " + found + ", which is no " + form + ".",
    );
  }
  return new Uint8Array(copy.buffer);
}

// Bit operators would lose the size of an array above 2 GB.
const aligned = (length: number) => Math.ceil(length / 8) * 8;

/** Bytes found inside JSON. */
type Beside = { parts: Uint8Array[]; length: number };

/** Replace bytes at any depth by where they lie beside the JSON, and big integers by their digits. */
function pack(value: unknown, beside: Beside): unknown {
  if (typeof value === "bigint") return String(value);
  if (typeof value !== "object" || value === null) return value;
  if (isUint8Array(value)) {
    const bytes = byteSpan(value);
    const place = [beside.length, bytes.length];
    beside.parts.push(bytes);
    beside.length += bytes.length;
    return place;
  }
  if (Array.isArray(value)) return value.map((item) => pack(item, beside));
  // Objects of the service and dates print themselves.
  if ("toJSON" in value) return value;
  const entries = Object.entries(value);
  // Without fields it may be a Map, which printing refuses. A copy would hide that.
  if (!entries.length) return value;
  return Object.fromEntries(entries.map(([key, item]) => [key, pack(item, beside)]));
}

function framed(text: string, beside?: Beside, offset = 0): Uint8Array {
  const json = encoder.encode(text);
  if (!beside && !offset) return json;
  // Reserve the aligned array prefix here so large nested bytes move only once.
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

/** JSON prints these as null or {}, so Rust would run as if the caller had given nothing. */
function refuseLost(value: unknown, key = ""): void {
  let kind: string;
  if (typeof value === "number") {
    if (Number.isFinite(value)) return;
    kind = String(value);
  } else {
    if (typeof value !== "object" || value === null) return;
    if (Array.isArray(value)) {
      for (const item of value) refuseLost(item, key);
      return;
    }
    let empty = true;
    // Listing the fields first would take several times as long.
    for (const name in value) {
      if (!Object.hasOwn(value, name)) continue;
      empty = false;
      refuseLost((value as Record<string, unknown>)[name], name);
    }
    if (!empty) return;
    kind = tag(value);
    if (!(/^(Map|Set)$/.test(kind) || (kind === "Date" && Number.isNaN(Number(value))))) return;
  }
  throw new TypeError(
    "JSON would lose this " +
      kind +
      (key ? " at " + JSON.stringify(key) : "") +
      ". Pass null for no value, a plain object, a list, or numbers as an argument of their own.",
  );
}

function print(service: object, value: unknown): string | undefined {
  const outer = printing;
  printing = service;
  try {
    const text = JSON.stringify(value);
    // Only these two can hide a loss. Every other request is spared the walk.
    if (/null|{}/.test(text)) refuseLost(value);
    return text;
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
): Request {
  const { takes } = form;
  if (args.length > takes.length)
    throw new TypeError(
      form.name + " takes " + takes.length + " arguments, not " + args.length + ".",
    );
  let text = "";
  let beside: Beside | undefined;
  const arrays: Uint8Array[] = [];
  if (takes[0] === "text") {
    const [only] = args;
    // The encoder would replace half of a surrogate pair without a word.
    if (typeof only !== "string" || /\p{Surrogate}/u.test(only))
      throw new TypeError("Pass a well-formed string to " + form.name + ".");
    text = only;
  } else {
    const json: unknown[] = object === undefined ? [] : [object];
    // A composite request copies its views into the frame before yielding.
    const lifetime = share || takes.length > 1 || object !== undefined ? "borrow" : "snapshot";
    for (const [index, crosses] of takes.entries()) {
      // A missing argument becomes null, which Rust reads as None or refuses.
      if (crosses === "json") json.push(args[index]);
      else if (crosses !== "text")
        arrays.push(arrayBytes(form.name, crosses, args[index], lifetime));
    }
    if (json.length) {
      if (form.packs) beside = { parts: [], length: 0 };
      text = print(service, beside ? pack(json, beside) : json) ?? "";
      if (!beside?.parts.length) beside = undefined;
    }
  }
  const [array] = arrays;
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
  const header = 4 * arrays.length;
  let at = aligned(header);
  let prefix = at;
  for (const part of arrays) prefix += aligned(part.length);
  // Direct calls encode into the destination. A queued call must not
  // retain the worst-case UTF-8 capacity for its entire wait.
  const frame = beside || (!share && text) ? framed(text, beside, prefix) : undefined;
  const room = prefix + 3 * text.length;
  const shared = !frame && share && room <= ROOM ? share() : undefined;
  const target = frame ?? shared ?? new Uint8Array(room);
  // Rust skips alignment gaps, but they cross the boundary with the input.
  if (shared && header < at) shared.fill(0, header, at);
  for (const [index, part] of arrays.entries()) {
    for (let byte = 0; byte < 4; byte++) target[4 * index + byte] = part.length >>> (8 * byte);
    target.set(part, at);
    const end = at + part.length;
    at = aligned(end);
    if (shared && end < at) shared.fill(0, end, at);
  }
  if (frame) return { length: frame.length, bytes: frame };
  if (text) at += encoder.encodeInto(text, target.subarray(at)).written;
  return { length: at, bytes: shared ? undefined : at === room ? target : target.subarray(0, at) };
}

// Rust uses zero for a direct callback and a question ID for an async one.
// Reserve the ID and status up front to avoid copying the payload to prepend them.
function callbackReply(id: number, status: "answer" | "failure", text: string, beside?: Beside) {
  const reply = framed(text, beside, 5);
  new DataView(reply.buffer).setUint32(0, id, true);
  reply[4] = status === "answer" ? 1 : 0;
  return reply;
}

/** Throws where the value cannot cross, so the caller of an immediate call learns it as well as Rust. */
export function callbackAnswer(id: number, service: object, value: unknown): Uint8Array {
  const beside: Beside = { parts: [], length: 0 };
  const text = print(service, pack(value, beside)) ?? "null";
  return callbackReply(id, "answer", text, beside.parts.length ? beside : undefined);
}

export function callbackFailure(id: number, error: unknown) {
  // Even a plain object with no prototype can throw during conversion.
  // Rust still needs its failure reply or the pending call never resumes.
  try {
    return callbackReply(id, "failure", String(error));
  } catch {
    return callbackReply(
      id,
      "failure",
      "The JS callback threw a value without a printable message.",
    );
  }
}
