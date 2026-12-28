// What JavaScript and Rust agreed on. The other half is calls.rs.
import { CALL_BITS } from "./calls-numbers";

export * from "./calls-numbers";

export const portCall = (port: number, operation: number) =>
  ((port << CALL_BITS) | operation) >>> 0;
export const operationOf = (call: number) => call & ((1 << CALL_BITS) - 1);
/** What Deno calls the entry it may wait in. */
export const WAIT = "wait";

export type Entry = (
  call: number,
  request: Uint8Array | number,
  requestLength: number,
  reply: Uint8Array | number,
  capacity: number,
) => number;

/** The number, then whether a cancelled call reports the end of its work. */
export function encodedId(id: number, followDrop = false) {
  const bytes = new Uint8Array(5);
  new DataView(bytes.buffer).setUint32(0, id, true);
  bytes[4] = followDrop ? 1 : 0;
  return bytes;
}

export const address = (value: bigint) => new Uint8Array(new BigUint64Array([value]).buffer);
