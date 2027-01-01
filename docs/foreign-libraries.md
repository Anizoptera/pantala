# Call a library you did not write

## Call a C library

The [README](../README.md#call-a-c-library) shows a declaration and its calls.

The methods are typed from the declarations. **The declarations must match the library.** Nothing can check them, and a wrong one can corrupt memory. A bare name such as `libc.so.6` lets the system find the file, and so does a path below `/usr/lib` or `/System` on macOS, where no file exists. `libc.so.6` and `libutil.so.1` open on Alpine too, so a list of names to try is not needed. Name the library that has the symbol: only Node can open the running program itself. The result is an ordinary binding, so [`prefer` and the other openers](javascript.md#open-a-service) work with it. Code that cannot wait, such as a constructor, opens it with `cachedBinding(shapes)()`. So does code that calls C thousands of times a frame: the library then stays open for good, and [a call costs a few nanoseconds more than one of the host](measurements.md#which-build-to-try-first).

### Values

- **Signatures.** `cLibrary` captures the arguments, return type and callback contract at construction. Create a new binding to change them. Editing a callback later must never shorten its lifetime or change what C receives on failure.
- **Numbers.** 64-bit integers and `usize` arrive as `bigint`. A value that does not fit is refused before C runs.
- **Buffers.** `bytes+usize` and `bytes+u32` turn one `Uint8Array` into the address and the length. `bytes` passes only the address, of any array view or `ArrayBuffer`: `pipe(new Int32Array(2))`. For a wider array declare the length yourself, because some C functions count elements and others bytes. C writes straight into it.
- **Text.** `cstring` adds the closing zero byte. A returned one is copied and never freed. For wide text pass its units and a closing zero as `bytes`, and read a returned `pointer` with `copyMemory`.
- **Layout of a struct.** `struct` captures field order, types and inline array lengths once. Offsets in `read` and `write` are relative to the supplied view. The whole struct, including padding, must fit inside it. Supply every array element. A conversion error can leave earlier fields written, so discard that result.
- **Structs.** `Point.write(value)` and `Point.read(bytes)` convert, with C's padding. Pass the bytes for a pointer, or name `Point` itself as the type to pass it by value. A `cstring` field takes text and a `bytes` field takes a buffer. The written struct keeps both alive, so `struct({ argv: ["cstring", 3] })` needs no `addressOf`. Reading a `bytes` field gives its address.
- **Variables.** `{ data: type }` reads the value on every call. `{ data: "address" }` gives its place.
- **Memory.** `copyMemory` and `viewMemory` read what an address points to, `addressOf` gives the address of a buffer and `cFunctionAt` calls a function pointer. You have to know that the memory is still valid.

- **Closing.** `close()` ends this binding. A library opened on a worker, or one with `later` calls, stays in memory until the process ends, so opening its path again gives the same code and the same variables. Unloaded, it could crash the process when that thread ends. On Windows Deno needs `--allow-ffi` without a file name for this, because the system is asked through `kernel32.dll`. With a grant for the file alone it still unloads the library.

### Functions and callbacks

- **Variadic functions.** Write `"..."` where the C declaration has it, then what this call passes: `fcntl: { args: ["i32", "i32", "...", "bytes"], returns: "i32" }`. Without the marker C reads the wrong memory on Apple silicon and reports no error. After it only integers, pointers, text and buffers can follow. A float or a struct is refused, and on Windows for ARM so is a float before it.
- **Other names.** `closeFile: { symbol: "close", args: ["i32"], returns: "i32" }` calls `close` as `closeFile`. Use it for `close` and `then`, which the binding needs, and to declare one variadic function several times.
- **Error codes.** Add `errno: true` and the method gives `{ value, errno }`, where 0 means that C reported none. On Windows it is what `GetLastError` gives, for the functions of the system. Only Bun can do this, through its built-in C compiler. It needs no headers or tools on the machine. On macOS the first use of that compiler takes a process 13 to 30 ms. `openService` lets another thread wait for it, and `cachedBinding` cannot. The same holds for a struct by value. Do not read either code with a second call. The runtime can change it in between: on Bun 6 of 400,000 readings of `errno` were wrong, and of `GetLastError` 2 of 200,000.
- **Later.** Leave buffers untouched until the promise settles. These calls cannot be cancelled. Deno can overlap them. Bun and Node run them one at a time on one worker per open library. If it exits before replying, the promise rejects with `effect: "uncertain"`. Check what changed before repeating the operation. The next `later` call starts a replacement worker.
- **Callbacks.** A function works during the call, and `null` passes none, which is how C libraries take a listener away. With `keep: true` each registration stays alive until the library closes. Where possible register once and pass subscription IDs separately. Wait for C to stop using the callbacks before closing. If a callback throws, C gets `failure` and finishes. The call that invoked it throws with the first cause and `effect: "uncertain"`, even when registered earlier. A call that can be given a function first makes sure of 96 KB of stack and throws a `RangeError` otherwise, because Node ends the process where it cannot enter one. A callback that C got as a `pointer`, or kept from an earlier call, has no such check. With `anyThread: true` C may call it from its own threads. It runs later, returns nothing and reports errors outside the call.
- **One callback, several uses.** `cCallback({ callback: ["u32"], returns: "void" }, run)` gives a function one `address` until you call its `close()`. Use it to add and remove a listener by the same address, to fill a struct of functions, or to give up one callback while the library stays open. Declare the argument as `pointer`. It may close itself while it runs. Make C forget the address first.

### What each host can do

| | Bun | Node.js | Deno |
|---|---|---|---|
| Struct by value | through its built-in C compiler | refused | yes |
| `errno: true` | the same | refused | refused |
| `cFunctionAt` | yes | yes, from a version with `DynamicLibrary.toFunction` (tested on 26.15.1) | yes |
| `anyThread` | yes | refused | yes |
| Permission | none | `--allow-ffi` under the permission model | `--allow-ffi=<file>`, or `--allow-ffi` for callbacks, variables, returned text and memory |

**What a host refuses.** Floats after `...`, `errno` outside Bun, and structs by value on Node need a compiler that knows the target. Export one Rust function per C function and [call that](../README.md#call-rust-from-javascript). It works on every host, as [these three](../rust/crates/pantala/examples/service/c_tools.rs) do.

**C permissions and errors.** On Node, give worker access to a binding that declares any `later` calls. Keep direct calls in a separate binding if they must work without that grant. Dropping worker access before the first submission rejects its promise with `effect: "none"`. An existing worker can finish. A closed binding or an invalid argument can throw synchronously even for `later`. Put the call and the `await` inside the same `try`.

## Call a Blood library (experimental)

[Blood](https://github.com/anomalyco/blood) is a pre-alpha language that builds C libraries. When a Blood function crashes, it returns zero and leaves a note on its thread. Bound as an ordinary C library, that crash looks like the answer 0. `bloodLibrary` reads the note after every call and throws instead:

```ts
import { openService } from "@anizoptera/pantala/binding";
import { bloodLibrary } from "@anizoptera/pantala/blood";

// blood build crash --emit cdylib --emit-header crash.h -o libcrash.dylib
const opened = await openService(
  bloodLibrary("/abs/libcrash.dylib", {
    crash_divide: { args: ["i32", "i32"], returns: "i32" },
  }),
);
if (!opened.ok) throw opened.error;
opened.value.crash_divide(0, 3); // 0
opened.value.crash_divide(1, 0); // throws, effect: "uncertain", code: 2
```

After a crash, whatever the function already changed stays changed, and the next call works.

**Let the library write its declarations.** A wrong one can corrupt memory, and a native library cannot tell. Add the `abi` package of Blood to yours, put `@derive(abi.C)` on every `@export` function and on every `@repr(C)` struct it uses, and export their text:

```rust
// package.blood: deps: [Dep { name: "abi", source: .Blood }], then run `blood pkg lock`
@export("crash_signatures")
pub fn signatures(mut out: [u8]) -> u64 {
    let text = abi.c_header("CRASH", [abi.C.c_decl(Option<Spot>.None), C_for_divide()])
    let i: u64 = 0
    while i < text.len() && i < out.len() { out[i] = text.byte(i); i = i + 1 }
    text.len()
}
```

```ts
import { bloodTable } from "@anizoptera/pantala/blood";
await Bun.write("crashTable.ts", await bloodTable("/abs/libcrash.dylib", "crash_signatures"));
// Then: import { declarations } from "./crashTable";
```

Every opening with that table compares the text of the library with the one in the table, natively and in Wasm. A changed function or struct is refused by name before your first call. Without `crash_signatures` among the declarations nothing is compared.

- **A function you leave out of the list** is missing from the table, so nobody calls it unchecked.
- **A struct argument** takes the bytes of `Spot.write({..})`. A struct answer comes back as an object, in a native library only.
- **A slice `[u8]`** is one argument. A slice of anything wider is two: its memory and the number of its elements.
- **A callback that throws** answers 0 or `false`. Change `failure` where your library reads that as a success.
- **By hand** the declarations follow the rules of [a C library](#call-a-c-library), and nothing checks them.

- **Both builds capture the declaration when you create the binding.** Set `symbol` to call an export under a different method name. Give every alias of that export the same signature. Keep the runtime's thread, allocator and crash functions out of the declarations. Create a new binding to change a signature.
- **Wasm memory.** Overlapping byte views of the same buffer see one another's writes. Changes are copied back even after a trap. A returned `cstring` must be valid UTF-8 ending in a zero byte. Invalid text loses the answer after the call ran.
- **Wasm traps.** Open a fresh instance after a trap in the allocator, the function or cleanup. An allocation failure before function entry has `effect: "none"`. A release failure after the call has `effect: "uncertain"`. Do not repeat that call blindly.
- **Callbacks.** A `CFn` parameter takes a callback as [C does](#call-a-c-library), in a native library only. The function may call the library again. Each call reports its own crash, and if your function threw before that, the crash carries it as its `cause`. Passing `null` for a plain `CFn` is a crash.
- **Long work.** `later: true` runs a function on another thread and returns a promise, natively only. A crash rejects it with the same `code`. The calls of one opening run one after the other, on Deno too. The [rules for C](#call-a-c-library) hold otherwise. An object that such a call uses has to be shared, as below. A module runs on the thread that opened it, so open it in a `Worker`.
- **Errors, text and objects as answers.** A Blood export cannot fail in its type and cannot return a text or list it made. For an error return a status. For text take a buffer and return the size it needs, as `crash_signatures` does, and call again with a larger one. For an object return a `u64` from `std.hot.box_new_shared` and export a function that calls `std.hot.try_box_drop` on it. Using a dropped one is a crash you can catch. Streams, cancelling and promises inside Blood have no counterpart here.
- **Name the processor on x64.** Blood builds for processors with AVX2 unless told otherwise, and on an older one the process ends at the first such instruction. `BLOOD_CPU=generic` runs on all.
- **Leave out `--rt-prefix`.** It renames the functions that tell a crash from an answer, so the library does not open and the error says why. JavaScript opens each library on its own, so their names never meet.
- **Some crashes still end the process,** for example a second crash while Blood cleans up after the first.
- **Tried with one release.** [The check](compatibility.md#blood) names it. Blood changes often, so try your own version first.

The WebAssembly build uses the same declarations in browsers and Cloudflare Workers. Check pointer width, writeback and crash recovery before substituting it for native code. A trapped instance cannot serve the next call.

```ts
// blood build crash --emit cdylib --target wasm32-unknown-unknown -o crash.wasm
const binding = prefer(bloodLibrary(file, declarations), bloodModule(readModule, declarations));
```

- **A crash ends that module.** The error carries the same `code`, and later calls throw with `effect: "none"` until you open it again.
- **A wrong declaration does not open** when you pass the bytes, also without `bloodTable`.
- **Bytes are copied in and back,** also after a crash, so the caller sees what the function changed. `usize` and `pointer` have 32 bits there.
- **It uses SIMD.** Bun cannot compile that on an x64 processor without AVX, so the module does not open there.

## Bind a Wasm module

Use `wasmBinding` from the same entry point for a trusted module, passed as bytes or as a `WebAssembly.Module`. Declare only required exports and the imports the module may use.

```ts
const scalar = { parameters: ["i32"], result: "i32" } as const;
const binding = wasmBinding(bytes, { read: scalar }, {
  app: { answer: { ...scalar, failure: -1, call: (x: number) => x + 5 } },
});
const opened = await openService(binding);
if (!opened.ok) throw opened.error;
try {
  return opened.value.read(17);
} finally {
  opened.value.close();
}
```

The module must define what the callback's failure reply means. A throw, promise or invalid reply sends that value to Wasm and fails the enclosing JS call. Startup can [write memory before trapping](measurements.md#what-the-hosts-do). Never replay that open.

Signatures are checked before anything runs. A `WebAssembly.Module` tells only names and whether each is a function or a memory. The host checks the size and sharing of an imported memory itself, and a misfit ends the search. Blood and generated services need a memory exported as `memory`.

Use signed i32 numbers, signed i64 bigints, f32 or f64 numbers and single or void results. Imported memory is caller-owned. Refresh views after growth. Compilation can be shared across fresh instances. Startup and calls run synchronously, so isolate unbounded work on a worker.

For offsets or handles, pass a fourth argument to `wasmBinding`, a projection from checked exports to domain methods. Create the handle table **inside** that projection, once per instance. Give the caller opaque objects and resolve them only through that table. Retire a handle before release. A new view after growth cannot prove that the allocation is still live. Startup has already run, so projection failure stops selection.

A method you supply can run several exports. If one refuses its arguments after another ran, the method throws with `effect: "uncertain"`. The refusal stays in `cause` and applies only to that export.
