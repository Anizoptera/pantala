import { expect, test } from "bun:test";
import { readValue } from "./calls-values";

// Use the producer format in Reply::json. Keep spare bytes after each
// frame, as a reused lane can still hold a longer, earlier answer.
function packed(value: unknown) {
  const json = new TextEncoder().encode(JSON.stringify(value));
  const lane = new Uint8Array(64 + json.length);
  const header = new DataView(lane.buffer);
  lane[0] = 2;
  header.setUint32(4, json.length, true);
  header.setFloat64(8, 41, true);
  lane.set(json, 16);
  lane.set([9, 8, 7], 16 + json.length);
  return lane.subarray(0, 19 + json.length);
}

test("a damaged packed reply never substitutes a shorter value or strands an earlier handle", () => {
  const released: number[] = [];
  const wrap = (_: string, id: number) => ({ close: () => released.push(id) });
  const valid = packed([
    [41, 0, 3],
    [41, "-123"],
    [41, "Infinity"],
  ]);
  expect(readValue(valid, wrap)).toEqual([Uint8Array.of(9, 8, 7), -123n, Infinity]);
  for (const bad of [
    [41, 0, 4],
    [41, -1, 1],
    [41, 0.5, 1],
    [41, "oops"],
    [41, "0x12"],
    [41, 0, "File"],
  ]) {
    released.length = 0;
    expect(() => readValue(packed([[41, 3, "File"], bad]), wrap)).toThrow();
    expect(released).toEqual([3]);
  }
});
