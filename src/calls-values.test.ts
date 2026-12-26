import { expect, test } from "bun:test";
import { readValue } from "./calls-values";

function unexpectedHandle(): never {
  throw Error("unexpected object");
}
const decode = (bytes: Uint8Array) =>
  readValue(bytes, { wrap: unexpectedHandle, release: unexpectedHandle });

test("side bytes belong to the reply, not the rest of the receive buffer", () => {
  // The marker names two bytes after the JSON. A short view must not
  // silently produce a shorter value or read a previous reply's tail.
  const json = new TextEncoder().encode("[42,0,2]");
  const frame = new Uint8Array(16 + json.length + 2);
  frame[0] = 2;
  const header = new DataView(frame.buffer);
  header.setUint32(4, json.length, true);
  header.setFloat64(8, 42, true);
  frame.set(json, 16);
  frame.set([3, 5], frame.length - 2);
  expect(decode(frame)).toEqual(new Uint8Array([3, 5]));
  expect(() => decode(frame.subarray(0, -1))).toThrow();
});
