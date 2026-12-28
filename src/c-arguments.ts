import { byteSpan, isUint8Array } from "./brands";

const encoder = new TextEncoder();

// Native C and Blood Wasm must see the same span. A string owns its
// terminator, while a mutable view still refers to the caller's storage.
export function cSpan(name: string, value: unknown, text: boolean) {
  if (value === null) return null;
  if (text) {
    if (typeof value !== "string" || !value.isWellFormed() || value.includes("\0"))
      throw new TypeError(
        "Pass " + name + " a well-formed string without a zero character or null.",
      );
    return encoder.encode(value + "\0");
  }
  if (!isUint8Array(value)) throw new TypeError("Pass a Uint8Array or null to " + name + ".");
  return byteSpan(value);
}
