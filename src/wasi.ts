import type { WasmImports } from "./binding";

type Memory = { readonly buffer: ArrayBuffer };
type Answer = (this: void, ...args: never[]) => number;

// What `wasi_snapshot_preview1` declares: i is i32, I is i64. Every call answers with an error number.
const declared = {
  "": "sched_yield",
  i: "fd_close fd_datasync fd_sync proc_raise",
  ii:
    "args_get args_sizes_get clock_res_get environ_get environ_sizes_get fd_fdstat_get " +
    "fd_fdstat_set_flags fd_filestat_get fd_prestat_get fd_renumber fd_tell random_get sock_shutdown",
  iI: "fd_filestat_set_size",
  iii: "fd_prestat_dir_name path_create_directory path_remove_directory path_unlink_file sock_accept",
  iIi: "clock_time_get",
  iII: "fd_allocate fd_fdstat_set_rights",
  iiii: "fd_read fd_write poll_oneoff",
  iIii: "fd_seek",
  iIIi: "fd_advise fd_filestat_set_times",
  iiiii: "path_filestat_get path_symlink sock_send",
  iiiIi: "fd_pread fd_pwrite fd_readdir",
  iiiiii: "path_readlink path_rename sock_recv",
  iiiiiii: "path_link",
  iiiiIIi: "path_filestat_set_times",
  iiiiiIIii: "path_open",
};

const badDescriptor = 8;
const invalid = 28;
const unsupported = 52;

/**
 * What the standard library of Rust asks of `wasm32-wasip1`: the time, random bytes and a place to
 * print. Anything else is answered as unsupported, which Rust returns as an ordinary error where it
 * is used, so a library that could also open a file still runs.
 */
export function systemCalls(memory: () => Memory): WasmImports[string] {
  const view = () => new DataView(memory().buffer);
  const write = (at: number, value: bigint) => {
    view().setBigUint64(at >>> 0, value, true);
    return 0;
  };
  // Nothing to list, and no bytes for it.
  const none = (count: number, size: number) => {
    view().setUint32(count >>> 0, 0, true);
    view().setUint32(size >>> 0, 0, true);
    return 0;
  };
  const clocks = [() => BigInt(Date.now()) * 1_000_000n, monotonic];
  const printed = [
    undefined,
    lines((line) => console.log(line)),
    lines((line) => console.error(line)),
  ];
  const answers: Record<string, Answer> = {
    args_get: () => 0,
    args_sizes_get: none,
    environ_get: () => 0,
    environ_sizes_get: none,
    sched_yield: () => 0,
    // The C library stops looking for folders at the first bad one and ends the process otherwise.
    fd_prestat_get: () => badDescriptor,
    clock_res_get: (clock: number, at: number) => (clocks[clock] ? write(at, 1_000_000n) : invalid),
    clock_time_get(clock: number, _precision: bigint, at: number) {
      const read = clocks[clock];
      return read ? write(at, read()) : invalid;
    },
    random_get(at: number, length: number) {
      const bytes = new Uint8Array(memory().buffer, at >>> 0, length >>> 0);
      // A host fills no more than this at once.
      for (let from = 0; from < bytes.length; from += 65_536)
        crypto.getRandomValues(bytes.subarray(from, from + 65_536));
      return 0;
    },
    fd_write(descriptor: number, parts: number, count: number, written: number) {
      const print = printed[descriptor];
      if (!print) return badDescriptor;
      const numbers = view();
      let total = 0;
      for (let part = parts >>> 0; count-- > 0; part += 8) {
        const length = numbers.getUint32(part + 4, true);
        print(new Uint8Array(memory().buffer, numbers.getUint32(part, true), length));
        total += length;
      }
      numbers.setUint32(written >>> 0, total, true);
      return 0;
    },
  };
  const calls: Record<string, WasmImports[string][string]> = {
    proc_exit: {
      parameters: ["i32"],
      result: "void",
      failure: undefined,
      call(code: number) {
        throw new Error("Rust ended its process with code " + code + ".");
      },
    },
  };
  for (const [types, names] of Object.entries(declared))
    for (const name of names.split(" "))
      calls[name] = {
        parameters: Array.from(types, (type) => (type === "I" ? "i64" : "i32")),
        result: "i32",
        failure: unsupported,
        call: answers[name] ?? (() => unsupported),
      };
  return calls;
}

const monotonic = () => BigInt(Math.round(performance.now() * 1e6));

/** Rust prints a panic in pieces, and a console adds a line break to each. */
function lines(print: (line: string) => void) {
  const decoder = new TextDecoder();
  let begun = "";
  return (bytes: Uint8Array) => {
    const parts = (begun + decoder.decode(bytes, { stream: true })).split("\n");
    begun = parts.pop()!;
    for (const line of parts) print(line);
  };
}
