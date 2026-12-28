// What JavaScript and Rust agreed on. The other half is calls.rs.

/** Raise this with the number in `native-boundary-derive/src/export.rs`, which says when and why. */
export const PROTOCOL = 11;

// The low bits of the first argument name a function or one of these requests. The rest name the
// port. See calls.rs.
const CALL_BITS = 12;
export const portCall = (port: number, operation: number) =>
  ((port << CALL_BITS) | operation) >>> 0;
export const operationOf = (call: number) => call & ((1 << CALL_BITS) - 1);
export const COLLECT = 0xfff;
export const RESERVE = 0xffe;
export const OPEN_PORT = 0xffd;
export const CLOSE_PORT = 0xffc;
export const NEXT_EVENT = 0xffb;
export const CANCEL = 0xffa;
export const RELEASE_OBJECT = 0xff9;
export const ANSWER = 0xff8;
export const CONNECT = 0xff7;
export const TYPES = 0xff6;
// What the reply bytes are, in the two low bits of the returned number.
export const ERROR = 1;
/** Nothing ran. Above it, the answer was lost after the function ran. */
export const REFUSED = 2;
// The first byte of an event. One is an ordinary answer.
export const ASKED = 2;
export const STOPPED = 3;
/** Beside the status of an answer: reply with the next event, and wait a moment for it. */
export const STAY = 2;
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
