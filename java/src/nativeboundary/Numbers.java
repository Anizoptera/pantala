// Written by `cargo test` from calls/wire.rs. Change the numbers there.
package nativeboundary;

final class Numbers {
  /**
   * Raise this when the meaning of the bytes or of a generated table changes. Fingerprints alone
   * cannot protect a caller here: Rust writes both the library and the table, so they agree even
   * beside an older npm package or jar. The library therefore says its number when it is opened,
   * and the runtime expects its own.
   */
  static final int PROTOCOL = 19;
  /**
   * The low bits of the first argument name a function or one of the requests below. The rest name
   * the port, or zero for a call that needs none.
   */
  static final int CALL_BITS = 12;
  /** Request: the reply that did not fit. */
  static final int COLLECT = 0xfff;
  /**
   * Request: room in a WebAssembly module's own memory. The request length names the size and the
   * capacity picks the buffer.
   */
  static final int RESERVE = 0xffe;
  /** Request: a port for objects, later answers and questions. */
  static final int OPEN_PORT = 0xffd;
  /** Request: drop everything the port keeps. */
  static final int CLOSE_PORT = 0xffc;
  /**
   * Request: the next event. A first byte of one waits until there is one and leaves it in the queue.
   * A byte of one behind it looks up after a moment, and a two after as many milliseconds as the next
   * four bytes say. Then the reply is one byte.
   */
  static final int NEXT_EVENT = 0xffb;
  /** Request: stop a later answer. Replies with whether its function had started. */
  static final int CANCEL = 0xffa;
  /** Request: drop one object. */
  static final int RELEASE_OBJECT = 0xff9;
  /**
   * Request: what a function of the caller answered. The question's number or zero for the
   * innermost direct call, one byte of status, then JSON or the message it threw.
   */
  static final int ANSWER = 0xff8;
  /**
   * Request: take the address that runs a function of the caller on this thread. Sent before the
   * first direct call can happen, because a host can demand more permission for creating it.
   */
  static final int CONNECT = 0xff7;
  /**
   * Request: which types this library was compiled with, plus the protocol it speaks. Returns the
   * number itself, not a reply.
   */
  static final int TYPES = 0xff6;
  /**
   * Request: why a call whose arguments came in registers returned `NaN`. An empty value means that
   * `NaN` was its answer.
   */
  static final int WHY_NAN = 0xff5;
  /**
   * Request: how many bytes of the stack of this thread are left. Returns the number itself, or
   * `NaN` where the system does not say.
   */
  static final int STACK = 0xff4;
  /**
   * Request: run a function that is not `async` on a thread of its own, for a caller that no
   * function pointer can reach. Its number in four bytes and then its request. The answer and every
   * question it asks meanwhile come as events.
   */
  static final int ASIDE = 0xff3;
  /**
   * Request to a library that is its own Node-API addon: run the function that came with it, on this
   * thread, whenever events wait. Asked again without one, a length of one keeps the program alive
   * for that and zero no longer does. Every number from here up is a request.
   */
  static final int LISTEN = 0xff2;
  /**
   * Outcome, in the two low bits of the returned number: the `Err` the function returned. Zero is
   * its value.
   */
  static final int ERROR = 1;
  /** Outcome: a message, and nothing ran. Above it, the answer was lost after the function ran. */
  static final int REFUSED = 2;
  /** First byte of an event: a later answer. */
  static final int DONE = 1;
  /** First byte of an event: a question to a function of the caller. */
  static final int ASKED = 2;
  /** First byte of an event: cancelled work has ended. */
  static final int STOPPED = 3;
  /** First byte of an event: Rust dropped an object of the caller. Names its first function. */
  static final int FORGOTTEN = 4;
  /** First byte of an event: nobody waits for the answer to a question any more. */
  static final int WITHDRAWN = 5;
  /** Status of an answer: the function returned. Without it, it threw. */
  static final int ANSWERED = 1;
  /** Beside the status of an answer: reply with the next event, and wait a moment for it. */
  static final int STAY = 2;
  /** Beside the status of an answer: how many objects it names and their numbers follow. */
  static final int NAMES = 4;
  /** First byte of columns. No JSON starts with it. */
  static final int COLUMNS = 1;
  /** First byte of JSON with objects and bytes beside it. No JSON and no columns start with it. */
  static final int BESIDE = 2;
  /** First byte of a value in bytes. No JSON starts with it. */
  static final int PACKED = 3;
  /** Kind of a packed value: null. */
  static final int PACKED_NONE = 1;
  /** Kind of a packed value. */
  static final int PACKED_FALSE = 2;
  /** Kind of a packed value. */
  static final int PACKED_TRUE = 3;
  /** Kind of a packed value: a whole number in four bytes. */
  static final int PACKED_INT = 4;
  /** Kind of a packed value: a whole number in eight bytes. */
  static final int PACKED_WHOLE = 5;
  /** Kind of a packed value: a fraction in eight bytes. */
  static final int PACKED_REAL = 6;
  /** Kind of a packed value: a fraction in four bytes. */
  static final int PACKED_SHORT = 7;
  /** Kind of a packed value: a length in four bytes and as much UTF-8. */
  static final int PACKED_TEXT = 8;
  /** Kind of a packed value: the digits of a whole number above 2^63, written like a text. */
  static final int PACKED_DIGITS = 9;
  /** Kind of a packed value: a `calls::BigInt`, written like a text. */
  static final int PACKED_BIG = 10;
  /** Kind of a packed value: a length in four bytes and as many bytes. */
  static final int PACKED_BYTES = 11;
  /** Kind of a packed value: the number of an object and its class, written like a text. */
  static final int PACKED_OBJECT = 12;
  /** Kind of a packed value: the values up to `PACKED_END`. */
  static final int PACKED_LIST = 13;
  /** Kind of a packed value: keys of two bytes, each before its value, up to `KEY_END`. */
  static final int PACKED_RECORD = 14;
  /** Ends a packed list. */
  static final int PACKED_END = 15;
  /**
   * Inside a packed list: several records of numbers and truths. A key and a kind for each field up
   * to `KEY_END`, their count in four bytes, and then every record as nothing but its values. A
   * truth is the byte of its kind.
   */
  static final int PACKED_ROWS = 16;
  /** Ends a packed record. A smaller key is the number of a name. */
  static final int KEY_END = 0xffff;
  /** Before a key: a count in two bytes and as many names, which get the next numbers. */
  static final int KEY_NAMES = 0xfffe;
  /** A key that follows like a text. */
  static final int KEY_TEXT = 0xfffd;
  /** Kind of a column: no row has a value. */
  static final int NOTHING = 0;
  /** Kind of a column. */
  static final int NUMBERS = 1;
  /** Kind of a column. */
  static final int TRUTHS = 2;
  /** Kind of a column. */
  static final int TEXTS = 3;
  /** Kind of a column. */
  static final int RECORDS = 4;
  /** Kind of a column. */
  static final int LISTS = 5;
  /** Why a row has no value. */
  static final int NULL = 1;
  /** Why a row has no value: `skip_serializing_if` left the field out. */
  static final int ABSENT = 2;

  private Numbers() {}
}
