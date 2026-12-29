import { library } from "./native";

// macOS examines a library when anybody first maps it for execution, and the mapping thread waits:
// 30 to 190 ms, against 5 ms or less ever after. Mapping runs no code of the library, so another
// thread can wait. Its initializers still run once, on the thread that opens it.

type Libc = {
  open(path: Uint8Array, flags: number): number;
  mmap(...args: (number | bigint)[]): Promise<bigint>;
  close(file: number): number;
};

const LIBC = "/usr/lib/libSystem.B.dylib";
const MMAP = ["u64", "u64", "i32", "i32", "i32", "i64"];
// Any address, one page, readable and executable, private to this process. The kernel can refuse
// the page for its missing signature, but only after the examination.
const PAGE = [0n, 16384n, 5, 2] as const;

const waiter = `
const { parentPort, workerData } = process.getBuiltinModule("node:worker_threads");
const { path, LIBC, MMAP, PAGE } = workerData;
let libc;
if (typeof Bun !== "undefined")
  libc = require("bun:ffi").dlopen(LIBC, {
    open: { args: ["ptr", "i32"], returns: "i32" },
    mmap: { args: MMAP, returns: "i64" },
  }).symbols;
else {
  // Node would announce that FFI is experimental, even to a caller who chose an addon.
  process.emitWarning = () => {};
  libc = process.getBuiltinModule("node:ffi").dlopen(LIBC, {
    open: { arguments: ["buffer", "i32"], return: "i32" },
    mmap: { arguments: MMAP, return: "i64" },
  }).functions;
}
libc.mmap(...PAGE, libc.open(path, 0), 0n);
parentPort.postMessage(0);`;

function waitInWorker(path: Uint8Array) {
  const { Worker } = process.getBuiltinModule("node:worker_threads");
  return new Promise<void>((resolve, reject) => {
    const worker = new Worker(waiter, { eval: true, workerData: { path, LIBC, MMAP, PAGE } });
    worker.once("message", () => resolve());
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error("The waiting thread ended.")));
  });
}

async function waitInDeno(path: Uint8Array) {
  const nonblocking = { parameters: MMAP, result: "i64", nonblocking: true };
  const system = library(
    LIBC,
    {
      open: { parameters: ["buffer", "i32"], result: "i32" },
      mmap: nonblocking,
      close: { parameters: ["i32"], result: "i32" },
    },
    true,
  );
  // Without this grant Deno would stop and ask the user.
  if (!system.authorize?.()) return;
  const { exports, release } = system.acquire();
  const libc = exports as Libc;
  const file = libc.open(path, 0);
  try {
    await libc.mmap(...PAGE, file, 0n);
  } finally {
    libc.close(file);
    release();
  }
}

type Times = { atime: Date | null; ctime: Date | null };

// Loading a file reads it, so a file not read since it was placed is certainly new. What signs or
// verifies it reads it at once too, and Deno rounds the change down to a second. A read in the
// first minute therefore proves no earlier load, and a wrong guess only delays that one opening.
const SETTLED = 60_000;

/** Wait elsewhere until the system has examined a library that nobody seems to have loaded yet. */
export async function firstUse(file: string, times: Times) {
  // Making a date from its number costs a cold process half a millisecond, so ask for none in vain.
  if (process.platform !== "darwin") return;
  const { atime, ctime } = times;
  if (!atime || !ctime || +atime - +ctime > SETTLED) return;
  const path = new TextEncoder().encode(file + "\0");
  try {
    await ("Deno" in globalThis ? waitInDeno(path) : waitInWorker(path));
  } catch {
    // Nothing of the library ran. Opening it waits on the caller's thread instead.
  }
}
