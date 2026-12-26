import type { ArrayForm, CallForm } from "./binding";
import { arrayKind, byteSpan, elementCount, isUint8Array } from "./brands";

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
  if (typed && kind === Numbers.name) {
    const bytes = byteSpan(value);
    return lifetime === "snapshot" ? bytes.slice() : bytes;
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
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, pack(item, beside)]));
}

/** Four zero bytes, which no JSON has, the length of the JSON, the JSON and the bytes. */
function framed(text: string, beside: Beside): Uint8Array {
  const json = encoder.encode(text);
  const frame = new Uint8Array(8 + json.length + beside.length);
  new DataView(frame.buffer).setUint32(4, json.length, true);
  frame.set(json, 8);
  let at = 8 + json.length;
  for (const part of beside.parts) {
    frame.set(part, at);
    at += part.length;
  }
  return frame;
}

/** The service whose arguments are being printed. It accepts only objects of its own. */
export let printing: object | undefined;

function print(service: object, value: unknown): string | undefined {
  const outer = printing;
  printing = service;
  try {
    return JSON.stringify(value);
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
  let frame: Uint8Array | undefined;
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
    const beside: Beside = { parts: [], length: 0 };
    if (json.length) text = print(service, form.packs ? pack(json, beside) : json) ?? "";
    if (beside.parts.length) frame = framed(text, beside);
  }
  const [array] = arrays;
  if (!array) {
    if (frame) return { length: frame.length, bytes: frame };
    if (share && text.length * 3 <= ROOM)
      return { length: encoder.encodeInto(text, share()).written };
    const bytes = encoder.encode(text);
    return { length: bytes.length, bytes };
  }
  // Rust can read a lone array where it is.
  if (!text && arrays.length === 1) return { length: array.length, bytes: array };
  // The lengths of the arrays, the arrays and the JSON. Each starts at a multiple of eight, so Rust
  // can read numbers in place.
  // Size the queued frame exactly. The UTF-8 upper bound could retain triple
  // the JSON bytes for the entire wait.
  if (!share && text) frame ??= encoder.encode(text);
  let at = aligned(4 * arrays.length);
  let room = at + (frame?.length ?? 3 * text.length);
  for (const part of arrays) room += aligned(part.length);
  const shared = share && room <= ROOM ? share() : undefined;
  const target = shared ?? new Uint8Array(room);
  for (const [index, part] of arrays.entries()) {
    for (let byte = 0; byte < 4; byte++) target[4 * index + byte] = part.length >>> (8 * byte);
    target.set(part, at);
    at += aligned(part.length);
  }
  if (frame) {
    target.set(frame, at);
    at += frame.length;
  } else if (text) at += encoder.encodeInto(text, target.subarray(at)).written;
  return { length: at, bytes: shared ? undefined : at === room ? target : target.subarray(0, at) };
}

export function callbackAnswer(service: object, value: unknown) {
  const beside: Beside = { parts: [], length: 0 };
  const text = print(service, pack(value, beside)) ?? "null";
  return beside.parts.length ? framed(text, beside) : encoder.encode(text);
}

export function callbackFailure(error: unknown) {
  // Even a plain object with no prototype can throw during conversion.
  // Rust still needs its failure reply or the pending call never resumes.
  try {
    return encoder.encode(String(error));
  } catch {
    return encoder.encode("The JS callback threw a value without a printable message.");
  }
}
