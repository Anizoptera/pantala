import { expect, test } from "bun:test";
import { encode } from "./calls-input";
import type { CallForm } from "./binding";

// Rust gets `&[u8]`, which promises that nobody writes to it before the call ends. Another worker can
// write to shared memory at any time, so Rust must never see that memory itself.
test("Rust never reads the memory that another worker can change", () => {
  const form = { name: "checksum", takes: ["u8"] } as unknown as CallForm;
  const shared = new Uint8Array(new SharedArrayBuffer(100_000)).fill(1);
  const lane = { request: () => new Uint8Array(16_384) } as never;
  const sent = encode({} as never, form, [shared], undefined, lane).bytes!;
  shared[0] = 9;
  expect(sent[0]).toBe(1);
  // Memory of one thread still goes without a copy.
  const own = new Uint8Array(100_000);
  expect(encode({} as never, form, [own], undefined, lane).bytes!.buffer).toBe(own.buffer);
});
