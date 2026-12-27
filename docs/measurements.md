# Figures and host facts behind the design

Only what a decision still rests on. Everything was measured on macOS arm64 with Bun 1.5.0, Node 26.15.1 and Deno 2.9.9 unless a line says otherwise. Measure again before you use a figure for another version, platform or input.

The studies behind older decisions, their programs and their raw tables are in the history up to `95b1ff4`.

## Which build to try first

Use the [documented order](../README.md#call-rust-from-javascript) for the callback contract. [compare-routes.mts](../scripts/compare-routes.mts) reports µs per call below, the fastest of 1,495 short samples on a busy machine. A minimum says little about typical latency or total cost through shutdown. Recheck conversion costs on the candidate because JSON arguments now require an owned snapshot.

| Call | Bun: FFI, addon, Wasm | Node: FFI, addon, Wasm | Deno: FFI, Wasm |
|---|---|---|---|
| a number | 0.38, 0.63, 0.67 | 1.17, 0.83, 0.96 | 1.46, 0.83 |
| 10 characters, both ways | 0.21, 0.40, 0.26 | 0.58, 0.47, 0.32 | 1.42, 0.79 |
| 100,000 characters, both ways | 113, 114, 170 | 87, 89, 106 | 88, 151 |
| 100 bytes in | 0.23, 0.40, 0.30 | 0.58, 0.48, 0.35 | 0.95, 0.37 |
| 10,000 bytes, both ways | 1.3, 1.6, 3.8 | 1.8, 1.6, 3.7 | 2.2, 4.6 |
| 1,000,000 bytes in | 14, 14, 165 | 14, 14, 297 | 15, 309 |
| 1,000 records out | 238, 240, 261 | 276, 275, 327 | 278, 351 |

**Never choose a route by input size alone.** WebAssembly won only up to about 1,000 bytes and by at most 0.9 µs, while the same work ran up to 21 times slower there. A small input can start long work.

## How answers cross

**Records as columns.** One call that returns `Vec<Record>`, from Rust rows to finished objects. Medians in µs, JSON → columns.

| Rows | 3 numbers, Bun | 3 numbers, Node | 6 mixed fields, Bun | 6 mixed fields, Node | nested orders, Bun | nested orders, Node |
|---|---|---|---|---|---|---|
| 16 | 3.2 → 1.7 | 5.0 → 1.8 | 6.1 → 4.3 | 8.2 → 4.6 | 20 → 8.8 | 29 → 8.5 |
| 100 | 18 → 4.1 | 28 → 4.2 | 41 → 21 | 50 → 14 | 130 → 33 | 187 → 33 |
| 1,000 | 207 → 25 | 280 → 27 | 792 → 110 | 489 → 122 | 1,930 → 302 | 2,092 → 298 |
| 10,000 | 2,442 → 299 | 3,169 → 251 | 8,987 → 1,354 | 5,643 → 1,187 | 34,783 → 7,700 | 27,206 → 6,019 |

If only the last row has no column, the list is written twice. The function then stays with JSON for its next 64 large answers.

**Records as arguments stay JSON.** Columns took 0.6 to 1.9 times the speed of JSON on Node and 0.6 to 2.4 on Bun, because writing them cost as much as the engine's own `JSON.stringify`. Try again only with a faster way to read objects than property access.

**Lists of numbers cross as memory.** On Bun 100 `f64` there and back took 4.8 to 6.3 µs as JSON, 0.6 to 0.7 from a plain list and 0.4 to 0.5 from a typed array. 10,000 took 413 to 584, 13 to 33 and 8 to 12.

**Fractions need `float_roundtrip`.** With the default parser of serde_json 1.0.157, 10,491 of 100,000 random fractions below 1 reached Rust with another last digit. None of 100,000 amounts with two decimals did, so chosen samples showed nothing. An unoptimized build took 3.83 ms instead of 3.46 ms for 10,000 random fractions there and back.

## Turns of about 2 ms

2,000 answers of 200 rows blocked one turn of the host for 61 ms on Bun, 120 ms on Node and 99 ms on Deno before delivery had a budget. With it, 10,000 one-row answers blocked for 2.6, 8.5 and 5.7 ms instead of 12, 38 and 26. The price is total time: the best runs of the larger burst took 149 instead of 105 ms on Bun and 200 instead of 178 on Node.

Budget the whole turn, never one step. A function that asked JavaScript 20,000 questions in a loop gave a 1 ms timer no turn on any host.

## What the hosts do

**Loading**

- A failed open can have run code. A library without a requested symbol ran its initializer on all three hosts before the error. This is why a build that was entered ends the search.
- Deno's permission can be revoked while an opened function still works, and a second Node-API open succeeds even then. The grant is therefore asked on every use.
- Node permits native loading without permission to read the file, so a missing file cannot always be found first.
- `process.getBuiltinModule("node:ffi")` returns an object even when FFI is denied. The first operation fails, not the lookup.

**Callbacks**

- A callback on Bun with `threadsafe: true` returns to C before JavaScript ran, so C never gets its answer. A function that must answer at once stays on the calling thread.
- Deno's `threadSafe` callback returns the answer, but a native thread waiting for it while JavaScript joins that thread is a deadlock.
- Node allows callbacks only on the thread that registered them.
- A synchronous WebAssembly import that returns a promise hands the module a number without an error. The library refuses the promise.

**Memory**

- `Worker.terminate()` during a flood of thread-safe callbacks ended the process with SIGSEGV on Bun 1.4.5. The port stops its native threads from calling before it lets go.
- Growing unshared WebAssembly memory empties every existing view, `grow(0)` included. Growing shared memory leaves the old view at its old length.
- Two WebAssembly instances can share memory and still give out the same handles. An object therefore belongs to its instance, never to a number.
- A trap during startup can follow a write to imported memory or a call to JavaScript.
- Text cut from a longer text kept the longer one in memory on Bun 1.4.5.

**C**

- A second call read a wrong `errno` 6 times in 400,000 on Bun and never on Node or Deno. Only a function that calls and reads on one thread is safe.

**Process end**

- `process.exit()` and an uncaught error skip Node-API cleanup hooks. Signals skip everything (Bun 1.4.5, Node 26).
- An unreferenced pending answer does not keep a process alive, so a pending promise has to.

## Against the originals

Treat these as historical comparisons. They identify neither the candidate archive nor each consumer revision. The installed check runs package clients. Run the [consumer comparison](compatibility.md#before-you-call-something-covered) before using these rows to judge a release.

- **ts-rs.** Compare [the integration suite at `f4b8636`](https://github.com/Aleph-Alpha/ts-rs/tree/f4b8636/ts-rs/tests/integration) with `bccee9b` using all features and fresh output directories. Re-export `native_boundary::types` as `ts_rs` and alias the derive crate as `ts_rs_macros` in the test harness. With the candidate's dependencies, the unused Jiff import requires `ZonedDateTime` in place of `Zoned`. With that change alone, 523 tests passed and 16 rejected the generated banner. With the expected banner updated, all 539 passed. All 381 relative paths matched and only the first line differed in each file. Keep the upstream test target name and export paths identical because the fixtures print both.
- **Consumers.** The following comparisons used the caller's own binding as the control.

| Caller | What ran | Result |
|---|---|---|
| Recovering parser | 48,376 answers, 6,910 of them again in the background, and 51,346 streams | Identical bytes on Bun and Node, through FFI and Wasm. Cancelled work stops at the same points |
| System calls | 33 functions, with callbacks from system threads | All on Bun. Node refuses callbacks from another thread |
| Inspector | Start, stop and read of text the caller frees | Same text |
| Number codec | 2,999 rows each way | Same text |
| Three TypeScript contracts | The project's own tests with this generator | Pass without a changed character |
