# Figures and host facts behind the design

Only what a decision still rests on. Everything was measured on macOS arm64 with Bun 1.5.0, Node 26.15.1 and Deno 2.9.9 unless a line says otherwise. Measure again before you use a figure for another version, platform or input.

The studies behind older decisions, their programs and their raw tables are in the history up to `95b1ff4`.

## Which build to try first

Use the [documented order](../README.md#call-rust-from-javascript) for the callback contract. The historical table below gives µs per call, the fastest of 1,495 short samples on a busy machine. A minimum says little about typical latency or total cost through shutdown.

Run [compare-routes.mts](../scripts/compare-routes.mts) once per route in separate processes with the same release builds and packed runtime. Check the actual route, direct answers, every row against the producer's JSON, callback count and running totals. Compare direct batch medians separately from opening, first async call, competing ports, stream progress, callback bursts and synchronous submission. The last timestamp measures the close request. Require natural process exit too.

Exit 2 means all answers matched but a timer gap exceeded 32 ms. Exit 1 means the comparison failed or ended early. Even on exit 0 inspect each job’s `level` for `over` and `warning` against the 4 ms goal. Keep elapsed time intact. Only `cpuAtGap` measures CPU during the longest gap. Compare it with `maxCpu` before attributing a late timer to work on the JS thread. Use `submitCpu` for work before the promise returns. A timer interval can include submission and delivery together.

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

**Nested lists.** Compare the bundled column readers at `8da53b9` and `64fcf62` on lists of one and one million numbers in a single reply. Alternate order for seven pairs, checking every element including negative zero. Median of each run's longest decoder step in ms fell from 3.75 to 0.40 on Bun, 0.65 to 0.42 on Node and 0.67 to 0.43 on Deno. Allocating one list remains synchronous.

Check the whole call separately with packed FFI clients in fresh processes, old / new / new / old. Compare 3,000 groups per call with producer JSON. Both new medians of eleven calls were lower than both old medians on each host. Tiny lists did not consistently improve.

**Records as arguments stay JSON.** Columns took 0.6 to 1.9 times the speed of JSON on Node and 0.6 to 2.4 on Bun, because writing them cost as much as the engine's own `JSON.stringify`. Try again only with a faster way to read objects than property access.

**Lists of numbers cross as memory.** On Bun 100 `f64` there and back took 4.8 to 6.3 µs as JSON, 0.6 to 0.7 from a plain list and 0.4 to 0.5 from a typed array. 10,000 took 413 to 584, 13 to 33 and 8 to 12.

For `runningTotal` on release FFI, compare a million ones before and after moving width selection out of the element loop and converting numeric views to floats in bulk. Synchronous submission in ms, sixth of ten sorted observations after two warmups, alternating order in one process. Plain array on Bun 1.63 → 1.37, Node 4.76 → 2.33, Deno 1.48 → 0.87. Float64Array to f32 on Bun 2.08 → 0.64, Node 4.28 → 1.08, Deno 2.23 → 0.56. Total time also fell in those six cases. Matching Float32Array bypasses conversion and moved both ways. These samples include allocation and JIT effects and give no tail guarantee.

**Keep small getter reads out of the bulk float loop.** Alternate the packed runtime at `3eee9bf` and the split loop in fresh processes per host and route. Submit a million ones six times, pass a two-element list with a getter, then submit five more times. Mutate immediately and check every prefix. On Node and Deno the median submission CPU after the getter fell from 6.33–7.16 ms to 0.73–1.16 ms across FFI, Wasm and the Node addon. On Bun FFI it went from 0.81 to 0.83 ms and median total time from 2.64 to 3.18 ms. First submission CPU fell on all eight routes. The split uses the existing inline buffer size. A getter on a large list still shares the bulk loop.

**Fractions need `float_roundtrip`.** With the default parser of serde_json 1.0.157, 10,491 of 100,000 random fractions below 1 reached Rust with another last digit. None of 100,000 amounts with two decimals did, so chosen samples showed nothing. An unoptimized build took 3.83 ms instead of 3.46 ms for 10,000 random fractions there and back.

### Cancellation under load

On macOS, compare the queue at `6983a0a` with indexed withdrawal. Use the Rust test profile at optimization level 2, feature `calls`. Time creation of 8,192 empty callback questions through draining the port and dropping all futures. For cancellation, drop slot `i × stride mod 8192` for i from 1 through 8,192. Medians of seven batches in ms, without JS or competing threads.

| Batch | Linear scan | Indexed on demand |
|---|---:|---:|
| Deliver all in order | 0.977 | 0.909 |
| Cancel from slot 1, stride 1 | 0.594 | 0.569 |
| Cancel in reverse | 21.968 | 0.554 |
| Cancel scattered, stride 773 | 21.138 | 1.198 |

Indexing the first interior removal cost 1.123 ms for stride 1. Searching up to eight slots at each end keeps that case and queues of 16 or fewer off the index. A deep removal pays for a temporary position per live event and occasional compaction. These batch times do not bound a single lock hold or a JS frame.

## Turns of about 2 ms

**Where a gap goes.** `waitAtGap` in the [comparison](../scripts/compare-routes.mts) reads the time macOS counts a process as ready but without a core. Spinning for 300 ms beside three spinning processes per core gave 122 ms of CPU and 182 ms of waiting, and sleeping gave 0. The kernel updates it when a thread leaves its core, so it can miss or exceed the gap by a turn, and it includes the threads of the library.

Run the package after `84b0079` for 13 rounds of all twelve routes in fresh processes, with the release example built without CoreFoundation. All 2,028 jobs answered correctly, and five missed 4 ms:

| Job | Gap (ms) | Caller CPU | Waiting for a core |
|---|---:|---:|---:|
| Node FFI callbacks | 68.16 | 0.16 | 67.83 |
| Bun FFI callbacks | 5.78 | 0.13 | 10.37 |
| Node automatic first call | 5.17 | 0.07 | 22.91 |
| Deno FFI plain input | 4.36 | 1.96 | none |
| Node Wasm rows | 4.31 | 4.26 | 5.28 |

The median of the most CPU in one turn stayed at or below 3.03 ms on every route and job. The large stalls recorded below had the same shape, little caller CPU in a long gap. This run explains its own, not theirs. The remaining 2.9 ms of the Deno input job did not recur in 120 more runs of that route.

The input job there held the caller for 4.14 ms of CPU once in those 120 runs, 3.19 of them copying the million plain numbers. That work grows with the list, so no version of the loop keeps every length inside a frame.

With the packed JS from `33720b8` on macOS, run the route comparison once per fresh process on Bun, Node (512 MB old space) and Deno with warm files. Automatic, FFI, addon and Wasm returned the expected answers. Only opens missed 4 ms in this pass (Bun automatic 11.70 ms and addon 8.82 ms, Deno automatic 5.28 ms and addon 4.13 ms). Submitting a million plain numbers took 1.22–1.55 ms of caller CPU versus 0.08–0.16 ms typed. These ranges do not bound slow getters or scheduling.

With two Bun Wasm comparisons overlapping Deno addon delivery under System Trace, the two-port gap was 2.01 ms. Single-port rows missed at 4.17 ms with 0.30 ms caller CPU. During a 3.84 ms `kevent` call the main thread spent 2.50 ms blocked and 1.33 ms runnable. This identifies the wait but cannot say when Rust had a reply ready. Open and first call gaps reached 15.75 and 7.64 ms.

**Wrapped addons on Deno.** Wrap the exports of a loaded addon in another object and time the first delayed submission, three alternating pairs of fresh processes on macOS. Asking the system loader whether the file is loaded lets Deno wait without a worker: 31.80–33.14 ms before, 3.00–5.74 after. With a grant for the addon alone the worker remains. Six runs of the comparison there took 12 ms for each worker and at most 2.6 ms for every other job. An empty `node:worker_threads` worker took Deno 13.70–15.11 ms to construct and a second one 9.97–11.15, against 0.67 on Node and 1.51 on Bun. Sharing or emptying the environment and redirecting the streams left 10.52–11.60. In Deno 2.9.9 `op_create_worker` starts a thread and then blocks the caller in `handle_receiver.recv()` until the new engine exists, so no option avoids it. A Web Worker took 3.97–4.00 and 3.09–3.34, but Deno releases one from keeping the process alive only through an unnamed internal symbol. Exports of a file that is not loaded still take the worker, which refuses them.

**Already loaded addons.** With the exact exports from `createRequire(file)(file)`, compare `1628495` and `33720b8` in three alternating pairs of fresh Deno processes on macOS. Use the same warm file and [route comparison](../scripts/compare-routes.mts). The latter archive is SHA-256 `a2302e367c54fe31e9ffd61fc6ba2dd55c35e77f22885efff5e1c4555850e614`. Median first submission fell from 12.47 to 1.00 ms and submission including a sibling from 11.76 to 0.59 ms. All ordered answers, cancellation and natural exits matched. The median peak callback gap rose from 1.12 to 1.30 ms. A wrapper cannot establish the same file identity.

**Bulk capture.** On macOS at `1628495`, run automatic, FFI, addon and Wasm in fresh Bun, Node and Deno processes. Compare the single checked loop against the same loop in 1,024-element function calls. Both kept every prefix after immediate mutation. Splitting raised submission CPU on Bun FFI from 1.30 to 1.51 ms and lowered it on Deno FFI from 2.34 to 1.47 ms. It cannot yield without risking a changed input. The original loop stayed below 4 ms on these submissions, but the fresh Bun addon open reached 188.71 ms.

**First use of a file.** macOS examines a library when anybody first maps it for execution, and the mapping thread waits. On macOS 27.2 arm64 a C program timed `dlopen` on fresh files: 137–152 ms for contents never seen, 27–40 ms for a new copy of seen contents, 0.1–0.4 ms afterwards. Mapping one page with `mmap` first took over the whole wait, without running the constructor, and left 0.2–0.9 ms to `dlopen`. While another thread mapped the page, the main thread's longest gap was 2.57 ms in 18 trials, also when it kept mapping memory itself. Attaching the signature, `dlopen_preflight`, stat, reading the whole file and an execute-access check move nothing. After remounting the volume, a used file took 3.5–4.5 ms, so the result outlives the mapping.

Open the release service through the package before and after this change, three fresh processes per cell in alternating order, timer at 1 ms. Files on a RAM disk. One pass with files on APFS matched, at 3.2–6.7 ms for new files after the change. Longest gap on the caller in ms, lowest to highest:

| Route | New contents, before | after | New copy, before | after | Used file, before | after |
|---|---:|---:|---:|---:|---:|---:|
| Bun FFI | 153–170 | 5.3–10.4 | 43–59 | 5.5–6.8 | 4.9–5.8 | 4.2–7.2 |
| Bun addon | 163–175 | 5.6–6.4 | 51–59 | 5.2–6.0 | 4.3–4.4 | 4.6–4.8 |
| Node FFI | 163–167 | 3.6–6.9 | 56–59 | 3.4–5.3 | 3.6–4.8 | 4.1–4.7 |
| Node addon | 164–189 | 3.2–3.7 | 47–54 | 2.9–3.2 | 2.6–3.0 | 2.9–3.3 |
| Deno FFI | 155–176 | 5.6–7.6 | 50–60 | 6.1–7.7 | 5.9–8.4 | 5.7–6.7 |
| Deno addon | 167–178 | 6.2–7.4 | 58–67 | 5.7–6.2 | 6.2–6.4 | 6.2–6.9 |

The promise takes as long as before, plus up to 13 ms to start the waiting thread. A file counts as new until it has been read more than a minute after it was placed: copying, cloning, compiling and unpacking all leave an access time no later than the change, a load moves it, and `codesign` reads the file 5 ms after writing it. A file read later than that but never loaded still blocks its first caller once.

**What a used file costs.** The release example links CoreFoundation, because its type tests need `DateTime<Local>` and so the `clock` feature of `chrono`. Loading a one-function C library in a fresh process took 0.4–0.7 ms on Bun, and 5.0–12.5 ms once that library linked CoreFoundation. On Deno it took 1.0–5.4 and 5.1–13.7 ms. Node has the framework loaded already and showed no difference. Build the example without `clock` and time the first synchronous open in seven fresh processes, median in ms:

| | Bun FFI | Bun addon | Node FFI | Node addon | Deno FFI | Deno addon |
|---|---:|---:|---:|---:|---:|---:|
| With CoreFoundation | 4.61 | 4.84 | 1.84 | 1.67 | 5.31 | 5.63 |
| Without | 2.17 | 2.15 | 1.81 | 1.67 | 2.51 | 2.65 |

About half of the second row is the host loading the library. Creating the binding adds 0.2–0.4 ms, the first direct call 0.3–0.4 ms and another binding of the same file 0.1–0.4 ms. An open over 4 ms on Bun or Deno in the route comparison therefore says nothing about this library until the framework is subtracted.

Loading on a worker before binding on the caller changes where library constructors run. A separate addon with a constructor and registration counter printed one worker constructor and **two registrations** on each host. Do not warm a library by replaying initialization.

**Worker ownership.** At `33720b8`, run the [worker client's](../scripts/worker-client.mts) two jobs with a fresh file per host and route. Measure the parent at construction, each 1 ms tick, ready, both replies and natural exit. All six pairs of answers matched. Peak gaps through exit stayed under 1.70 ms on Bun and Node. Deno construction alone took 18.99 ms for FFI and 13.81 ms for the addon. Subsequent intervals peaked at 2.38 ms. One run cannot bound scheduling delays.

**Deno addon listeners.** Run the packed [comparison](../scripts/compare-routes.mts) on macOS with the same warm release addon in fresh Deno processes. Rotate three paths over nine rounds without a concurrent build. Compare the immediate wait at `144750a` with the queued wait at `1628495` and the latter with exports supplied via `createRequire` to exercise the worker. That worker control applies only to the earlier builds. Since `33720b8`, supply a shallow copy for the worker control because exact cached exports can use the native wait. Archive SHA-256 before `dbde000f41cc8b5a54d685303f8ea921433f8ca6ed691885496ab1444afc853a`, after `7e68e65b35a94fc3c3448b191cb0138e2cc6f2b3448e4e5f5e297a6f5cdd35ec`.

| Median ms | Worker | Immediate wait | Queued wait |
|---|---:|---:|---:|
| First delayed submission | 13.45 | 0.99 | 0.96 |
| Two submissions including first use of a sibling | 12.34 | 0.60 | 0.58 |
| Two complete row results | 16.52 | 5.35 | 5.31 |
| Largest gap during those two results | 12.40 | 1.96 | 2.63 |
| 20,000 sequential callback replies | 339.13 | 362.26 | 319.02 |

All runs checked ordered answers, cancellation and natural exit. Letting queued answers wake Rust first shortened the median callback chain. The largest queued callback gap was 2.95 ms. One worker run failed the timing check at 34.90 ms with 0.20 ms of caller CPU. Under concurrent checks at `3cb8306` the native two-port gap reached 4.08 ms and a worker stream gap reached 42.07 ms.

**Collection and delivery.** Run the [comparison](../scripts/compare-routes.mts) at `c5c1996` on macOS with packed JS SHA-256 `def2edb44f46a5ea8fe5aed330566328f82b90dcc14cf4cdc1c041d8e9e73beb`, stripped release examples and Node old space 512 MB. Use fresh processes in automatic, FFI, addon, Wasm order on Bun, Node and Deno. All twelve routes matched the ordered callback arguments, rows, cancellation and every prefix after immediate mutation, then exited. This workload varies the numbers. Do not compare it directly with repeated ones.

| Frame error | Gap (ms) | Caller CPU in gap (ms) |
|---|---:|---:|
| Bun automatic FFI open | 166.80 | 7.36 |
| Bun addon open | 58.70 | 6.42 |
| Deno addon first delayed call | 34.70 | 3.16 |

Deno spent 34.16 ms before returning the first promise and 28.46 ms submitting two calls including the sibling's first. Node addon submission CPU for a million plain numbers reached 5.41 ms versus 0.11 for typed input. Bun Wasm reached 4.88 ms CPU in one interval delivering two ports. Removing the intermediate event copy left linear memory growth unchanged for the million-number job.

**Owned input.** Compare stripped release Wasm examples from `62aa6ea` and the single-snapshot generator on Node. Read linear memory growth on a fresh instance per call. For `longestWord` on “z ” followed by a million copies of 界, growth fell from 15,073,280 to 12,058,624 bytes. For `runningTotal` on a million f32 values cycling from 1 to 7, growth stayed at 12,189,696 bytes. The result still needs storage. Overwrite the input immediately and check every prefix. A single 0xff byte sent to either method still produced the same delayed refusal byte for byte.

**Readiness waits.** At `a2d291e`, each worker or nonblocking Deno wait uses one byte of reply storage instead of 16 KB. Run the [comparison](../scripts/compare-routes.mts) on macOS with a rebuilt release library, fresh addon copy, Node old space 512 MB and packed JS SHA-256 `06e6cc20a5a11b57591a4c02c3a349d7648e4139de18b901ec3fcccd8cf64a8e`. All six explicit native routes returned the expected answers and exited. Bun FFI and addon opens took peak intervals of **171.06 and 78.94 ms**. Bun addon and Node FFI callback gaps reached **43.10 and 48.24 ms** with 0.59 and 0.21 ms caller CPU. Deno addon first call and two ports reached 17.39 and 20.60 ms. Smaller wait buffers do not establish faster startup.

**Service setup and addon views.** On Bun, count finalization registry constructions during 100 opens and closes without handles and `Uint8Array.subarray` calls during 1,000 reversals of `abc`. Compare the packed reader at `d2dc13f` with SHA-256 `7a37e00d234a21f0785fce53c17cfca6bf6fa159d526bb1ce54aa9a78b59aed4`. For both text search alone and joined with word tools, registry constructions fell from 100 to zero and subarray calls from 3,000 to 2,000. Opening a document afterwards, counting its lines and closing it left zero documents on Bun, Node and Deno.

The [route comparison](../scripts/compare-routes.mts) on that archive with existing macOS release files returned all answers on all twelve routes. Deno automatic, FFI and addon opening reached 4.40, 4.20 and 4.64 ms. Deno addon first call and two ports reached 13.33 and 12.90 ms. No fresh-file bound follows from this pass.

**File reads in the explicit Wasm client.** Compare [the route client](../scripts/compare-routes.mts) with the synchronous reader at `4233108`, packed JS SHA-256 `cd02617d26384f795d0e769602a1cb9f05ffc0f07b25c776f00360630ee570e3`. Use existing release files on macOS, one fresh process per route and Node old space 512 MB. Include reading through opening. Peak gap in ms, synchronous / asynchronous, was Bun 4.11 / 1.92, Node 1.96 / 3.10 and Deno 8.99 / 3.13. Submission returned sooner on all three. File cache and scheduling differ between runs.

All twelve routes returned the expected answers, handled cancellation and exited. The async-read pass still failed on Node FFI callbacks at **56.31 ms** with 0.50 ms caller CPU. Deno addon first call and two ports reached 12.86 and 11.94 ms. These jobs do not use the Wasm reader.

Launch the same Node FFI comparison under macOS System Trace and align the callback gap with the recording start to within 1 ms. The gap was 5.82 ms with 0.14 ms caller CPU. A timer made the main thread runnable at 1,250.83 ms and it ran at 1,254.86 ms. Scheduling alone exceeded the frame target in that interval. The trace cannot explain the separate 56.31 ms error.
**Immediate callbacks.** Count distinct native `COLLECT` destination buffers and Wasm `RESERVE` calls on Bun. Run `keepLines` with a throwing callback, then reverse each of four lines inside the callback and nest another full scan on the 40,000-character line. Compared with `5e8b7df`, reusing the short argument room reduced buffers from 14 to 7 and reservations from 38 to 20. This includes large replies and lane creation. Neither count measures elapsed time.

**Cancellation through release.** Run the [comparison](../scripts/compare-routes.mts) with packed `bb00b7a` (SHA-256 `081553f648f62bb733fe959b01df28a8ebe6fc03ac65ae6f6164d31f150f7f32`) under the first-use conditions below. All twelve routes delivered and released the document after abort, answered the next calls and exited naturally. The longest interval during cancellation was 1.20 ms. Bun addon opening failed the budget at **173.15 ms** with 5.06 ms CPU. Bun rejected dynamic import of the addon and requested `require` or `process.dlopen`. Deno addon first call and two ports reached 16.68 and 11.73 ms.

**First use versus reuse.** Run the [comparison](../scripts/compare-routes.mts) on macOS with archive SHA-256 `08e3f02b78a39a36ec3f41a672d707bc94799f9316b6e4d390cb3604eeae0351`, existing release FFI and Wasm files, one addon copy and Node old space 512 MB. Use fresh processes in automatic, FFI, addon, Wasm order on Bun, Node and Deno. All twelve routes returned the expected answers. Bun addon opening crossed the error threshold at **59.57 ms** with 4.88 ms of thread CPU. On Node addon the million-number plain list cost 8.75 ms of submission CPU versus 0.11 ms for the matching typed array. Both preserved every prefix after immediate mutation. These are individual observations, not bounds.

**Reopening one binding.** Compare packed `9628ab5` and `d6704f5` with the same release library. In a fresh process per host and package, overlap two FFI services on one binding, check distinct callback sums and close one. Run batches of 100 opens, text reversals and closes in reused / fresh / fresh / reused binding order. Caller thread CPU in ms for the two reuse batches:

| Host | Before | Resident symbols |
|---|---|---|
| Bun | 6.86 / 4.91 | 6.76 / 2.84 |
| Node | 8.68 / 7.04 | 7.06 / 4.13 |
| Deno | 23.90 / 21.63 | 6.63 / 3.90 |

With [the comparison](../scripts/compare-routes.mts) at `e25c716`, existing FFI and Wasm files, a fresh addon copy and Node old space 512 MB, all twelve answers and shutdowns matched. Same-binding gaps stayed below 0.48 ms. First Bun addon opening reached **168.23 ms** with 3.75 ms CPU. On separate fresh copies, loading just the addon after stat took 67.60 ms via `process.dlopen` and 52.78 via `createRequire`. Switching loaders on those paths in new processes took 2.16 and 2.12 ms. Changing loaders cannot be counted as a cold-load fix.

**Worker creation.** Deno addon first call and two ports reached 12.87 and 11.87 ms in the route comparison. For a service owned entirely by a worker, measure the parent separately. Use the [worker client's](../scripts/worker-client.mts) joined service with a fresh process and file per route at `cf6f7fb`. Sample at 1 ms and at construction, ready, both checked replies and natural exit. All six jobs returned both answers and exited zero. Peak parent gaps in ms for FFI / addon:

| Host | Constructor | Until ready after construction | First job | Reused job | Exit |
|---|---|---|---|---|---|
| Bun | 1.39 / 1.42 | 1.26 / 1.26 | 0.89 / 1.25 | 0.11 / 0.17 | 1.15 / 1.25 |
| Node | 0.65 / 0.63 | 1.32 / 1.50 | 0.98 / 1.27 | 0.12 / 0.40 | 0.84 / 0.99 |
| Deno | 14.28 / 13.73 | 2.57 / 2.54 | 1.54 / 2.60 | 0.33 / 0.31 | 0.67 / 0.62 |

Deno charged 2.94 / 2.77 ms CPU during construction. An echo worker importing no service took 13.77 ms to construct. A module Web Worker echo constructor took 6.13 ms and lacks the same exit receipt. With `node:worker_threads`, changing from eval to a module URL or passing a shared or empty environment still took over 9 ms per construction in a separate echo trial with checked replies and natural exits. Include construction even when the application starts the worker before interaction.

**Callback copies.** On macOS, compare the packed Node Wasm client at `6a7724f` and `0e2709f` (new archive SHA-256 `1123ae6d307f9916cf0d63a6d749ef99672ba31e6a0870f31d8e095f17f9103d`). Count `Uint8Array.set` calls with identical source and destination addresses during `sumAnswers`. For 20,000 answers the count fell from 20,000 to zero. Both sums and callback counts matched.

Run the [comparison](../scripts/compare-routes.mts) separately without counting, with existing release files, Node old space 512 MB and a fresh process per route. All answers matched across Bun, Node and Deno. Total callback times moved both ways. The earlier package opened a fresh Bun addon copy in 161.13 ms. Reusing the file for the new package cannot establish an opening improvement. The new package still missed 4 ms on native opens, Bun automatic callbacks, Node plain lists and Deno addon first use and two-port delivery. The longest gap was 13.53 ms on Deno addon first use with 2.01 ms CPU.

**Separate preemption from submission.** Run the [comparison](../scripts/compare-routes.mts) on macOS at `347073e`, archive SHA-256 `3959fdbf7e451c8728949b9187b62254ee5d4faf81b6f9687986ebf7cb97fdaf`. Use existing release files, Node old space 512 MB and fresh sequential processes in automatic, FFI, addon, Wasm order on Bun, Node and Deno. All answers matched and no gap exceeded 32 ms in this pass. Deno automatic callbacks reached 11.03 ms with 0.26 ms CPU. Deno addon first call and two ports reached 15.85 and 14.74 ms. In the separate worker trial below, Deno parent startup still reached 14.84 / 15.58 ms for FFI / addon.

On Node Wasm, submitting one million plain numbers took 7.18 ms CPU versus 0.17 for matching typed input. Six fresh CPU profiles at 100 µs intervals saw 2.12–3.94 ms plain submission CPU. Five runs exceeded 32 ms elapsed during delivery. Profiling did not reproduce the submission cost.

Match `gapStartEpochMs` to macOS System Trace start on a fresh Node Wasm run. Allow 1 ms for clock rounding. The main thread was preempted during both errors. Even a zero-cost JS loop cannot run during those intervals.

| Job | Interval from trace start (ms) | Gap / CPU there (ms) | Preempted spans (ms) |
|---|---:|---:|---:|
| Stream | 1381.23–1425.63 | 44.39 / 1.28 | 32.78 and 7.97 |
| Plain numbers after submission | 1669.43–1724.06 | 54.63 / 3.59 | 45.71 |

**Compare the caller and the owner separately.** Use the [route comparison](../scripts/compare-routes.mts) on macOS at `8a2735e`, archive SHA-256 `6152d44117f11d449a60fad020d90f0aa8c210df2eef94bd166dcea7fc4f3b07`, existing release files, Node old space 512 MB. Launch fresh processes sequentially, automatic / FFI / addon / Wasm on Bun, Node and Deno. All answers matched. These jobs exceeded 32 ms. Use `gapStartEpochMs` with `gap` to locate the interval in a simultaneous trace.

| Route and operation | Gap / thread CPU there (ms) |
|---|---:|
| Bun automatic callbacks | 35.79 / 0.10 |
| Bun FFI rows | 37.68 / 1.62 |
| Bun Wasm callbacks | 171.62 / 0.93 |
| Bun Wasm plain input | 48.71 / 3.72 |
| Node automatic two ports | 39.57 / 1.17 |
| Node automatic stream | 92.88 / 0.82 |

System Trace repeats on Bun Wasm and Node automatic FFI stayed below 4 ms throughout. They cannot explain the earlier delays. Plain input also cost CPU before the promise returned. For one million numbers, submission CPU for a plain list / Float32Array was 5.58 / 0.50 ms on Bun Wasm, 3.76 / 0.34 on Node FFI and 2.01 / 0.15 on Node automatic FFI. Both inputs kept every prefix after immediate mutation. The largest elapsed interval can be a different interval from the largest CPU charge.

With the same package, put opening and both jobs in the [worker client](../scripts/worker-client.mts). Sample the parent at 1 ms and at ready, each checked reply and natural exit. Peak gaps through ready for FFI / addon were 2.52 / 3.03 ms on Bun, 2.78 / 3.81 on Node and **33.86** / 17.64 on Deno. Deno charged 6.23 / 4.12 ms of parent CPU there. Its first addon job also took 12.32 ms between ticks with 0.085 ms of CPU. Moving the service protects the parent from direct entry but still costs worker startup and messages.

With no package loaded, sample 1,000 one-millisecond ticks at idle and another 1,000 while rescheduling an immediate. Peak gaps in ms were 4.28 / 2.97 on Bun, 1.42 / 5.81 on Node and 9.88 / 1.25 on Deno. These separate processes show that the host can miss a frame alone. They cannot explain or discount the errors above.

**Opening versus delivery.** Run the [comparison](../scripts/compare-routes.mts) on macOS at `d04278a`, packed archive SHA-256 `ef4a12c6776105a785be967e18ef3444a5a31a41ba28bc2877a2b9f0cc598003`. Use existing release FFI and Wasm files, a fresh addon copy, Node old space 512 MB and sequential fresh processes in automatic, FFI, addon, Wasm order on Bun, Node and Deno. All answers matched. The following jobs crossed 32 ms. A low CPU charge leaves time waiting and time runnable indistinguishable.

| Job | Longest gap (ms) | Thread CPU in that gap (ms) |
|---|---:|---:|
| Bun addon open | 168.31 | 5.29 |
| Bun addon callbacks | 57.50 | 0.45 |
| Node FFI stream | 36.31 | 0.71 |

Launch the same clients under macOS System Trace using the same files. Bun addon callbacks peaked at 1.66 ms and Node FFI streaming at 1.25 ms. Neither reproduced the untraced delivery stall. Node FFI opening still crossed 32 ms (37.15 ms gap, 3.04 ms CPU). The trace shows a 31.77 ms main-thread block after startup. Without matching clock markers it cannot identify the blocking call.

**Whole-route check.** Use the uninstrumented `3e56d30` archive (SHA-256 `2f0511805ebeb77fa583a864e3a240fc8cb84cda51046e001d154aed003710ca`), stripped macOS examples on existing paths and [the comparison](../scripts/compare-routes.mts) sequentially in fresh processes with Node old space at 512 MB. All twelve routes matched. No 32 ms error occurred. Gaps over 8 ms were Bun automatic opening (8.78), Deno automatic opening (9.75), Deno FFI callbacks (8.61) and Deno addon first delivery and two ports (18.88 and 13.52).

On Node automatic FFI the million-number job reached 5.65 ms elapsed and 4.43 ms CPU in one interval. Submission used 2.60 ms CPU. With a matching typed array the peak interval used 0.31 ms CPU. Both kept the original values after immediate mutation. Prefer typed input when the caller already has it. Converting a plain list before timing would hide work.

**Separate inspection from entry.** With the stripped macOS example and a new process per case, open a missing path first through `nativeCalls` on Deno. Switching from `node:fs` to native stat reduced CPU from 4.80 to 1.01 ms for a fresh open and 3.47 to 0.53 ms for a cached one. Both packed clients refused a missing path and a directory, reported a failed check for a child of a regular file and reversed text on a real library. Inspection cannot bound entry. On separate fresh copies, time just the host FFI load of the search symbol, then verify its type fingerprint.

| Host | First load, elapsed / CPU (ms) | Same path loaded again, elapsed / CPU (ms) |
|---|---:|---:|
| Bun | **165.49** / 2.91 | 0.07 / 0.07 |
| Node | **53.99** / 1.77 | 0.11 / 0.11 |
| Deno | **64.44** / 5.50 | 0.41 / 0.41 |

These are synchronous calls without the package. The second keeps the first mapping live. It does not measure a replacement file or a separate process.

**Separate scheduling from callback work.** Attach macOS System Trace to Deno before importing the automatic route comparison. Start on the recorder notification. In a copy of the `3e56d30` package, time each delivery loop and each callback reply from resumption through send. Accumulate both between the same 1 ms ticks. Match the tick to thread states using the process time origin and recording start, allowing for rounding of the latter.

All 20,000 answers and the sum matched. The longest gap was 7.12 ms with 0.17 ms thread CPU, 0.062 ms in delivery and 0.019 ms answering. Around that gap the main thread spent 2.31 ms blocked and then 4.63 ms runnable before it ran. Scheduling alone exceeded the frame target. Peak interval CPU was 0.88 ms, so this trace cannot explain the earlier high CPU intervals. Keep both clocks. A shorter JS slice cannot schedule a runnable thread.

**On-demand reply workers.** Run the same macOS route comparison below at `01c4ad4` (packed JS SHA-256 `bb16bff9aa5a4a56bb9d17993345e1812d168faaaa53d188856c4a6e93e2f8dd`). All twelve route runs returned matching answers. Charge first use to the route. Below are the longest gaps in ms for services that can start a reply worker.

| Route | Open | First delayed call | Second open |
|---|---:|---:|---:|
| Bun addon | 4.50 | 2.56 | 0.34 |
| Node automatic FFI | 1.84 | 1.75 | 0.56 |
| Node FFI | 1.75 | 1.72 | 0.58 |
| Node addon | 1.77 | 1.71 | 0.44 |
| Deno addon | 7.00 | 16.49 | 0.76 |

Deno addon first use of the second port reached 11.78 ms. Deno automatic and addon callbacks reached 23.14 and 20.95 ms elapsed with 21.13 and 20.85 ms CPU. In a separate Deno process per route, alternate immediate / timer / timer / immediate resets during 20,000 answers. Count resets, answers and sum, sampling elapsed and thread CPU every millisecond. Timer resets reduced wakeups but took 5.72–7.42 s on the addon against 3.32–3.44 s with immediates. The longest addon gap reached **44.66 ms** with 0.24 ms CPU. Changing the reset did not establish the cause of the high CPU intervals.

With concurrent checks in a separate pass, gaps reached **97.10 ms** on FFI with timers and **60.63 ms** on the addon with immediates. CPU in those intervals was 0.19 and 0.25 ms respectively. Do not rank schedulers from this pass.

**Direct opening and worker ownership.** Run [the comparison](../scripts/compare-routes.mts) on macOS with `5bdfddd`, stripped release examples and packed JS SHA-256 `c10a9c29000ca6241daa5086255f691cc6adefeb75bc1ea85fa9242cacadac47`. Launch sequentially in fresh processes, Node old space 512 MB. All twelve routes returned the expected answers. Outside opening, peak interval CPU was 3.75 ms. Bun automatic callbacks and Node Wasm streams missed 4 ms elapsed at 7.41 and 4.61 ms.

| Route | Opening that missed | Peak interval CPU (ms) | Longest gap (ms) |
|---|---|---:|---:|
| Bun automatic FFI | First | 3.86 | **189.75** |
| Bun FFI | First | 4.44 | 4.40 |
| Bun addon | First | 6.99 | **33.86** |
| Deno FFI | First | 4.49 | 4.31 |
| Deno addon | First | 6.33 | 18.14 |
| Deno addon | Second | 1.09 | 12.56 |

Run the idle and immediate controls below before importing the same archive. On Bun their gaps peaked at 1.80 and 1.34 ms. Automatic delivery of 20,000 callbacks took 1.47 ms at its longest gap, 1.08 ms CPU there. On Node the controls reached 2.76 and 1.54 ms. Streaming 10,000 Wasm rows peaked at 2.54 ms, 2.20 ms CPU there. Counts, sum and row order matched. Neither earlier miss recurred in this pair.

For a frame-sensitive job keep the whole service in one worker. Sample the parent at 1 ms ticks and message boundaries. With the on-demand archive above and existing stripped files, run the [joined worker client](../scripts/worker-client.mts) in a fresh process per route. Require readiness, two distinct answers, no retained document and exit zero. The first message confirms opening only. First delayed use still starts a reply worker.

| Parent gap in ms (FFI / addon) | Through ready | First answer | Reused | Through exit |
|---|---:|---:|---:|---:|
| Bun | 1.88 / 2.07 | 1.15 / 1.14 | 0.09 / 0.18 | 1.00 / 1.16 |
| Node | 1.50 / 1.76 | 0.90 / 1.70 | 0.21 / 0.71 | 1.09 / 1.43 |
| Deno | 15.36 / 18.02 | 1.52 / 6.11 | 0.28 / 0.97 | 1.06 / 1.16 |

For the single-job comparison below use a fresh library copy per process and the search service alone. Require filtered lines via an immediate callback on FFI and a sum via async callbacks on the addon, then exit zero.

| Worker owner | Parent peak CPU, FFI / addon (ms) | Parent peak gap, FFI / addon (ms) |
|---|---:|---:|
| Bun | 1.84 / 1.70 | 1.83 / 1.70 |
| Node | 1.08 / 1.12 | 5.18 / 3.74 |
| Deno using node:worker_threads | 3.88 / 3.92 | 19.43 / 17.50 |

Deno's worst gaps preceded the worker's first message. With a module Web Worker the constructor took 4.64 / 4.63 ms and parent CPU peaked at 0.77 / 0.67 ms. That comparison ends at payload delivery because this client lacks a natural exit receipt. Neither trial bounds startup or large replies.

In separate fresh processes put the full Bun comparison in a worker with fresh copies. Sample the parent at 1 ms and at worker start, completion and exit. Automatic FFI and addon still reported opening errors inside the worker. Parent peak CPU was 1.99 and 2.13 ms, with gaps of 9.92 and 4.95 ms. Each worker sent both markers and exited with the comparison's error status. This measures a job owned wholly by the worker, without transferring a live service or returning the payload to the parent.

**Shared turn across ports.** Run [the comparison](../scripts/compare-routes.mts) with packed JS SHA-256 `00bf1a9a65e4e3975bbc08fe73443e40c758f204e156a991373f826200d0b623`, stripped native and resumable Wasm examples below. One fresh process per route, Node old space 512 MB. All twelve routes matched. Peak submission CPU was 2.07 ms for a million plain numbers and 0.20 for typed input. Two 10,000-row replies peaked at 2.71 ms of CPU per interval. In the Service trial both carriers matched the vendored groups, digest and highlighting and refused calls after close.

Cold opening exceeded 4 ms of CPU on Bun and Deno automatic, FFI and addon routes, reaching 7.91 ms on the Deno addon. All second opens used at most 1.33 ms per interval. Node addon and Deno automatic exited 2 on callbacks with wall gaps of 38.66 and 48.25 ms and thread CPU of 0.39 and 0.59 ms during those gaps. These remain errors. A single pass cannot establish a frame bound.

To isolate the callback gap, run the idle and immediate controls below before importing that archive. Time entry to exit of each delivery loop and sum wall time between ticks. Repeat the 20,000 answers three times per route, checking count and sum. Controls peaked at 4.00 ms. Node addon peaked at 2.61 ms. Deno automatic reached 53.53 ms with 0.13 ms thread CPU and only 0.04 ms inside delivery. This excludes the drain loop as the main cost of that gap. It leaves callback replies after `await`, host waits and scheduling indistinguishable. Including encoding and sending those replies in a separate pass gave no gap over 2.44 ms on either route. That pass cannot explain the earlier delays.

Run the same instrumented jobs concurrently, first one Node addon and one Deno automatic process, then two of each. Stop each process on its first gap above 32 ms or after 32 complete batches. All six reached 32 batches with matching counts and sums. Peak interval CPU was 0.94 ms or less on Node and 1.20 ms or less on Deno. Reusing an open service within a process changes startup, allocation and scheduling. These observations neither explain the original misses nor estimate their probability.

**Two busy ports.** A trace on Bun Wasm showed a column reply ready, then another port starting its first poll in the same turn. On `a6b33e8`, change only whether that sibling inherits the shorter budget. Alternate 12 pairs of fresh processes running the route comparison. Sixth sorted observations in ms, independent → shared slice. Peak interval CPU fell from 3.81 to 2.35, peak timer gap from 4.05 to 2.37, first complete reply from 8.38 to 3.66 and both replies from 10.26 to 9.70. Three control runs reached 4 ms of CPU versus zero with the shared slice. Both variants reached 4.57 ms elapsed between ticks. All rows matched. This measures one pair of workloads, with no tail guarantee.

**Service startup.** Use the [shared join trial](#consumer-trials) inputs and the packed reader from `a6b33e8` (SHA-256 `3c84e1e27dd375e8fc10c544233d7b44f409ff7d04fef11c02507d3a87781ffc`). On Bun the cached first call took 11.24 ms of thread CPU in development and 12.88 with the release flag and adjacent binary. Both preserved the digest, refused a late update and exited. This exercises the source entry point, not the compiled executable.

Bracket just the host loader in four pairs of fresh processes. Resolving the 48 symbols with FFI took 7.19–9.89 ms of thread CPU. Loading the addon took 7.74–8.86 ms. In four other pairs, start a worker and run the joined service, fingerprint and highlighter there. Through receipt of matching groups, digest and spans, parent CPU peaked at 0.89 ms per interval and the longest gap was 1.83 ms. The worker paid 10.33–12.84 ms of opening CPU. This tests a read-only job. Process exit still needs a main-thread owner for unfinished writes.

**Service through worker exit.** On Bun, compare the vendored package with `5fc14ae` (archive SHA-256 `893b82c5526a930a5190799e8704e05ba9c53dce396f2bc405b61e3bf157fe90`). Start a fresh process per worker. Use automatic selection, compare all 48 group names, the digest after mutating the input, refusal after finalization and all five highlighting spans and names. Require one reply and exit zero. Withholding the binary prevented opening.

In four alternating pairs, parent CPU between 1 ms ticks through exit peaked at 2.68 ms with the archive. One wall gap reached **72.78 ms**. Repeat with a worker returning the same answer without the package as a control. Across 12 runs per variant after obtaining the control payload, peak gaps were 23.05 ms with the archive (0.03 ms CPU in that interval), 40.37 ms vendored and 111.93 ms without the package. The last two exceed 32 ms even without the candidate. The control omits the job and spends less time waiting. These samples cannot attribute the first gap, rank packages or guarantee frame times.

In a separate System Trace of one Bun process running three workers per variant in sequence, the main thread spent up to 7.25 ms continuously runnable without running. The first worker used the archive. Its longest parent gap was 19.26 ms while awaiting a reply, with 0.50 ms parent CPU. Tracing changes the load. This shows a scheduling delay above the frame goal, without reproducing the 72.78 ms gap.

**When elapsed time is hidden.** In local workerd, hold `performance.now()` constant and leave the host timer running. With the time check alone, `watch` finished all 20,000 callbacks before a 1 ms timer ran. The unmodified clock passed the same test. To compare batch sizes, advance the exposed clock by 2 ms every N checks, yielding to a timer between runs. At 4096 / 2048 / 1024 checks the timer ran after 2048 / 1024 / 512 callbacks, around 5 / 2 / 1 ms. Total time was 53 / 53 / 67 ms. Use 2048 as a work limit. It does not estimate duration. This is one sweep on one host. The installed Worker test holds the clock constant and checks progress and the final answer.

**Bun FFI startup.** Compare `ad82dbe` with packed JS SHA-256 `5dac59c111347f9e268ce190319a44229d6a044822bab0b57fa8e4db611094ac` using the public route comparison and the stripped native library below. Alternate order across four pairs of fresh processes. First opening took 5.17–5.48 → 4.33–4.61 ms elapsed. Peak interval CPU was 3.99–4.34 → 3.19–4.66 ms. All answers matched. This sample supports less startup work but still includes missed frames.

Isolate the channel after opening the library and creating the callback in four fresh Bun processes per variant. Loading `node:worker_threads` and making the channel took 1.31–1.38 ms of thread CPU. The global channel took 0.012–0.014 ms. The FFI module lookup itself took 0.28–0.30 ms through a resolver and 0.18–0.19 ms directly.

**Include opening.** Run [the comparison](../scripts/compare-routes.mts) on `a992097` (archive SHA-256 `e155ce007f53fd0ae4b9a9af997052c1ea53cc9573d7880e40aea1d13293790c`, stripped native and resumable Wasm binaries below). One fresh process per route, Node old space 512 MB. All twelve routes matched the answers. Five exited 2. Each cell gives peak first / second opening thread CPU per interval in ms. Parentheses name jobs with a wall gap over 32 ms.

| Host | Automatic | FFI | Wasm | Addon |
|---|---|---|---|---|
| Bun | 6.68 / 0.67 | 8.55 / 0.50 | 1.84 / 1.00 (callbacks) | 7.22 / 0.61 |
| Node | 3.65 / 1.34 (second open, callbacks) | 3.46 / 1.29 | 4.15 / 1.26 | 3.80 / 0.66 |
| Deno | 4.97 / 1.17 (callbacks) | 4.57 / 1.87 | 3.69 / 1.06 (rows, plain and typed inputs) | 8.72 / 1.49 (open) |

One pass gives no percentile. Bun Wasm also spent 6.25 ms of thread CPU submitting a million plain numbers and reached 6.33 ms with two ports. A host-only delay cannot explain all misses. Keep the first open in the measurement even if a warm call fits.

To isolate addon loading, bracket `createRequire(file)(file)` inside `exportsInUse` with the thread clock. In two fresh Bun processes on `ea1de9e` during a Linux build, the loader took 3.00 and 4.19 ms of CPU. The rest of opening after it returned took 3.03 ms each time. This includes projection and starting the waiter. Passing already loaded exports saves a lookup but cannot move the whole opening off the caller's thread. A synchronous method or immediate callback must stay with its owner. For isolation, open and use the service inside the application worker that owns those calls.

**Worker isolation still charges the sender and receiver.** With the same `a992097` archive and binaries, put both services and callbacks in one application worker. Measure the parent's thread CPU between 1 ms ticks including submission and receipt. Peak intervals in ms across the four routes, one process per route. Compare every running total after mutating the original immediately where retained. Compare both 10,000-row replies with the producer's JSON inside the worker, then check every ID at the receiver.

| Parent operation | Bun | Node | Deno |
|---|---:|---:|---:|
| Start worker and open both services | 3.32 | 1.37 | 2.61 |
| Send one million numbers as a plain list | 0.79 | 4.69 | 5.65 |
| Send a Float32Array and retain it | 0.40 | 1.59 | 0.79 |
| Transfer its buffer | 0.38 | 0.30 | 0.28 |
| Receive full rows | 2.05 | 7.73 | 7.14 |
| Receive IDs alone in a transferred Uint32Array | 0.10 | 1.02 | 0.30 |

These are different ownership and output contracts. Returning IDs cannot substitute for delivering rows. Include message latency separately. Node addon startup left a 40.01 ms parent gap, and Deno Wasm transfer left 39.97 ms. Worker isolation alone cannot certify a frame.

**Compare the same routes at different loads.** With the package below and `compare-routes.mts` from `df4d5a6`, the package-free timer control peaked at 7.19 ms on Bun, 3.01 on Node and 5.07 on Deno immediately before the comparison. All 11 routes returned correct answers. Bun and Deno Wasm took 2.04 and 1.77 ms of CPU to submit a million numbers. Bun Wasm peaked at 3.84 ms of thread CPU for two ports. Three routes still exited 2. Node Wasm stream and callbacks, Node addon callbacks and Deno FFI stream exceeded 32 ms with at most 0.76 ms of CPU during those gaps.

Run the same host's control in a separate process alongside each route to test whether an earlier control predicts its run. This adds a runnable thread. In one full pass all answers matched and thread CPU peaked at 3.55 ms. Bun automatic FFI and addon callbacks crossed 32 ms (55.38 and 44.93 ms with 0.63 and 0.44 ms of thread CPU). Their controls reached 106.18 and 22.05 ms. The set of late routes changed. Neither the check before a run nor a concurrent process can certify availability of the serving thread. Keep each error even when the same route passes another time.

**Under host contention.** Run the [route comparison](../scripts/compare-routes.mts) on `927798a` (packed JS SHA-256 `4b871ab6e0ff2a1d5fc73f7b388a5aeedf773abbb1a7793a92b18c06287b1cf3`, stripped binaries below). One process at a time, one pass, one-minute load average 85.24 on 16 logical CPUs at launch. All answers matched. These routes returned exit 2 for gaps above 32 ms.

| Host | Automatic | Explicit FFI | Addon | Wasm |
|---|---|---|---|---|
| Bun | stream, callbacks | callbacks | callbacks, typed input | no gap above 32 ms |
| Node | first call, rows | two ports, stream, callbacks | rows, stream, callbacks | stream, callbacks |
| Deno | stream, callbacks | stream, callbacks | unavailable in this run | no gap above 32 ms |

The largest gap was 140.66 ms on Bun FFI callbacks with 0.84 ms of thread CPU. Repeat the immediate loop control below without loading the package. All three hosts exceeded 32 ms there too (Bun 86.00, Node 37.94, Deno 41.51 ms). A route change cannot by itself guarantee that the host will run a timer.

Also inspect CPU on exit 0. On Wasm, the million-number job reached 8.93 ms on Bun and 5.94 ms on Deno, and two ports reached 4.28 ms on Bun. The job includes delivery. These intervals cannot identify submission as the cause. A separate checked copy without the package took 2.34 ms on Bun and 1.95 ms on Deno. Keep the two measurements separate.

In a separate instrumented pass, bracket each Wasm event request including collection. Deno's worst million-number interval took 5.88 ms CPU, 5.55 ms in submission and none in event requests. Bun spent 2.87 of 2.91 ms in submission. For two ports on Bun, requests accounted for 5.90 of 6.22 ms, submission 0.22 ms. A smaller column decode slice cannot reclaim that time. The example builds rows synchronously inside a future. Timing the request cannot separate construction, serialization and collection.

**Cancellation can stall delivery without a single extra native poll.** Queue 32,768 reads on a silent stream, wait for the first poll, then return the iterator. Count `setImmediate` turns and sample thread CPU from return through settlement, excluding submission. On `d104273` Bun, Node and Deno each settled the entire queue in zero host turns on FFI and Wasm, consuming 6.88–25.36 ms. With the shared delivery budget all six yielded (4–17 turns in one pass). Peak intervals were 2.85–8.85 ms, with a 10.31 ms first interval on Node Wasm in a second pass. Total CPU can increase. Check order and yielding in the installed client. A cooperative check cannot interrupt a single promise reaction or a runtime pause.

Use Node's GC performance entries to check for overlapping collection before attributing an overrun. Repeat the backlog with JS from `927798a` and the two release binaries below, once with forced collection before cancellation and once without, during concurrent builds. The worst Wasm interval without forced collection took 42.74 ms wall and 12.57 ms thread CPU, overlapping 37.17 ms of GC wall time. Across both routes and both runs the largest thread CPU interval without recorded GC was 2.14 ms. Overlap does not assign CPU cost. Never subtract wall time from thread CPU or force collection as a scheduling policy.

**Separate availability from thread work.** Run the route comparison with packed JS from `22dc745` (SHA-256 `6139a252a87a5650ece9de46cdae6be0a0c97a5019e98d0a5fce6a9a10bc6f5f`), stripped native SHA-256 `99a120821fd553e7ed732174acb11aa6183fffe4bba85eaa143ddd2216d0c84a` and the resumable Wasm build below. One process per route. All answers matched, including every prefix after immediate mutation. Plain million-element submissions took 1.58–3.76 ms. The longest interval of thread CPU was 3.94 ms on Bun Wasm with two ports. No timer gap exceeded 32 ms in this pass.

| Host | Automatic FFI stream gap | Automatic FFI callback gap | CPU during that callback gap | Idle control gap | Immediate loop control gap |
|---|---:|---:|---:|---:|---:|
| Bun | 1.26 | 17.58 | 0.02 | 11.95 | 51.67 |
| Node | 1.14 | 2.37 | 0.08 | 7.37 | 8.94 |
| Deno | 1.32 | 6.00 | 0.07 | 4.07 | 4.87 |

Use the same 1 ms timer and thread clock without loading the library, first idle for 1.5 s, then continuously rescheduling one `setImmediate` for 1.5 s. Bun charged 0.23 ms during the 51.67 ms gap. A host alone can miss the error threshold. This does not distinguish an OS pause from a blocking wait in a particular call. Explicit FFI callbacks on Deno reached 21.05 ms (0.18 ms CPU), and Bun addon rows reached 10.00 ms (1.29 ms CPU).

On Deno the two-port comparison below with this JS package gave a worst gap of 2.64 ms across ten pairs with the resumable writer, 2.64 ms CPU in that interval. The older writer missed 4 ms once at 4.31 ms with 0.94 ms CPU. The earlier Deno miss did not reproduce. Neither run establishes a tail bound.

For attribution, bracket the synchronous entry in both `nativeLane` and `wasmLanes` with `performance.now()` in a separate package copy. Sum elapsed entry time between ticks and keep the sum from the largest gap. In one instrumented pass Bun automatic FFI spent 0.34 of 24.29 ms inside entry during streaming and 0.006 of 21.86 ms during callbacks. Node and Deno automatic FFI spent under 0.05 ms inside entry during their largest stream and callback gaps. On Deno Wasm two ports spent 2.31 of 2.46 ms there. The clocks add work. These sums locate the delay relative to synchronous entry, without identifying why the thread stopped running.

**Wasm production.** Compare the stripped release example from `4ba00ff` with the resumable column writer (Wasm SHA-256 `49a9c7a7b1e0b8f11e342d121e3e85adb6a58062924f1e6a79fe9d323b459c40`). Both used packed JS SHA-256 `8a5938813996d87357ef1e458c42783203778471ff82910c09b3a1777b8cdce1`. Two ports, 10,000 rows each, one warmup then ten alternating pairs, values compared with JSON outside timing. Times in ms, sixth sorted observation except for the last column.

| Host | Largest timer gap | First answer | Both answers | Worst thread CPU between ticks across all trials |
|---|---:|---:|---:|---:|
| Bun | 4.06 → 2.41 | 5.56 → 5.48 | 9.06 → 8.84 | 4.20 → 2.72 |
| Node | 5.10 → 2.48 | 11.16 → 9.34 | 14.29 → 13.79 | 4.24 → 2.65 |
| Deno | 25.90 → 8.57 | 32.83 → 18.38 | 35.06 → 25.28 | 4.40 → 3.77 |

The new writer adds polls. Its sibling can deliver a single row before the large reply and cancel that reply on the same port. The Deno timer still exceeded 8 ms. A CPU interval below 4 ms establishes neither continuous availability nor a bound for one expensive row.

**The 4 ms goal is unmet.** With the stripped release examples from `761d98b` and the shorter column slice (packed JS SHA-256 `590bdcfe81aadf23a9e75372d508c7b4f93d43cb912a4b2d56251ffb13b5a829`), the [route comparison](../scripts/compare-routes.mts) saw 7.02 ms of thread CPU between ticks on Bun Wasm for two ports. A million plain numbers on Node Wasm took 6.70 ms just to submit. Bun automatic FFI had a 66.17 ms callback gap with 0.13 ms of thread CPU. Keep the error visible even when the thread did little work. One pass per route cannot isolate scheduling, GC or time waiting on another thread.

Compare two concurrent 10,000-row replies against the JSON result, checking order and values after timing. Alternate the packed clients in one process, one warmup then ten pairs. Each cell gives the sixth sorted sample in ms, 2 → 0.5 ms for resumable decoding only. Count gaps from submission through settlement with a 1 ms timer.

| Route | Largest gap | Most thread CPU between ticks | First reply | Both replies |
|---|---:|---:|---:|---:|
| Bun FFI | 5.00 → 3.00 | 3.50 → 1.35 | 6.95 → 6.50 | 9.16 → 8.89 |
| Node FFI | 4.55 → 3.90 | 3.63 → 1.42 | 7.62 → 9.76 | 10.94 → 16.63 |
| Deno FFI | 2.94 → 2.60 | 2.63 → 2.09 | 3.83 → 3.76 | 6.12 → 6.55 |
| Bun addon | 5.10 → 2.46 | 3.24 → 1.17 | 6.92 → 5.60 | 8.84 → 7.42 |
| Node addon | 4.36 → 1.69 | 3.82 → 1.20 | 4.94 → 4.52 | 9.79 → 6.36 |
| Bun Wasm | 3.16 → 3.61 | 3.11 → 3.46 | 4.02 → 6.20 | 7.87 → 8.76 |
| Node Wasm | 4.90 → 5.59 | 3.38 → 2.71 | 7.93 → 11.68 | 13.65 → 19.04 |
| Deno Wasm | 3.73 → 2.91 | 3.73 → 2.78 | 3.87 → 6.82 | 7.65 → 8.67 |

Prefer the smaller slice for native responsiveness. Wasm shares the clock with native ports and can still spend a whole slice inside one poll. Its first reply came later on all three hosts. Do not extrapolate to timer-only hosts. Repeatedly halving the whole budget from 2 to 0.015625 ms on Bun FFI raised the two-reply time with timer continuations from 5.38 to 135.02 ms, versus 4.14 to 5.31 with `setImmediate` (third of four sorted samples).

**Where yielding stops.** On the same release Wasm build, bracket each event request through collection and each decoder step with the thread CPU clock. Across ten pairs per host the largest single request took 5.09 ms on Bun, 4.40 on Node and 3.92 on Deno. The largest decoder steps took 0.98, 0.59 and 0.76 ms. The producer's `list_rows_later` constructs all rows without suspending. Shortening a JS slice cannot interrupt that work. Use a pull stream for incremental results.

On those same instances, alternate six submissions per input kind to `runningTotal`. Mutate the first element immediately and check every prefix sum. On Node the first million-element plain array took 3.62 ms of submission CPU including 3.05 in validation and conversion. The first matching Float32Array took 0.21 ms in total. The instrumented run did not reproduce the 6.70 ms submission above. Moving list reads past a yield would let a caller change the answer.

On the packed runtime from `77a5683` (archive SHA-256 `f6bdea9009752fc6d2d11b31c5da1a11abbe070813e600c986d05705c24af8e2`) with stripped release examples from `27e011e`, automatic selection chose FFI on all three hosts with full grants. The service includes an immediate callback. The addon supports only the measured subset. One process per route, one async observation per job, sequential launches, no concurrent lab build. Times in ms.

| Automatic route | Open | First async result after submission began | 10,000 rows, largest gap | Two ports, largest gap | Stream, largest gap | 20,000 callbacks, largest gap |
|---|---:|---:|---:|---:|---:|---:|
| Bun | 5.06 | 0.64 | 3.30 | 3.78 | 1.57 | 2.44 |
| Node | 5.49 | 6.20 | 3.49 | 2.33 | 1.72 | 57.35 |
| Deno | 13.97 | 1.41 | 2.87 | 2.13 | 1.17 | 27.39 |

Separate wall time from thread CPU. A second pass sampled `process.threadCpuUsage()` at each tick. Node FFI spent 0.10 ms of thread CPU during its longest callback gap of 16.38 ms. Bun Wasm spent 9.61 ms during a 12.58 ms two-port gap. A late timer alone cannot distinguish the two. A timer-only continuation instead of `setImmediate` still left a 23.07 ms Bun Wasm gap with 16.55 ms of thread CPU. Host load varied between passes. Neither pass establishes a percentile or a frame guarantee.

Keep route choice tied to the whole service. In the first pass Bun Wasm answered the callback loop in 23.41 ms versus 639.59 on explicit FFI, but streamed rows in 66.32 versus 12.46. A callback-heavy operation and a stream can share state. Redirecting one to another instance loses that state.

To isolate the two-port gap, bracket Wasm entry for the next event, collection and each decoder step with wall and thread CPU clocks. Alternate the two Rust queues in one host process, eight pairs of 10,000-row replies per build. With the queue owning the producer's payload, maximum thread CPU in ms for poll / collect / decode step was 2.75 / 0.13 / 0.61 on Bun, 3.20 / 0.10 / 0.46 on Node and 3.63 / 0.19 / 0.31 on Deno. The old queue's poll maxima were 2.56, 3.32 and 3.85. Keep the change for removing a payload copy under lock, not a timing claim. Individual stages below 4 ms can still add up to a missed frame.

2,000 answers of 200 rows blocked one turn of the host for 61 ms on Bun, 120 ms on Node and 99 ms on Deno before delivery had a budget. With it, 10,000 one-row answers blocked for 2.6, 8.5 and 5.7 ms instead of 12, 38 and 26. The price is total time: the best runs of the larger burst took 149 instead of 105 ms on Bun and 200 instead of 178 on Node.

Budget the whole turn, never one step. A function that asked JavaScript 20,000 questions in a loop gave a 1 ms timer no turn on any host.

Do not promise a 4 ms frame on the [packed runtime below](#consumer-trials). With the release service example, one `listRowsLater(10000)` on FFI left gaps of 8.58 ms on Bun, 12.05 on Node and 11.17 on Deno. Two concurrent calls on separate openings left 6.69, 11.98 and 8.61 ms. Pulling the same rows through `streamRows` left 2.65, 20.76 and 2.55 ms. Check each row against `listRowsJson` outside the timed interval. Compare one row at a time so a deliberately wrong order cannot require formatting a diff of the entire result.

These are maximum gaps between start, 1 ms timer ticks and settlement in one pass without a concurrent lab build. Node used a 512 MB old-space limit. The timer caught an intentional 8 ms stall. It includes scheduling and GC and cannot attribute CPU time. In a separate pass during a build, Deno FFI had a 126.05 ms gap answering 20,000 callbacks. Do not rank routes or infer percentiles from these observations. Even before a promise returned, `runningTotal` on a plain list of a million ones took 4.11 ms on Bun FFI and 5.19 on Node FFI in the first conditions. Delivery budgets cannot recover that time.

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

Measure caller buffers separately from the input charge. On macOS with `cf887a0`, give each callback or promise continuation its own 64 KB array, keep only weak references to those arrays outside the closures and force collection between observations. Count the bytes in surviving arrays. This excludes wrappers, native allocations and allocator overhead.

| What holds the buffer | Bytes still reachable | Release observed |
|---|---:|---|
| Four pending `staySilent` reads after `polled()`, Node FFI, addon and Wasm | 262,144 per route | 0 after iterator return and the producer's release receipt |
| One `sumAnswers` callback waiting on a promise, same routes | 65,536 per route | 0 after abort with the callback promise still pending and the caller's rejection handled and dropped |
| Four `keep: true` registrations in [the C fixture](../scripts/shapes.c), Bun, Node and Deno | 262,144 per host even after `unlisten()` | 0 after library close with the closed binding still held |

With the resumable reader on Node Wasm, a 20,000-row debug reply raised `process.memoryUsage().arrayBuffers` from 137,915 to 1,655,979 bytes before abort. After rejection and forced collection it returned to 137,915. The same service delivered a fresh result. With a drained iterator still held, both 20,000-byte chunk references cleared. This checks cancellation and exhaustion separately from the idle iterator below.

Keep the rejected promise and the callback promise separate when diagnosing cancellation. In Node 26.15.1 on Wasm, a weak reference to the call descriptor survived cancellation until the callback answered on `c805c7c`. On `cf887a0` it cleared before the answer while an active call's descriptor survived. Holding the rejected promise kept both cancelled descriptors reachable even after the answer, until reading the errors' stacks. Do not force stack formatting inside the library. It can run application code.

- To detect retention by an idle stream, keep the iterator open after one `readChunks` result and drop the caller's reference. In Node with `--expose-gc`, a weak reference to that chunk survived collection on FFI, addon and Wasm when the iterator kept its last settled promise. With the queue cleared when idle, it cleared on all three. An unrelated unheld object cleared and an explicitly held chunk survived in each run. This measures reachability under forced collection, not peak memory or normal collection latency.
- `Worker.terminate()` during a flood of thread-safe callbacks ended the process with SIGSEGV on Bun 1.4.5. On Bun 1.5.0 under Linux x64 emulation the [FFI worker client](../scripts/worker-client.mts) exited 139 after two worker terminations. The crash report alone does not identify the faulting call. Rust thread cleanup cannot retract a callback already queued in the host.
  At `a1da802` Bun workers receive messages instead. Delayed replies, natural exit, termination during and before completion, object release and calls on the surviving port passed on Linux arm64 and emulated x64. Both versions passed twelve runs on macOS. Removing the callback path does not establish the crash's cause.
- Growing unshared WebAssembly memory empties every existing view, `grow(0)` included. Growing shared memory leaves the old view at its old length.
- Two WebAssembly instances can share memory and still give out the same handles. An object therefore belongs to its instance, never to a number.
- A trap during startup can follow a write to imported memory or a call to JavaScript.
- Text cut from a longer text kept the longer one in memory on Bun 1.4.5.

**C**

- A second call read a wrong `errno` 6 times in 400,000 on Bun and never on Node or Deno. Only a function that calls and reads on one thread is safe.

**Process end**

- `process.exit()` and an uncaught error skip Node-API cleanup hooks. Signals skip everything (Bun 1.4.5, Node 26).
- An unreferenced pending answer does not keep a process alive, so a pending promise has to.

## Consumer trials

Use these as compatibility checks for the named operations. Consumer revisions, binary identities and private patches belong in the private consumer index. These are isolated copies. They establish neither deployment nor a release rehearsal.

**Service with a shared join.** Compare packed JS SHA-256 `9ac506f3b77b984e04bb893dc8ad8eeaf74041ffcfedae43bb70e40647214786` with the vendored reader on Bun. Both exposed the same 48 groups on FFI and the development addon. Both preserved the digest of `abc` across immediate mutation, rejected updates after finalization and calls after close, returned identical highlighting spans and names, and refused a missing binary. The existing binary's source is unverified. In separate processes, opening after import used 10.29 / 15.42 ms of thread CPU on FFI / addon against 11.03 / 13.22 vendored. FFI took 940.48 ms elapsed. These single observations cannot rank the readers or locate the wait.

Isolate preparing the 351 methods with `nativeCalls(file, joinCalls(tables))` on Bun. Check equality of the declarations first. Alternate 21 batches of 100 after three warmup batches per reader. Median thread CPU per preparation fell from 90 to 77 µs against `4c207a9`. This excludes loading the library.

**Service with [the packed runtime from `22dc745`](#turns-of-about-2-ms).** On Bun the vendored runtime and the archive opened the same joined groups. The fingerprint of `abc` matched through both FFI and the development addon after immediate mutation. The normal caller rejected an update after finalization. Highlighting `const n = 1;` as TypeScript gave the same five spans and names. Withholding the binary prevented opening. This uses the consumer's existing binary, so it cannot establish that the producer sends the new cancellation receipt.

**Earlier trials.** The following table used the JS package from `08d34c3`, SHA-256 `18fd2ca7d518ea925feb0ebcc2004b3fd4c109277cea74214aebd073e016759d` on 2026-12-27.

| Caller | Evidence and limits |
|---|---|
| Service | Bun FFI and development addon opened joined services with the existing binary. Mutating the input after the first update preserved the digest of `abc`. Finalization rejected a late update. The syntax highlighter returned the same spans and the process exited after shutdown. Withholding the binary refused opening. This checks JS compatibility with an older producer. |
| UUID bridge | Debug native trial. The caller's parity suite reported 29,891 observations on Bun FFI, 29,879 on Node's addon and 29,867 on Deno's addon. Bun and Node exercised the other native route, missing builds and a lost batch reply followed by the next generator ID. Deno fallback and the caller's separate Wasm implementation are outside this result. |
| Terminal patch | Bun typecheck and 138 tests across input, logic, program and reply using the lab's own TS and Rust drivers. Includes equal-length changes, refused writeback and a random walk. |
| Recovering parser | FFI on all three servers. Per host, eight inputs × nine parser and stream operations matched the host adapter. A background parse matched and immediate abort reported cancellation. In a separate debug build, a condition variable paused the producer after its first work slice. Aborting from JS recovered 2,048 ones from a list of 100,000 ones followed by a two. The next parse succeeded. This checks cancellation across the boundary, not its latency. |
| Inspector and number codec | Bun FFI. An invalid request matched the Inspector's error text. Three replies freed, including one interrupted decode, with a successful read afterwards. Five codec inputs matched each way, including an exact-size retry. No live dataset. |
| System calls | Bun FFI on macOS. Repeated disposal of the original watcher and two concurrent subscriptions through the binding. Both received cancellation and released their sources. A dispatch data source delivered one event, cancelled from the handler and released on receipt. No induced memory pressure. A retained C callback costs one registration per call until close, unlike the caller's shared pair. |

**Disclosure.** Search the minified Bun table and both stripped service builds together. The public exports `secretTools` and `halfLater` survived in JS. The same opaque export identifier appeared in JS, native and Wasm. Both stripped builds contained the control `word_tools` and the panic literal `the secret formula`, neither contained `secret_tools`. Both unstripped release builds contained the module name. On Bun, FFI and the addon printed the panic text to stderr despite the generic JS failure. Wasm trapped. The [client](../scripts/service-client.mts) checks each route's failure separately from the domain reply.

## Against the originals

Treat these as historical comparisons. They identify neither the candidate archive nor each consumer revision. The installed check runs package clients. Run the [consumer comparison](compatibility.md#before-you-call-something-covered) before using these rows to judge a release.

- **ts-rs.** Compare [the integration suite at `f4b8636`](https://github.com/Aleph-Alpha/ts-rs/tree/f4b8636/ts-rs/tests/integration) with `af1b49c` using all upstream features and fresh output directories. Re-export `native_boundary::types` as `ts_rs` and alias the derive crate as `ts_rs_macros` in the test harness. With the candidate's dependencies, the unused Jiff import requires `ZonedDateTime` in place of `Zoned`. With that change alone, 523 tests passed and 16 rejected the generated banner. With the expected banner updated, all 539 passed. All 381 relative paths matched and only the first line differed in each file. Keep the upstream test target name and export paths identical because the fixtures print both.
- **Consumers.** The following comparisons used the caller's own binding as the control.

| Caller | What ran | Result |
|---|---|---|
| Recovering parser | 48,376 answers, 6,910 of them again in the background, and 51,346 streams | Identical bytes on Bun and Node, through FFI and Wasm. Cancelled work stops at the same points |
| System calls | 33 functions, with callbacks from system threads | All on Bun. Node refuses callbacks from another thread |
| Inspector | Start, stop and read of text the caller frees | Same text |
| Number codec | 2,999 rows each way | Same text |
| Three TypeScript contracts | The project's own tests with this generator | Pass without a changed character |
