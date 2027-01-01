# Figures and host facts behind the design

Only what a decision still rests on. Everything was measured on macOS arm64 with Bun 1.5.0, Node 26.15.1 and Deno 2.9.9 unless a line says otherwise. Measure again before you use a figure for another version, platform or input.

The studies behind older decisions, their programs and their raw tables are in the history up to `95b1ff4`.

## Which build to try first

The [documented order](javascript.md#ship-several-builds) follows from what each build can do and what its host promises, never from this table. µs per call, the fastest of 60 short samples from three processes on a busy machine, read 2026-12-30, so it says nothing about typical latency. The last four rows are older and come from four processes. Small crossings on Node have become about 0.2 µs cheaper since.

| Call | Bun: FFI, addon, Wasm | Node: FFI, addon, Wasm | Deno: FFI, addon, Wasm |
|---|---|---|---|
| a number, both ways | 0.01, 0.12, 0.02 | 0.01, 0.12, 0.02 | 0.53, 0.70, 0.02 |
| a method that answers a number | 0.03, 0.13, 0.05 | 0.04, 0.13, 0.04 | 0.59, 0.71, 0.05 |
| an object, made and closed | 0.24, 0.46, 0.30 | 0.42, 0.58, 0.48 | 1.04, 1.24, 0.49 |
| one letter, both ways | 0.20, 0.30, 0.26 | 0.27, 0.36, 0.35 | 0.89, 0.99, 0.36 |
| two short texts in, one out | 0.28, 0.39, 0.33 | 0.38, 0.47, 0.43 | 1.01, 1.11, 0.48 |
| a small record as JSON, both ways | 0.73, 0.85, 0.91 | 0.98, 1.10, 1.22 | 1.66, 1.81, 1.27 |
| the same beside 100 bytes | 0.98, 1.17, 1.22 | 1.44, 1.52, 1.68 | 2.18, 2.27, 1.73 |
| two lists of 10,000 small numbers | 5.4, 5.4, 9.5 | 7.5, 6.8, 9.3 | 7.5, 7.8, 11.0 |
| 100,000 characters, both ways | 75, 75, 127 | 83, 83, 101 | 84, 83, 160 |
| 10,000 bytes, both ways | 1.0, 1.2, 3.4 | 1.6, 1.3, 3.5 | 1.9, 2.0, 4.3 |
| 1,000,000 bytes in | 13, 13, 158 | 14, 13, 296 | 14, 14, 295 |
| 1,000 records out | 248, 245, 272 | 260, 264, 321 | 259, 263, 336 |

In the older run a number took 0.04 µs on Bun when it crossed in a buffer and 0.20 as JSON. A number now needs [no buffer](boundary.md#the-parts). On Bun a single hot function takes 4 ns that way and several in turn 13. A service that can be closed takes 10. Crossing from JavaScript to Rust and back with two buffers and nothing around it takes 8, 85 and 7 ns on Bun and 250, 90 and 7 on Node, where fixed addresses instead of views bring the 250 down to 6. An addon that [forwards calls](javascript.md#ship-several-builds) always gets the two buffers, so its number stays at about 0.12. A library that registers itself passes up to four numbers in registers. Through it a number took 0.030 µs on Node, against 0.107 in the buffers, 0.121 through a forwarding function and 0.025 over FFI, and a short text 0.128, 0.160 and 0.085. Read 2026-12-31, the fastest of 25 rounds. The addon columns of the table are those of a forwarding function. About 0.55 µs of each native call on Deno is the [question for the grant](#what-the-hosts-do).

**Plain C calls.** ns per call of `cLibrary` and, in brackets, of the function the host itself gives. The rest is checking each value. Fastest of 12 rounds of 200,000 calls on a busy machine, two runs, read 2026-12-30.

| Arguments | Bun | Node | Deno |
|---|---:|---:|---:|
| none | 1 (1) | 15 (5) | 547 (2) |
| one `i32` | 2 (1) | 34 (14) | 548 (2) |
| three `f64` | 3 (1) | 18 (5) | 550 (2) |
| one `pointer`, also the answer | 21 (10) | 56 (28) | 558 (12) |
| one `bytes+usize` | 28 (3) | 132 (71) | 640 (45) |
| two `bytes` and a `usize` | 50 (3) | 173 (113) | 581 (54) |

- **These are for a library opened with `cachedBinding`.** One from `openService` can be closed, so each call first asks whether it still is open. That took about 20 ns more on Bun and 20 to 100 on Node.
- **A buffer costs most** because its kind, place and length are read past anything the caller could have put over them. A length the caller can fake lets C leave the array. Every typed array costs the same, about 22 ns for one `bytes` on Bun and 41 on Node. A `DataView` or `ArrayBuffer` first needs a view of its own.
- **On Deno the rest is the [question for the grant](#what-the-hosts-do).**
- **One function per number of arguments.** A single one for all of them took two to four times as long on Node, and layers around the call, each a few nanoseconds, took most of the time on Bun. Wrappers written as text at run time gained 1 to 3 ns more and fail wherever a program forbids that.

**Never choose a route by input size alone.** WebAssembly won only up to about 1,000 bytes and by at most 0.9 µs, while the same work ran up to 21 times slower there. A small input can start long work.

## Ways into Rust from Java

This decides the order JNI, `java.lang.foreign`, JNA, and that JNI passes addresses of native memory instead of Java arrays. ns per call with the answer checked: an addition, 100 bytes of text, a record as JSON, 64 KB, and the addition on four threads at once. The machine was busy, so read only the large differences. A program of its own measured this before the runtime existed, and no check repeats it.

| Route | Java 17 | Java 25 | Android 6 | Android 17 |
|---|---|---|---|---|
| **JNI, native memory** | 23, 43, 394, 5,655, 26 | 31, 45, 313, 5,689, 24 | 149, 160, 477, 7,214, 604 | 64, 212, 405, 16,037, 168 |
| JNI, arrays copied | 110, 129, 417, 6,036, 176 | 108, 129, 409, 5,925, 117 | 170, 194, 597, 29,385, 250 | 40, 129, 1,144, 74,189, 57 |
| JNI, arrays lent | 205, 188, 486, 3,758, 171 | 167, 204, 522, 3,676, 170 | 230, 261, 564, 5,150, 2,575 | not measured |
| `java.lang.foreign` | absent | 45, 56, 334, 3,319, 37 | absent | absent |
| JNA, direct mapping | 244, 294, 674, 7,664, 394 | 318, 374, 818, 13,092, 535 | absent | 394, 502, 946, 11,203, 316 |
| JNA, function object | 4,580, 2,447, 2,660, 10,653, 2,511 | 4,796, 5,336, 5,365, 17,809, 3,531 | 2,507, 2,145, 3,442, 11,255, 7,767 | not measured |

`@FastNative` and `@CriticalNative` gained nothing beyond the noise on Android and hold the collector up for the whole call.

## Java against BoltFFI

[BoltFFI](https://github.com/boltffi/boltffi/tree/d678cc05) gives each Rust function its own native method and copies records of plain numbers as C lays them out. Its own benchmark functions ran beside the same functions here, on Java 25 through JNI, release builds, read 2026-12-29. ns per call, the fastest of 300 samples in two processes each, taking turns on a busy machine.

| Job | BoltFFI | Here | Here with JSON, before packed values |
|---|---:|---:|---:|
| A lone `i32` there and back | 4 | 56 | 54 |
| 11 characters there and back | 279 | 74 | 89 |
| 1,000 characters there and back | 404 | 371 | 369 |
| 64 KB there and back | 7,835 | 5,589 | 5,613 |
| 10,000 `i32` there and back | 5,108 | 4,391 | 5,185 |
| 1,000 records of 6 numbers out | 5,718 | 25,000 | 102,577 |
| The same in | 4,517 | 24,000 | 368,729 |
| 100 records with text and lists out | 27,495 | 42,256 | 61,754 |
| The same in | 18,700 | 38,810 | 79,050 |
| An `async fn` that is ready at once | 284 | 6,000 | 9,858 |

- **Records of plain numbers in a list** cross as [rows](boundary.md#kotlin-and-java). Without them the two jobs took 79,115 and 62,990 ns. The figures with them are from 2026-12-30, on a like record, where the old form took 76,000 and 54,000 in turns with the new one. The rest of the distance is one look at each field on either side: Rust takes 10 ns to write a record of six and 14 to read it, all through the serde code of the type. A fixed layout skips that, and with it whatever a hand-written `Deserialize` checks. A call with a missing optional number takes 3 ns more since, because every list now asks for rows. For more speed, pass each field as a list of numbers, which crosses as memory.
- **An `async fn` starts on a thread of the pool**, which brings the answer back itself, so a caller never runs or waits for its work. The figure is two threads waking each other. With a third thread that brought the answers it was 10,368, and the new one was measured in turns with that form on 2026-12-30. BoltFFI runs the function on the thread of the caller up to its first wait, and whatever blocks there blocks the caller.
- **Reading and writing fields without an object for each number** took a quarter off records in and an eighth off records out. Code that reads each class directly would take another quarter off records out. It would need a second path for flattened and optional fields in both languages.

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

**Another JSON library pays for fractions, not for texts.** Whole calls through FFI with `serde_json` → `sonic_rs` 0.5.13, one release build, µs, best quarter of 60 rounds on a busy machine, macOS arm64, read 2026-12-30.

| There and back, unless it says otherwise | Bun | Node |
|---|---|---|
| a record of four fields | 0.81 → 0.80 | 1.30 → 1.28 |
| 1,000 such records | 523 → 486 | 656 → 615 |
| 10,000 random fractions | 464 → 340 | 575 → 468 |
| 100 texts of 1,000 letters | 48 → 67 | 71 → 93 |
| a record of about 30 different kinds of field, out only | 5.2 → 5.3 | 9.5 → 9.5 |
| the same record, in only | 14.3 → 14.3 | 15.7 → 16.1 |

Why long texts take longer there is open. It is not the list the other library fills first, because the default with such a list took as long as without. Every comma and quote is one write, so [`Reply::bytes`](../rust/crates/pantala/src/calls.rs) must stay inline: as an ordinary function it took 8.1 instead of 5.1 µs for the large record on Bun and 651 instead of 517 for the 1,000 records.

**Text crosses as UTF-8, and Rust checks it with vector instructions.** The check of the standard library took most of a call with letters outside ASCII. Whole calls with one text, median µs with that check → with [`simdutf8`](https://crates.io/crates/simdutf8), which adds 18 KB to a library of 738 KB. Read 2026-12-30.

| Text | Bun | Node | Deno |
|---|---|---|---|
| 8 letters of any script | 0.08 → 0.08 | 0.18 → 0.18 | 0.77 → 0.78 |
| 100,000 ASCII | 4.2 → 3.5 | 10.8 → 9.9 | 10.1 → 9.3 |
| 1,000 Cyrillic | 0.82 → 0.35 | 1.06 → 0.55 | 2.6 → 2.0 |
| 100,000 Cyrillic | 81 → 34 | 97 → 47 | 264 → 217 |
| 100,000 Japanese | 158 → 53 | 180 → 75 | 437 → 333 |
| 100 records, each with 340 Cyrillic letters | 52 → 35 | 79 → 61 | 147 → 131 |

- **UTF-16 pays only for long Japanese and Chinese.** A copy of the UTF-16 units with a conversion by vector instructions in Rust took 27 against 48 µs for 100,000 Japanese letters on Bun and 0.31 against 0.50 for 1,000. Cyrillic and accented Latin were level at 100,000, accented Latin lost at 1,000 with 0.30 against 0.23, and emoji lost with 63 against 58. The converter of the standard library lost everywhere. A second format for every text is not worth that one case. Try again if Rust can work on the units themselves, which takes 7 µs for 100,000.
- **Trying the shared 16 KB first does not pay.** It saves 0.1 to 0.3 µs on Bun for ASCII that fits, but costs up to 6 µs where 5,500 to 16,000 Japanese letters turn out not to.

**Lists of numbers cross as memory.** On Bun 100 `f64` there and back took 4.8 to 6.3 µs as JSON, 0.6 to 0.7 from a plain list and 0.4 to 0.5 from a typed array. 10,000 took 413 to 584, 13 to 33 and 8 to 12.

**Arguments are copied while they are checked.** Printing the caller's own object would read each getter twice and could send what nobody checked. The copy costs 0.02 to 0.06 µs per small record. Keep its objects ordinary and its lists untouched: with `Object.create(null)` and a replaced list prototype, 1,000 records took 281 µs on Bun, 406 on Node and 430 on Deno instead of 128, 176 and 164. Give a list element its index as a number, because making a text for each took a third of the time of a long list on V8.

**The bulk loop for floats stands alone.** One small list with a getter made V8 slow down every later read at the same place: a million numbers then took 6.3 to 7.2 ms of CPU on Node and Deno instead of 0.7 to 1.2.

**Fractions need `float_roundtrip`.** With the default parser of serde_json 1.0.157, 10,491 of 100,000 random fractions below 1 reached Rust with another last digit. None of 100,000 amounts with two decimals did, so chosen samples showed nothing. An unoptimized build took 3.83 ms instead of 3.46 ms for 10,000 random fractions there and back.

**Cancelling out of a long queue.** 8,192 questions created, cancelled and drained took 1.0 to 1.1 ms in any order. Searching the queue for each took 22 ms.

## Turns of about 2 ms

The goal is less than 4 ms of the caller's thread at a time. A cold process on an old Windows laptop, a large plain list and a long poll of a producer miss it, and the goal stays as it is. The maintainer did not approve changing who initializes, requiring a prestarted worker or leaving out the time spent waiting for a core, so do none of them to meet it. Run [compare-routes.mts](../scripts/compare-routes.mts) once per route, each in a fresh process, with release builds and the packed runtime. It checks every answer first. Exit 2 means right answers and a gap over 32 ms. On exit 0 read each job's `level`, which also reports gaps over 4 and 8 ms.

**Where a gap goes.** A late timer alone does not say who held the thread. `cpuAtGap` is the work of the caller's thread in the longest gap. On macOS `waitAtGap` adds the time the process was ready but got no core. It can be off by a turn and includes the library's own threads. Thirteen rounds of all twelve routes made 2,028 jobs with right answers. Five missed 4 ms:

| Job | Gap (ms) | Caller CPU | Waiting for a core |
|---|---:|---:|---:|
| Node FFI callbacks | 68.16 | 0.16 | 67.83 |
| Bun FFI callbacks | 5.78 | 0.13 | 10.37 |
| Node automatic first call | 5.17 | 0.07 | 22.91 |
| Deno FFI plain input | 4.36 | 1.96 | none |
| Node Wasm rows | 4.31 | 4.26 | 5.28 |

Without any package a 1 ms timer also came late: up to 12 ms while idle and 38 to 86 ms on a busy machine. No route or slice can prevent that.

**Opening on a busy Mac.** The first opening in a process took the caller 5 ms of CPU on Bun, 6 on Deno and 2 to 2.5 on Node, as median of nine with a load of 45 on 16 cores, read 2027-01-01. The version from before callbacks went through Node-API took the same in turns with it. So Bun and Deno miss the goal there, once per process.

**On Windows.** Ten rounds of all twelve routes on a Windows 10 laptop with an Intel processor of 2018, read 2027-01-01 at version 0.1.0, gave 1,560 right answers. No gap passed 32 ms, the longest was 17.0, and 648 passed 4 ms. Without any library the longest pause of a 1 ms timer was usually 2.1 ms on Bun and Node and 3.1 on Deno. The clock that counts a thread's CPU steps by 15.6 ms there, so these gaps cannot be split. Median longest gap in ms:

| | Bun FFI | Bun addon | Bun Wasm | Node FFI | Node addon | Node Wasm | Deno FFI | Deno addon | Deno Wasm |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Opening | 8.2 | 8.0 | 15.4 | 7.3 | 6.3 | 9.5 | 8.4 | 8.8 | 11.3 |
| First delayed call | 4.6 | 16.8 | 3.6 | 10.5 | 10.7 | 7.1 | 9.5 | 12.0 | 8.3 |
| 10,000 rows | 2.3 | 2.0 | 3.8 | 2.8 | 2.6 | 4.7 | 3.6 | 3.7 | 6.2 |
| Two such answers at once | 2.4 | 2.8 | 11.1 | 3.7 | 4.0 | 4.8 | 4.7 | 5.1 | 5.3 |
| 20,000 callbacks | 3.7 | 3.1 | 3.7 | 4.0 | 4.0 | 3.0 | 4.6 | 4.6 | 3.8 |
| A million plain numbers | 8.3 | 8.3 | 9.0 | 8.1 | 7.9 | 8.8 | 7.9 | 7.9 | 9.3 |
| The same as a typed array | 2.8 | 3.3 | 8.6 | 3.7 | 4.0 | 10.8 | 3.8 | 3.6 | 8.4 |

Opening again took 1 to 3 ms, so the rest is a cold process. On Bun loading the library takes 3 ms and binding it 5, of which no function stands out. Before other work got a turn between the file check and loading, Node took 7.4 instead of 5.6. The addon of another crate starts its reply worker on Bun at the first delayed call: 3.4 ms to load `node:worker_threads` and 7.7 for the worker itself. FFI, which Bun takes first, needs none.

**First use of a file.** macOS examines a library when anybody first maps it for execution, and the mapping thread waits: 137–152 ms for contents never seen, 27–40 ms for a new copy of seen contents, 0.1–0.4 ms ever after. Mapping one page takes over the whole wait without running the constructor. Reading the file, `dlopen_preflight` and attaching the signature do not. Longest gap on the caller in ms, three fresh processes per cell:

| Route | New contents, waiting itself | another thread waits | Used file |
|---|---:|---:|---:|
| Bun FFI | 153–170 | 5.3–10.4 | 4.2–7.2 |
| Bun addon | 163–175 | 5.6–6.4 | 4.6–4.8 |
| Node FFI | 163–167 | 3.6–6.9 | 4.1–4.7 |
| Node addon | 164–189 | 3.2–3.7 | 2.9–3.3 |
| Deno FFI | 155–176 | 5.6–7.6 | 5.7–6.7 |
| Deno addon | 167–178 | 6.2–7.4 | 6.2–6.9 |

The promise takes up to 13 ms longer. A file counts as new until it was read more than a minute after it was placed: copying, unpacking and signing leave an access time no later than that. One read later but never loaded still blocks its first caller once.

**What a used file costs.** The release example links CoreFoundation, through the `clock` feature of `chrono` that its type tests need. First synchronous open in ms, median of seven fresh processes:

| | Bun FFI | Bun addon | Node FFI | Node addon | Deno FFI | Deno addon |
|---|---:|---:|---:|---:|---:|---:|
| With CoreFoundation | 4.61 | 4.84 | 1.84 | 1.67 | 5.31 | 5.63 |
| Without | 2.17 | 2.15 | 1.81 | 1.67 | 2.51 | 2.65 |

About half of the second row is the host loading the library. Subtract the framework before you blame an open over 4 ms on this library.

**Never warm a library on a worker.** An addon with a constructor and a counter then ran its constructor there and registered twice, on every host.

**Who hears from Rust.** The library as its own addon is called by Rust. The addon of another crate and Node FFI need a reply worker, or on Deno a waiting native call. Median of nine fresh processes in turns, macOS arm64, debug build, read 2026-12-31. The CPU for 1,000 calls at once was 14 to 15 ms on every route.

| | Node, own addon | another crate | FFI | Bun, own addon | another crate | FFI | Deno, own addon | another crate | FFI |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| First delayed call, ms | 1.95 | 8.88 | 8.36 | 0.99 | 6.19 | 0.98 | 1.71 | 2.46 | 1.82 |
| One after another, µs each | 12.6 | 22.7 | 20.8 | 13.8 | 22.3 | 12.2 | 16.8 | 27.8 | 24.3 |

**Reply workers.** Starting one took 0.7 ms on Node and 1.5 on Bun, but 10–15 on Deno, whose `op_create_worker` blocks the caller until the new engine exists. No option of 2.9.9 avoids it. Deno therefore waits through a native call: the first delayed call of an addon took 1.0 ms instead of 12.5. A Web Worker took 4 ms, but Deno releases one from keeping the process alive only through an unnamed internal symbol.

**A service in a worker of your own.** The parent then paid for starting the worker, 1.4 ms on Bun, 0.7 on Node and 14 on Deno, and at most 2.6 ms per gap for each job. Messages cost it too: sending a million plain numbers took 0.8, 4.7 and 5.7 ms, receiving 10,000 full rows 2.1, 7.7 and 7.1. Transferring the buffer took 0.3.

**Large inputs.** Submitting a million plain numbers took 1 to 3 ms of caller CPU, up to 9 in single runs. The matching typed array took 0.1 to 0.5. The loop cannot yield, or the caller could change numbers nobody read yet. Splitting it into smaller functions helped Deno and slowed Bun FFI from 1.30 to 1.51 ms.

**Delivery.** Without a budget 2,000 answers of 200 rows blocked for 61 ms on Bun, 120 on Node and 99 on Deno. Now all ports of a thread share 2 ms per turn.

- Once a column reply is being decoded the turn shrinks to 0.5 ms where `setImmediate` exists. With two replies of 10,000 rows the longest gap fell from 5.1 to 2.5 ms on the Bun addon and from 4.4 to 1.7 on the Node addon. Both answers together came later on Node FFI, 16.6 instead of 10.9 ms. With timers alone each further halving multiplies the total, so pages keep 2 ms.
- A turn that began with an I/O event is followed by immediates before any timer. A budget renewed there let two turns join: 20,000 questions held the thread for up to 4.1 ms. Renewed one round later, 2.2 to 3.2 ms, with the same total.
- A sibling port must not start a poll at the old length. Sharing the shorter turn cut the most CPU in one turn on Bun Wasm from 3.81 to 2.35 ms.
- A Worker can hold its clock still until I/O. A limit of 2,048 steps per turn let a 1 ms timer run after 1,024 callbacks there. Half of it cost a quarter more time in total.

**Questions to JavaScript.** One `request` after another, 2,000 per run, µs per question from Rust to the answer of an async function and back. Medians of three processes on a machine with three times more work than cores:

| | Bun FFI | Bun addon | Node FFI | Node addon | Deno FFI | Deno addon | WebAssembly |
|---|---:|---:|---:|---:|---:|---:|---:|
| Both threads sleep in between | 19.1 | 33.3 | 65.0 | 40.0 | 51.8 | 73.0 | 1.3–1.9 |
| Each [stays for the other](boundary.md#work-that-takes-time) | 3.3 | 4.7 | 9.6 | 4.3 | 5.7 | 12.1 | same |

The caller's CPU fell from 9–21 to 2–5 µs. On a quiet machine the first row was 9–17 µs and the second 1–3. Eight such calls at once gained nothing, 8–15 µs either way.

**Rows from a stream.** 10,000 small records read with `for await`, µs of the caller's CPU per row. Medians of nine runs on the same busy machine:

| | Bun FFI | Bun addon | Bun Wasm | Node FFI | Node addon | Node Wasm | Deno FFI | Deno addon | Deno Wasm |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 64 rows a read, one on Wasm | 0.75 | 0.97 | 3.97 | 1.21 | 1.34 | 4.69 | 1.52 | 1.53 | 5.33 |
| [Growing reads](boundary.md#work-that-takes-time) | 0.31 | 0.32 | 0.67 | 0.58 | 0.51 | 0.66 | 0.53 | 0.46 | 0.58 |

Reads above 1,024 rows gained nothing more. Part of the gain is that an item which already arrived no longer runs an async function.

**On WebAssembly** a poll runs to its end on the caller's thread. Packing a large list across polls took the longest gap for two replies from 4.1 to 2.4 ms on Bun and from 5.1 to 2.5 on Node. Rows the function builds in one go stay one block of 4 to 5 ms for 10,000. Only a stream helps there.

**Many async calls at once.** A function that is ready at once, µs per call and CPU of the whole process per call. Before, every call woke a worker or started one. Now [one comes at a time](boundary.md#work-that-takes-time). Medians of three processes each, in turns on a busy machine, 2026-12-30:

| | Java 25, JNI | Bun FFI | Node FFI |
|---|---:|---:|---:|
| 8 callers, before | 9.4, CPU 80 | 5.5, CPU 18 | 5.5, CPU 18 |
| 8 callers, now | 4.3, CPU 18 | 2.4, CPU 4 | 3.1, CPU 5 |
| 1,000 at once (Java 2,000), before | 5.9, CPU 26 | 5.2, CPU 20 | 6.3, CPU 23 |
| 1,000 at once (Java 2,000), now | 1.9, CPU 9 | 2.0, CPU 6 | 1.9, CPU 5 |

One call after another costs JavaScript the same as before.

## What the hosts do

**Loading**

- A failed open can have run code. A library without a requested symbol ran its initializer on all three hosts before the error. This is why a build that was entered ends the search.
- Deno's permission can be revoked while an opened function still works, and a second Node-API open succeeds even then. The grant is therefore asked on every use, for about 0.55 µs. A status object kept from an earlier question costs less but misses `revoke({ name: "ffi" })` when the grant named a file.
- Node permits native loading without permission to read the file, so a missing file cannot always be found first.
- `process.getBuiltinModule("node:ffi")` returns an object even when FFI is denied. The first operation fails, not the lookup.

**Callbacks**

- A callback on Bun with `threadsafe: true` returns to C before JavaScript ran, so C never gets its answer. A function that must answer at once stays on the calling thread.
- Deno's `threadSafe` callback returns the answer, but a native thread waiting for it while JavaScript joins that thread is a deadlock.
- Node allows callbacks only on the thread that registered them.
- A synchronous WebAssembly import that returns a promise hands the module a number without an error. The library refuses the promise.

**Memory**

- `Worker.terminate()` while Rust calls a thread-safe callback ended the process with SIGSEGV, on Bun 1.4.5 and on 1.5.0 under Linux x64 emulation. Rust cannot take back a wake-up that the host already queued, so Bun workers get messages instead.
- A settled promise that an idle iterator kept held its last chunk in memory. In Node 26 the rejected promise of a cancelled call keeps its description alive until its stack is read.
- Growing unshared WebAssembly memory empties every existing view, `grow(0)` included. Growing shared memory leaves the old view at its old length.
- Two WebAssembly instances can share memory and still give out the same handles. An object therefore belongs to its instance, never to a number.
- A trap during startup can follow a write to imported memory or a call to JavaScript.
- Text cut from a longer text kept the longer one in memory on Bun 1.4.5.
- Bun 1.5.0 cannot load `node:events` once `Object.prototype` is frozen, and opening a service over FFI or Node-API then fails. Import that module first, then freeze.

**C**

- A function from `cc` in Bun 1.5.0 reads only the low 32 bits of an `i32` or a smaller integer. The engine may store 7 as a fraction, and C then gets 0. A `u32` of 3,000,000,000 arrived as 3,221,225,472. Functions from `dlopen` and `CFunction` convert first and are right, so compiled ones are called through `CFunction`.
- **The first compilation of a process on macOS waits for `xcrun`,** 13 to 17 ms on a quiet run and 30 on a busy one. Bun asks it for the place of the headers whatever the options say, and then remembers the answer for all threads. A thread that compiles an empty function first leaves the caller 0.5 to 0.7 ms per function. The longest gap fell to 2.2 to 3.7 ms, read 2026-12-30.
- The same compiler needs a C library and its headers unless told otherwise, and the images `oven/bun:1.5.0-slim` and `-alpine` have neither. On x64 it cuts an address written as a constant to 32 bits when it stores there.
- On Apple silicon C takes the arguments after `...` from the stack and every host passes them in registers. `ioctl` and `fcntl` declared without the marker then report success and write their answer to an unrelated address.
- Bun moves a small typed array when something first asks for its buffer. C that got the address before writes into memory nobody reads.
- A second call read a wrong `errno` 6 times in 400,000 on Bun and never on Node or Deno. Only a function that calls and reads on one thread is safe.

**Process end**

- `process.exit()` and an uncaught error skip Node-API cleanup hooks. Signals skip everything (Bun 1.4.5, Node 26).
- An unreferenced pending answer does not keep a process alive, so a pending promise has to.
