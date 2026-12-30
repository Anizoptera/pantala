import { lendable, spanOf } from "./brands";

const encoder = new TextEncoder();

// Native C and Blood Wasm must see the same bytes. A string owns its terminator, while a view still
// refers to the caller's storage.
export function cSpan(
  name: string,
  value: unknown,
  type: "cstring" | "bytes" | "bytes+usize" | "bytes+u32",
) {
  if (value === null) return null;
  if (type === "cstring") {
    if (typeof value !== "string" || !value.isWellFormed() || value.includes("\0"))
      throw new TypeError(
        "Pass " + name + " a well-formed string without a zero character or null.",
      );
    return encoder.encode(value + "\0");
  }
  if (lendable(value, type === "bytes")) return value;
  if (type !== "bytes")
    // C counts the elements of a wider array in some functions and its bytes in others. Too large a
    // length lets it leave the array.
    throw new TypeError(
      "Pass a Uint8Array or null to " + name + '. For another array declare "bytes" and a length.',
    );
  const span = spanOf(value);
  if (!span) throw new TypeError("Pass an array view, an ArrayBuffer or null to " + name + ".");
  return span;
}
