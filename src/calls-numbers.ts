// Written by `cargo test` from calls/wire.rs. Change the numbers there.

/**
 * Raise this when the meaning of the bytes or of a generated table changes. Fingerprints alone
 * cannot protect a caller here: Rust writes both the library and the table, so they agree even
 * beside an older npm package or jar. The library therefore says its number when it is opened,
 * and the runtime expects its own.
 */
export const PROTOCOL = 12;
/**
 * The low bits of the first argument name a function or one of the requests below. The rest name
 * the port, or zero for a call that needs none.
 */
export const CALL_BITS = 12;
/** Request: the reply that did not fit. */
export const COLLECT = 0xfff;
/**
 * Request: room in a WebAssembly module's own memory. The request length names the size and the
 * capacity picks the buffer.
 */
export const RESERVE = 0xffe;
/** Request: a port for objects, later answers and questions. */
export const OPEN_PORT = 0xffd;
/** Request: drop everything the port keeps. */
export const CLOSE_PORT = 0xffc;
/** Request: the next event. A first byte of one waits until there is one and leaves it in the queue. */
export const NEXT_EVENT = 0xffb;
/** Request: stop a later answer. Replies with whether its function had started. */
export const CANCEL = 0xffa;
/** Request: drop one object. */
export const RELEASE_OBJECT = 0xff9;
/**
 * Request: what a function of the caller answered. The question's number or zero for the
 * innermost direct call, one byte of status, then JSON or the message it threw.
 */
export const ANSWER = 0xff8;
/**
 * Request: take the address that runs a function of the caller on this thread. Sent before the
 * first direct call can happen, because a host can demand more permission for creating it.
 */
export const CONNECT = 0xff7;
/**
 * Request: which types this library was compiled with, plus the protocol it speaks. Returns the
 * number itself, not a reply. Every number from here up is a request.
 */
export const TYPES = 0xff6;
/**
 * Outcome, in the two low bits of the returned number: the `Err` the function returned. Zero is
 * its value.
 */
export const ERROR = 1;
/** Outcome: a message, and nothing ran. Above it, the answer was lost after the function ran. */
export const REFUSED = 2;
/** First byte of an event: a later answer. */
export const DONE = 1;
/** First byte of an event: a question to a function of the caller. */
export const ASKED = 2;
/** First byte of an event: cancelled work has ended. */
export const STOPPED = 3;
/** First byte of an event: Rust dropped an object of the caller. Names its first function. */
export const FORGOTTEN = 4;
/** First byte of an event: nobody waits for the answer to a question any more. */
export const WITHDRAWN = 5;
/** Status of an answer: the function returned. Without it, it threw. */
export const ANSWERED = 1;
/** Beside the status of an answer: reply with the next event, and wait a moment for it. */
export const STAY = 2;
/** Beside the status of an answer: how many objects it names and their numbers follow. */
export const NAMES = 4;
/** First byte of columns. No JSON starts with it. */
export const COLUMNS = 1;
/** First byte of JSON with objects and bytes beside it. No JSON and no columns start with it. */
export const BESIDE = 2;
/** Kind of a column: no row has a value. */
export const NOTHING = 0;
/** Kind of a column. */
export const NUMBERS = 1;
/** Kind of a column. */
export const TRUTHS = 2;
/** Kind of a column. */
export const TEXTS = 3;
/** Kind of a column. */
export const RECORDS = 4;
/** Kind of a column. */
export const LISTS = 5;
/** Why a row has no value. */
export const NULL = 1;
/** Why a row has no value: `skip_serializing_if` left the field out. */
export const ABSENT = 2;
