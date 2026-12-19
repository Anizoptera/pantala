# JS ↔ native boundary measurements

Use these results to reproduce `bench/` or choose candidates. A default needs a [public call measurement](boundary.md#verification) from selection through cleanup for the stated host, version and input class. Mark unmeasured choices `(not run)`.

> [!CAUTION]
> Keep `bench/` byte-identical for reproduction. Never ship a probe. Before using a result, run `git check-attr deprecated -- <file>` on the driver and cases. Read the [counterexamples](#counterexamples-to-check-before-reusing-a-benchmark). Exclude broken cases. A changed program needs a new study and new figures.

Make the final report reject a missing route and a wrong answer of the right type. A skipped case, printed failure or missing answer invalidates the comparison even on exit 0.

For live JS memory on Bun, call `Bun.gc(true)`, then add `heapSize` and `extraMemorySize` from the same `heapStats()` sample. Measure growth across many retained items. The `bun:jsc` value `memoryUsage().current` misreported live objects here.

Compare from identical producer state. Include the incumbent, equivalent local or reduced answers, forced alternatives and automatic dispatch. Vary cold and reused calls, overflow, failure and retention when relevant. Interleave fresh process pairs with an identical-build control. Report distributions and uncertainty. Recheck rankings on fresh inputs.

Unless specified otherwise, measured 2026-12-11 on Bun 1.4.5 (and Node 26.13.1 where named), macOS arm64, Rust `serde_json` 1 (`preserve_order`, `float_roundtrip`): wall time on a loaded host, median of 5 rounds. Rerun `bench/` on another Bun version or platform before extrapolating. Check process isolation per harness.

## Avoidable work

Start at the answer the caller consumes. Count crossings, passes, allocations, copies, wakeups and bytes kept alive. Separate what the contract requires from what the chosen representation requires. A full snapshot must materialize the requested output. A count can often stay at the producer. A borrowed view can eliminate a copy while retaining an entire allocation. A measured best time is no physical lower bound.

For 10× lower latency, the change must remove 90% of the original elapsed time. For 100× it must remove 99%. If the unchanged work on the critical path already exceeds the target, change where the answer is computed or what crosses. Preserve the requested result. Do not sum overlapping stages.

Compare automatic selection with the best eligible fixed path on fresh inputs. Include the cost of deciding, cache misses, transitions under pressure, tail latency under contention and recovery after pressure drops. Keep inputs and promised effects equal. Discard a shortcut that changes the answer or leaves extra work for the caller. Report trade-offs where no path wins across [all relevant costs](boundary.md#verification).

For Wasm, separate compilation, instantiation and calls on a live instance. Count transfers across memories, growth and retained pages. Compare with native calls under the same permissions and delivery guarantees. No default target ranking (not run).

## Release exposure

Identify the JS, native and Wasm artifacts in each build. Benchmark the same call with the [exposure option](boundary.md#release-exposure) off and on. Hold inputs, permissions and promised results fixed. Include automatic selection, forced paths and failure.

Report [cost](boundary.md#verification), lost routes and which names, operation links, signatures and layouts each artifact reveals alone and together. Repeat with a second operation that shares a withheld detail. Fewer symbols or bytes alone cannot prove less exposure. The timings below omit this comparison.

**Control, macOS arm64, 2026-12-19.** In one release-profile development bridge, all four names in the generated FFI table occurred in the native bytes and external definitions. Bun 1.4.5 bound all four and read the ABI. The binary also exported two other C operations and the addon registration function. The byte-identical addon exposed two callable properties and an ABI constant on Bun and Node 26.15.1. Those property names were absent from the external definitions. Both addons reported the same ABI and evaluated an empty batch. Checking either table alone misses part of the interface. This is a visibility check on a development artifact. No exposure or performance gain measured.

## Fixed-shape object (options)

8 fields (4 numbers, 4 booleans; two runs): as a `#[repr(C)]` struct in a shared buffer 7–9 ns in and 10 ns out, against 754–759 ns and 98–101 ns as JSON. **@deprecated** The napi walk (677–684 ns in) computes a different, unchecked checksum. Exclude it from this comparison.

## Shape timings (median time per call)

> [!CAUTION]
> **@deprecated** `bench.ts` input verdicts. For expected checksum 1 the comparison rejected 2 but accepted both `NaN` and `undefined`. The output check compares JSON text, which discards distinctions such as signed zero. Use these timings to choose experiments only.

JS → Rust:

| Payload | Lowest reported median | Other timings |
|---|---|---|
| Tiny object (106 B of JSON) | JSON (`encodeInto` a reused buffer, or a napi string arg), 724 ns | all routes within 1.08x |
| 1000 tiny objects in one array | JSON (napi string arg 668 µs; FFI routes 1.04x) | napi walk 1.19–1.20x |
| Flat object, 1000 keys | napi walk (cc or module) 73 µs | JSON 1.17–1.20x |
| 10 000 floats | `Float64Array` the caller already holds, 5.3–5.5 µs | `Float64Array.from(array)` per call: 6.9 µs when the array is packed doubles, 43.2 µs when generic storage (see Number arrays below); napi walk 150 µs (27x); JSON 395–429 µs (74x) |
| 1000 records `{id,name,ok,score,tags}` | JSON 486–507 µs | napi walk 1.09–1.11x |
| Nested 100 deep | JSON 8.7 µs | napi walk 1.56–1.59x |
| One 1 MB ASCII string | napi walk 42.5 µs | JSON 4.1–4.6x |
| One 64K-char Unicode string | napi walk 67 µs | JSON 1.9–2.9x |

Rust → JS:

| Payload | Lowest reported median | Other timings |
|---|---|---|
| Tiny object | JSON returned as `cstring` + `JSON.parse`, 226 ns | napi build 2.1x; `JSCallback` 4.1x |
| 1000 tiny objects in one array | JSON as `cstring` or `toArrayBuffer` view + `JSON.parse`, 186–190 µs | napi build 2.4–2.6x |
| Flat object, 1000 keys | JSON 62 µs | napi build 1.07–1.08x |
| 10 000 floats | Rust `f64` slice as a `Float64Array` view (`toArrayBuffer`, no copy), 6.8 µs | copied into a JS `Array` 11x; napi build 13x; JSON 33x |
| 1000 records | JSON 165 µs | napi build 2.0x |
| Nested 100 deep | JSON 2.4 µs | napi build 1.8x |
| One 1 MB ASCII string | napi build 24.5 µs | JSON 15–16x |
| One 64K-char Unicode string | napi build 96 µs | JSON 1.4–1.7x |

## Scalars (plain `dlopen`, per call, argument in and result out)

| Type | Cost | Notes |
|---|---|---|
| `i8` `u8` `i16` `u16` `i32` `f32` `f64` `bool` `char`, no args, 8 × `f64` args | 1–2 ns | per argument count and type: the next section |
| `u32` | 4 ns | |
| `i64_fast` / `u64_fast` when the value fits a JS number | 5 ns | returns a number; a BigInt when it does not fit (15 ns) |
| `i64` / `u64` | 7–8 ns for values inside ±2^31, 14–16 ns from 2^31 up | always a BigInt in and out |
| any JS value through a napi module function | 21 ns | the napi call floor |

## Argument count and mixed types (`extra/x2.ts` group 6; Bun 1.4.5, macOS arm64; median of 5 rounds, one fresh process per cell, round range in brackets)

Prediction before the run: cost adds per argument conversion; a jump past 8 arguments (arm64 passes 8 integer and 8 float arguments in registers) or a mixed call costing more than its parts would overturn it. Neither happened.

| Call | ns |
|---|---|
| 0 / 1 / 2 / 3 / 5 args `f64` | 1.03 / 1.02 / 1.07 / 1.07 / 1.12 |
| 8 / 9 / 10 args `f64` (9th and 10th on the stack) | 1.27 / 1.35 / 1.44 |
| 8 / 10 args `i32` | 1.46 / 1.78 |
| 8 `f64` + 8 `i32` (16, all in registers) | 1.93 |
| one `bool` | 1.10 |
| one `ptr` taken once / one `buffer` (`Uint8Array`) | 1.07 / 1.58 |
| one `cstring` from a JS string `"hi"` / `ptr` to NUL-ended bytes taken once | 13.67 / 1.14 |
| one `i64` given a `BigInt` 5n / -5n / 2^31 / 2^53 (returns that plus one) | 7.41 / 7.90 / 15.13 / 15.13 |
| one `i64_fast` given the number 5 / 2^40 (returns a number) | 5.03 / 6.38 |
| 7 args `i32 f64 bool buffer usize cstring i64` (string, `BigInt`) | 17.67 (16.5–18.5) |
| same 7 as `i32 f64 bool ptr u64_fast ptr i64_fast` (pointers taken once, numbers) | 6.67 (6.1–8.4) |
| 10 `f64` values as 10 args | 1.41 |
| 10 `f64` written into a reused `Float64Array`, its `ptr` taken once / passed as `buffer` | 4.00 / 4.71 |

Not run: more than 16 arguments, a `u32` argument alone, Node, Linux.

## Number arrays: JSC storage sets the copy cost (`matrix.ts` group 6, `bench.ts` `STORAGE=`; Bun 1.4.5, macOS arm64; medians of 5)

Storage read with `require("bun:jsc").describe`. In a fresh script `Array.from({length: 100}, (_, i) => i)` is `ArrayWithInt32`; after 20 `Array.from(..., () => ({}))` or string-building calls it is `ArrayWithContiguous`, while a `push` loop and `Array(100).fill(0).map(...)` stayed `ArrayWithInt32`; any earlier `.map` returning objects made later `.map` number arrays `ArrayWithContiguous`. napi `get_element`, `has_element` and `typeof` left an `ArrayWithInt32` array unchanged. `storage.ts` reruns this: clean, `Float64Array.from` of 100 took 120 / 79 / 71 ns for `Array.from` / `.map` / `push` arrays, all `Int32`; with `objects-first`, 630 / 376 / 88 ns, the first two `Contiguous`.

| 100 ints in | generic (`Contiguous`) | packed (`Int32`) |
|---|---|---|
| `Float64Array.from(arr)` + FFI | 726 ns | 114 ns |
| `new Float64Array(arr)` + FFI | 287 ns | not timed in the matrix (probe: 73–99 ns) |
| loop into a reused `Float64Array` + FFI | 102 ns | 86–91 ns |
| napi `get_element` each | 661 ns | 633 ns |
| napi `has_element` + `get_element` each | 1.12 µs | not run |
| holes at every odd index (own storage): `Float64Array.from` / `new Float64Array` (holes become `NaN`) / napi `get_element` / napi `has_element` | | 109 / 112 / 1059 / 1120 ns |

10 000 doubles (`bench.ts`): `Float64Array.from(arr)` + FFI 43.2 µs generic against 6.86 µs packed (`ArrayWithDouble`); a held `Float64Array` 5.28 / 5.50 µs; JSON, napi walk and output routes moved by 5% or less between the two.

## napi per value kind (`matrix.ts` group 6; same setup)

| Call | ns |
|---|---|
| napi function with 1 / 2 / 3 / 5 / 8 / 10 / 16 number args, each read by `napi_get_value_double` | 43.6 / 46.3 / 50.1 / 55.9 / 67.0 / 75.6 / 103.9 |
| `napi_typeof` of `null` / `undefined` | 26.9 / 26.3 |
| return `napi_get_null` / `napi_get_undefined` | 23.2 / 23.4 |
| `napi_get_value_bigint_int64` of 5n / 2^53 | 33.8 / 37.6 |
| `napi_create_bigint_int64` of 5 / 2^53 | 32.8 / 31.6 |
| `Date` in: `napi_get_date_value` / FFI `f64` of `getTime()` | 29.2 / 1.8 |
| `Date` out: `napi_create_date` / FFI `f64` then `new Date()` in JS | 34.1 / 10.2 |
| **@deprecated** `BigInt64Array` of 100. napi sums signed elements and includes the type tag. FFI sums bytes and checks only the result type. | 47.4 / 39.2 |
| `Map` of 100 number → number: `Float64Array.from(map.values())` + FFI / `[...map.values()]` + napi `get_element` each | 454.5 / 1040.1 |

Not run: `napi_get_value_bigint_words` (BigInt wider than 64 bits), Node for any row here.

## Strings (one string per call, all routes return the same text)

| Direction, text | Fastest by size: 16 B / 1 KB / 64 KB / 1 MB | Notes |
|---|---|---|
| in, ASCII | `encodeInto` a reused buffer, passed as `buffer` + length: 15 ns / 74 ns / 4.2 µs / 68 µs | `cstring` arg 1.06–1.33x; napi 1.3–2.9x |
| in, UTF-8 text | `cstring` arg: 19 ns / 85 ns; then napi `napi_get_value_string_utf16`: 3.5 µs / 41 µs | `encodeInto` 1.4–9x; napi utf8 3–11x. These cells passed ONE string repeatedly, so the `cstring` figures time its per-string cache; on distinct strings see the next table |
| out, ASCII | `cstring` return 34 ns at 16 B; then napi `napi_create_string_latin1`: 125 ns / 3.2 µs / 56 µs | napi utf8 1.03–1.13x; `cstring` return 1.13–1.85x at 1 KB and up; Rust-side UTF-16 conversion 7–12x |
| out, UTF-8 text | `cstring` return: 60 ns / 914 ns / 57 µs / 898 µs | every other route within 1.01–1.47x from 1 KB up; `toArrayBuffer` + `TextDecoder` 3.1x at 16 B |

- For non-ASCII input from 64 KB up, take UTF-16 code units (napi `napi_get_value_string_utf16`); routes that produce UTF-8 (`encodeInto`, napi utf8) cost 6–11x there.
- A `cstring` return ends at the first NUL byte: text that can contain U+0000 must come back with a length: `new CString(p, 0, n)` (keeps U+0000; fastest pointer route at 1 KB and 64 KB, see Routes from the Bun FFI docs), `toArrayBuffer` + `TextDecoder`, or napi.

Text out, all routes in one process with interleaved rounds (`strout.ts`, best of 5 rounds, 3 processes; ns):

| Text | `new CString(p, 0, n)` | napi `latin1` | napi `utf8` | `cstring` return |
|---|---|---|---|---|
| ASCII 1 KB | 59–69 | 64–68 | 70–75 | 80–86 |
| ASCII 64 KB | 1702–1851 | 1393–1505 | 1705–1899 | 3337–3623 |
| mostly ASCII (`hello wörld `) 1 KB | 664–698 | — | 677–727 | 561–610 |
| mostly ASCII 64 KB | 36569–38453 | — | 36358–38362 | 34495–36265 |

Text in, distinct flat strings each converted once (`strin.ts`, 2 runs; ns, same-string figure in brackets):

| Text | `cstring` arg | `encodeInto` + `buffer` | napi `utf8` | napi `utf16` |
|---|---|---|---|---|
| ASCII 1 KB | 107–129 (80–89) | 95–102 (73–78) | 178–181 (137–143) | 155–168 (135–143) |
| mostly ASCII 1 KB | 307–339 (84–85) | 174–191 (145–146) | 315–338 (289–307) | 147–198 (132–136) |
| non-ASCII 1 KB | 272–276 (85) | 183–193 (153) | 316–330 (263–270) | 157 (94–95) |
| ASCII 64 KB | 5990–6424 (5297–5695) | 4851–5085 (4177–4668) | 8258–8784 (6908–7408) | 10266–10559 (8896–9282) |
| mostly ASCII 64 KB | 17879–18641 (5089–5105) | 10055–10234 (8619–8973) | 17994–19042 (16325–16875) | 8530–10276 (7784–8770) |
| non-ASCII 64 KB | 13255–13811 (4700–4979) | 7501–7544 (7135–7449) | 13062–13265 (12190–12786) | 4922–4958 (3973–4722) |

A new string built by concatenation (a rope, never flattened) cost more again: 64 KB mostly ASCII 107–110 µs as a `cstring` argument and 26 µs through `encodeInto` (2 runs).

## Bytes (`Uint8Array`; every typed array crosses the same way)

| Direction, size | Route and cost | Others |
|---|---|---|
| in, 1 KB | `buffer` + `buffer_length` (or + a `usize` length): 50 ns | `ptr` arg with `ptr(b)` 1.06–1.16x; napi `napi_get_typedarray_info` 1.8x |
| in, 1 MB | all routes 49–50 µs (Rust's sum dominates; no route copies) | |
| out, 1 KB | `toArrayBuffer(ptr, 0, len)` view 88 ns; napi `napi_create_buffer_copy` 90 ns | napi external ArrayBuffer 112 ns; `toArrayBuffer(…).slice()` copy 173 ns |
| out, 1 MB | `toArrayBuffer` view or napi external ArrayBuffer: 4.9–5.0 µs | napi buffer copy 18.6 µs; `.slice()` copy 24 µs |
| out, 1 KB, Rust fills and JS reads every byte | Rust writes into a reused JS buffer: 279 ns | new JS buffer 1.29x; lent view 1.38x; ownership with deallocator 1.53x; `.slice()` copy 1.86x |

## Many records of one shape (1000 × `{ id: f64, score: f64, ok: bool }`)

| Direction | Reference workload | Other workloads |
|---|---|---|
| in | one typed array per field, already held: 576 ns | columns filled from objects per call 2.8x; `#[repr(C)]` struct array filled per call 3.6x; JSON 450x |
| out | `#[repr(C)]` struct array, caller reads fields in place: 1.2 µs | read into JS objects 3.4x; JSON 53x; napi build creating a key string per property 140x (better napi styles: "Records out as JS objects") |

**@deprecated** The generic napi input walk (520x) checks only the result type and computes a different checksum. The in-place output sums fields. The other outputs construct objects. Compare only from the same producer state to the same requested answer.

Fill a struct array from JS with `DataView` setters at `i * size + offset` (24 bytes per record here: two `f64`, one `u8`, padding).

## Records out as JS objects (`objects/objects.ts`; Bun 1.4.5, macOS arm64)

> [!CAUTION]
> **@deprecated** `js_build:uni` slices non-ASCII text by byte offset. Keep this wrong-answer control out of rankings. Neither `js_tape` nor `retain.ts`’s `objectKey` handles arbitrary keys safely. Assignment to `__proto__` can lose an own key. Default UTF-8 decoding can remove a leading U+FEFF.

Rust holds N records; JS needs an array of N plain objects. `num3` = `{a, b, c}` numbers; `mix` adds `s`, 8 ASCII chars, unique per record; `rep` adds `s` from 16 distinct values. Rust holds the text in a table built once, as a real producer would. Every cell runs in a fresh process, up to 2000 rounds in 150 ms; the whole matrix ran twice, run 2 in reverse order. Each cell checks field sums, the key list and two strings (128 of 128 ok); a planted wrong key list printed `ok false` in both runs. Cells: ns per record, median/mean, run 1 ; run 2. The mean sat 1–3 ns above the median and never changed the ranking.

| shape:N | JSON via FFI | napi, key string per property | napi, `set_named_property` | napi, keys once + `set_property` | napi, keys once + `create_object_with_properties` | FFI typed arrays + JS loop (one decode + `slice`) |
|---|---|---|---|---|---|---|
| num3:10 | 95.8/105.9 ; 95.9/108.1 | 100.0/108.3 ; 100.0/108.1 | 66.7/73.0 ; 62.5/73.3 | 66.7/76.5 ; 66.7/79.4 | 58.3/65.4 ; 58.4/66.8 | 25.0/38.7 ; 25.0/40.2 |
| mix:10 | 116.7/137.5 ; 116.7/128.0 | 141.7/154.9 ; 141.7/158.9 | 91.7/102.7 ; 100.0/112.9 | 91.6/101.8 ; 91.7/106.5 | 83.3/91.5 ; 83.3/95.8 | 45.9/63.1 ; 45.8/60.8 |
| num3:1000 | 101.6/113.7 ; 105.3/108.3 | 91.2/94.7 ; 92.5/95.4 | 61.4/63.9 ; 60.5/63.3 | 57.1/59.9 ; 56.7/60.0 | 45.5/47.6 ; 46.3/48.8 | 3.8/5.4 ; 3.7/5.4 |
| mix:1000 | 149.0/154.0 ; 146.5/152.1 | 134.7/139.3 ; 129.9/138.7 | 89.1/92.8 ; 89.2/92.3 | 82.8/87.1 ; 80.5/83.1 | 68.0/71.2 ; 68.8/72.4 | 7.8/10.8 ; 7.9/11.0 |
| num3:100000 | 114.7/117.4 ; 113.0/114.8 | 94.5/96.4 ; 98.0/99.8 | 62.0/64.3 ; 62.3/64.6 | 58.1/61.1 ; 59.1/61.0 | 46.5/48.9 ; 47.8/52.1 | 3.9/5.7 ; 4.1/5.8 |
| mix:100000 | 171.8/179.7 ; 184.6/184.2 | 134.3/139.0 ; 138.7/141.2 | 90.9/91.4 ; 91.2/92.7 | 84.6/85.4 ; 88.2/89.8 | 71.7/74.2 ; 71.7/73.5 | 11.2/11.2 ; 10.8/11.0 |
| rep:1000 | 128.3/132.5 ; 124.5/129.7 | 134.2/137.7 ; 129.8/133.5 | 91.8/95.5 ; 89.6/92.1 | 85.0/88.7 ; 82.0/86.0 | 68.9/71.4 ; 68.1/71.6 | 7.5/10.7 ; 8.0/11.2 |
| rep:100000 | 135.5/136.8 ; 139.7/158.0 | 139.4/141.4 ; 142.0/144.5 | 92.5/93.3 ; 92.1/93.0 | 84.4/84.7 ; 85.0/86.5 | 67.5/69.7 ; 72.1/73.9 | 11.0/11.1 ; 11.3/11.3 |

Superseded tape build (flat-only walker, string offsets in bytes: right for this ASCII text only; the current tape follows in the next section). Generic tape (`js_tape`: per record a field count, then key index + type tag per field; raw `f64`s, string bytes + end offsets; keys sent once per call; JS walks it with computed keys, knowing no shape), against JSON through FFI and the shape-aware JS loop; separate build, cells interleaved, two runs, ns per record median (mean): num3:1000 tape 9.8 (12.6) ; 9.0 (11.7), JSON 99.8 (102.9) ; 103.6 (106.5), JS loop 3.7 (5.2) ; 4.0 (5.8); mix:1000 tape 13.1 (17.7) ; 13.5 (18.6), JSON 144.4 (148.4) ; 150.1 (154.7); num3:100000 tape 9.3 (11.0) ; 9.9 (11.5), JSON 113.8 (113.9) ; 113.1 (113.6); mix:100000 tape 16.1 (16.7) ; 15.4 (17.7), JSON 166.8 (170.6) ; 178.3 (178.8); rep:1000 tape 13.2 (18.0) ; 13.4 (18.5). All `ok true`. Not run: nested values, arrays, non-ASCII text, many distinct keys, JS → Rust.

Ways a JS loop turns the byte array into `s` (same runs and format; ASCII text only, so byte offsets were right here; non-ASCII rows in the next section):

| shape:N | one decode + `slice` (above) | `TextDecoder` per record | `Buffer#latin1Slice` per record | intern (decode each distinct value once, FNV-1a hash + byte compare) | strings only, no objects (one decode + `slice`) |
|---|---|---|---|---|---|
| mix:1000 | 7.8/10.8 ; 7.9/11.0 | 37.6/43.8 ; 36.3/42.5 | 20.9/23.8 ; 20.6/22.8 | 42.2/50.1 ; 41.3/48.4 | 5.5/7.7 ; 5.3/7.3 |
| mix:100000 | 11.2/11.2 ; 10.8/11.0 | 46.3/45.4 ; 47.8/46.1 | 24.6/26.3 ; 24.9/26.2 | 61.7/65.0 ; 62.8/64.1 | 5.1/6.5 ; 5.2/6.7 |
| rep:1000 | 7.5/10.7 ; 8.0/11.2 | 38.6/45.5 ; 37.6/44.6 | 21.3/24.3 ; 21.4/24.1 | 23.8/27.7 ; 24.5/28.6 | 5.2/7.4 ; 5.0/7.3 |
| rep:100000 | 11.0/11.1 ; 11.3/11.3 | 46.4/46.5 ; 47.7/46.2 | 25.4/27.0 ; 25.2/25.9 | 25.4/27.3 ; 25.2/26.9 | 5.2/6.5 ; 5.1/6.5 |

An earlier version of this probe ran Rust's `format!` for `s` inside every timed call (JSON, napi and the JS loop alike); its `mix` figures (JS loop 46–49, best napi 106–109, JSON 156–174 ns per record) measured that formatting, not the boundary. Its `num3` figures matched the run above. The JSON split below comes from that earlier build: its `num3` columns hold, its `mix` format column includes the old `format!`.

Superseded table (earlier build), kept for the `num3` cross-check, ns per record, run 1 / run 2:

| shape:N | JSON via FFI | napi, key string per property | napi, `set_named_property` | napi, keys once + `set_property` | napi, keys once + `create_object_with_properties` | FFI typed arrays + JS loop |
|---|---|---|---|---|---|---|
| num3:10 | 95.8/95.9 | 100/100 | 66.7/66.7 | 66.7/66.7 | 58.3/54.2 | 25/25 |
| mix:10 | 129.2/129.2 | 191.7/187.5 | 137.5/137.5 | 137.5/150 | 129.2/137.5 | 87.5/95.8 |
| num3:1000 | 101/97.5 | 91.8/93.7 | 61/61.3 | 53.6/55.8 | 44.8/45.7 | 3.7/4 |
| mix:1000 | 156.3/155.8 | 166.7/169.4 | 128.6/130.6 | 120.2/120.3 | 106.6/108.8 | 46.6/46.1 |
| num3:100000 | 112.4/112.1 | 93/93.2 | 62/62.3 | 56.2/56.4 | 45.3/45.1 | 4/4 |
| mix:100000 | 171.6/173.8 | 168.9/170.8 | 123.2/129.4 | 116.4/116.6 | 105.7/106.8 | 49/47.6 |

The JSON route split (two runs; "parse alone" re-parses one string already in JS, so no FFI and no Rust formatting): num3:1000 total 98.4–101.7, Rust `{}` formatting + `cstring` copy 72.2–73.4, parse alone 25.1–25.5; mix:1000 155.9 / 96.0 / 59.1–60.3; num3:100000 112.9–113.4 / 83.8–84.6 / 32.7–33.4; mix:100000 172.8–185.6 / 99.3–100.7 / 67.9–71.0.

Not run (nested, varied and non-ASCII records: next section): shapes with many keys, a faster Rust float formatter (`ryu`), Node, Linux. The N = 10 cells are dominated by per-call cost; the timer resolution makes their figures coarse (multiples of about 4 ns per record).

### Non-ASCII text, varied and nested shapes, memory (`objects/objects.ts`, current build; Bun 1.4.5, macOS arm64)

New shapes: `uni` = `{a, b, c, s}` with `s` = "ñ" + 7 digits + "日😀" (2-, 3- and 4-byte UTF-8; the last is a surrogate pair in JS), unique per record; `het` = three numbers under one of 8 key sets (a..h) chosen by record, in set-specific order, so consecutive records differ in shape; `nest` = `{a, b: {c, d: [three numbers]}, s}` with ASCII `s`. The tape is the generic layout in `lib.rs` `tape_out` (tags for number, string, object, array; key names decoded with the text, once per call; string offsets in UTF-16 units); its walker handles nesting, which costs 3–5 ns per record on flat records (cause not isolated) against the flat-only walker above (`num3:100000` 13.1–14.1 against 9.3–9.9). Same method as above (fresh process per cell, two runs, run 2 reversed); each cell compares its whole output with a JS reference (`JSON.stringify` of both); 172 of 172 expected-correct cells `ok true`; the planted wrong reference and the byte-offset slice of `uni` text printed `ok false` in both runs (marked WRONG). Cells: ns per record median/mean, run 1 ; run 2; at N = 100 000, live bytes per record held while the caller keeps the whole result (JSC `heapStats` heap size + reported extra memory after a full collection; the same in both runs; reads 56 B for a plain 3-number object in a fresh or churned heap). Study wall time 21.7 s. JSON's run-to-run spread reached 29% (`mix:100000` 166.4 against 214.6) without changing any ranking.

| shape:N | JSON via FFI | napi, keys once + `create_object_with_properties` | generic tape | JS loop, shape known, byte offsets | JS loop, nested shape known |
|---|---|---|---|---|---|
| num3:10 | 100.0/111.4 ; 100.0/109.3 | 58.4/69.7 ; 58.3/63.5 | 50.0/78.6 ; 54.1/79.4 | 25.0/38.1 ; 29.2/48.1 | - |
| num3:1000 | 101.7/105.0 ; 102.3/105.8 | 45.0/46.9 ; 46.1/48.2 | 12.4/14.9 ; 12.0/14.4 | 3.9/5.4 ; 4.0/5.6 | - |
| num3:100000 | 116.8/117.0 ; 117.3/117.5 (72 B) | 46.8/48.7 ; 47.4/48.3 (72 B) | 13.1/14.5 ; 14.1/15.3 (72 B) | 3.9/4.9 ; 4.0/4.9 (56 B) | - |
| mix:10 | 120.8/136.0 ; 116.6/141.3 | 79.2/89.8 ; 79.2/91.9 | 62.5/92.1 ; 62.5/92.0 | 45.8/59.8 ; 45.8/58.1 | - |
| mix:1000 | 147.5/152.3 ; 146.8/151.3 | 66.1/69.1 ; 68.8/72.0 | 21.6/25.2 ; 21.8/25.4 | 7.5/10.6 ; 7.8/11.1 | - |
| mix:100000 | 166.4/170.6 ; 214.6/210.8 (104 B) | 69.7/70.9 ; 71.3/73.2 (104 B) | 24.0/25.8 ; 21.9/23.7 (120 B) | 7.9/9.6 ; 8.1/9.5 (104 B) | - |
| rep:1000 | 124.9/129.8 ; 125.8/129.9 | 69.6/73.3 ; 70.7/75.0 | 21.9/25.9 ; 22.5/26.5 | 7.7/11.0 ; 8.0/11.3 | - |
| rep:100000 | 138.1/139.4 ; 139.3/139.2 (72 B) | 74.5/75.0 ; 68.3/69.7 (104 B) | 22.1/23.6 ; 22.1/23.8 (120 B) | 8.3/10.0 ; 8.0/9.7 (104 B) | - |
| uni:10 | 154.2/174.6 ; 158.4/177.2 | 95.8/107.0 ; 95.8/107.8 | 75.0/101.2 ; 66.7/99.6 | 54.2/69.6 WRONG ; 54.2/78.2 WRONG | - |
| uni:1000 | 169.1/174.1 ; 171.5/177.8 | 80.4/83.0 ; 80.8/85.3 | 30.7/34.6 ; 31.5/36.0 | 16.0/18.9 WRONG ; 16.1/19.8 WRONG | - |
| uni:100000 | 198.4/197.4 ; 222.4/220.9 (132 B) | 78.9/81.1 ; 86.5/86.2 (132 B) | 31.9/33.6 ; 32.2/33.9 (148 B) | 16.8/18.1 WRONG ; 16.9/18.3 WRONG (122 B) | - |
| het:10 | 104.2/116.1 ; 112.5/120.5 | 66.7/74.9 ; 66.7/75.1 | 62.5/79.8 ; 62.5/75.9 | - | - |
| het:1000 | 102.7/105.6 ; 104.5/108.6 | 48.7/51.1 ; 49.0/52.2 | 13.1/15.7 ; 13.8/16.4 | - | - |
| het:100000 | 115.5/114.9 ; 116.4/117.0 (72 B) | 50.3/52.9 ; 49.4/52.1 (72 B) | 14.5/15.7 ; 15.1/16.9 (72 B) | - | - |
| nest:10 | 170.9/187.2 ; 175.0/189.6 | 145.8/155.4 ; 141.6/156.5 | 75.0/129.2 ; 75.0/126.6 | - | 66.7/69.8 ; 70.9/95.6 |
| nest:1000 | 204.5/211.1 ; 212.4/221.0 | 123.2/128.9 ; 126.7/134.6 | 35.9/42.4 ; 35.9/43.1 | - | 12.7/18.4 ; 12.2/18.0 |
| nest:100000 | 251.3/257.2 ; 263.2/284.2 (216 B) | 129.4/134.9 ; 130.5/133.4 (216 B) | 36.0/39.3 ; 35.3/38.0 (232 B) | - | 13.7/16.6 ; 13.9/17.2 (184 B) |

Ways to make `s`, correct and not (same runs and format):

| shape:N | one decode + `slice`, byte offsets | one decode + `slice`, UTF-16 offsets from Rust | UTF-16 from Rust, one decode + `slice` | byte offsets, JS counts units when the decode is shorter | `Buffer#utf8Slice` per record | `Buffer#latin1Slice` per record | `TextDecoder` per record |
|---|---|---|---|---|---|---|---|
| mix:1000 | 7.5/10.6 ; 7.8/11.1 | 9.2/12.3 ; 9.7/13.1 | 16.0/19.6 ; 17.2/20.6 | 8.1/11.6 ; 7.6/11.3 | 26.0/30.1 ; 25.5/28.5 | 21.5/24.1 ; 20.2/23.0 | 36.8/44.3 ; 37.2/43.6 |
| mix:100000 | 7.9/9.6 ; 8.1/9.5 (104 B) | 10.2/11.6 ; 10.0/11.5 (104 B) | 18.5/19.4 ; 17.5/18.4 (120 B) | 8.2/9.7 ; 8.3/10.1 (104 B) | 27.3/28.9 ; 27.9/30.3 (88 B) | 23.3/24.6 ; 24.1/25.8 (88 B) | 42.8/43.9 ; 40.5/44.5 (88 B) |
| uni:1000 | 16.0/18.9 WRONG ; 16.1/19.8 WRONG | 19.0/22.3 ; 19.3/23.0 | 23.3/27.2 ; 23.1/26.9 | 26.7/30.9 ; 26.5/30.7 | 46.0/49.9 ; 45.7/48.8 | - | 56.6/63.6 ; 58.3/65.2 |
| uni:100000 | 16.8/18.1 WRONG ; 16.9/18.3 WRONG (122 B) | 20.1/22.1 ; 19.8/20.6 (132 B) | 22.2/23.7 ; 22.9/24.2 (132 B) | 27.4/29.0 ; 27.3/28.4 (132 B) | 47.4/48.2 ; 46.7/48.0 (116 B) | - | 60.5/63.9 ; 59.1/61.9 (116 B) |

Byte offsets are right only while every byte decodes to one JS unit: for any other text, `slice` cuts wrong strings (a probe slicing "café" by byte offsets returned "café日"). For valid UTF-8 decoded without dropping leading U+FEFF, Rust counts UTF-16 units per string while copying (one per lead byte, two for a 4-byte lead), costing 1.7–2.3 ns per record on ASCII (`mix`, against byte offsets). A JS-side check (decoded length equals byte length only when every byte became one unit) keeps ASCII at byte-offset speed and costs 26.5–27.4 ns per record on `uni`; when Rust can count, counting there is faster for non-ASCII text (19.0–20.1).

A string made by `slice` keeps its whole parent text alive (`objects/retain.ts`: one kept 8-character slice from each of 20 parents of 8M characters grew allocator memory 13, 67, 136 MB after 1, 10, 20 kept; using the slice as an object key, or decoding its UTF-8 again, kept it at 5–6 MB; `concat("")` and `toWellFormed()` did not detach it). A slice also costs 16 B more per record live than a separately decoded string (104 against 88 B for `mix`, 132 against 116 B for `uni`). `JSON.parse` held repeated short values at 72 B per record (`rep`), the same as numbers only: it shared the 16 distinct strings; every other route made one string per record (104 B).

## Native APIs Bun exports, and calling a libuv stub

libuv crash stub (cells `uv:ok`, `uv:stub` in `design/design.ts`, exports `uvok`, `uvstub` in `design/src/lib.rs`, called through `bun:ffi` after a `process.dlopen` of the same file; Bun 1.4.5, two runs, same result; the second also printed `panic(main thread): unsupported uv function: uv_loop_alive`): `uv_hrtime` returned a positive time; `uv_loop_alive(uv_default_loop())` inside a JS `try` printed Bun's crash report ("Bun encountered a crash when running a NAPI module that tried to call the uv_loop_alive libuv function", issue 18546, features `process_dlopen unsupported_uv_function`) and exited 134; the JS line after the call never ran.

Linux exports (official `bun-linux-aarch64.zip` for 1.4.5, read with macOS `nm -D --defined-only` on the ELF file, version suffixes such as `@@BUN_1.2` stripped): the same 161 napi/node_api and 316 libuv names as macOS; C++ 208 against macOS 204, where four functions differ only in mangling (`long` vs `long long`, `std::` vs `std::__1`) and Linux adds constructor variants (`HandleScope`, `EscapableHandleScopeBase`, `HeapObjectStatistics`), `Object::GetAlignedPointerFromInternalField` and `Function::NewInstance(Local<Context>)`, while macOS alone exports `JSC::CallFrame::describeFrame`. Linux x64 and musl builds not read.

Exports Bun 1.4.5 offers native code (`dyld_info -exports` on the binary; generate the classification with `bench/exports/gen.ts` as below): `napi_*` and `node_api_*` (161, including `node_api_create_object_with_properties` and `node_api_create_property_key_latin1/utf8/utf16`), libuv (316), a V8 API shim (`v8::Object::New(Isolate*)`, `Object::Set`, `Array::New(Isolate*, Local<Value>*, size_t)`, no batch object constructor), and from JavaScriptCore only `JSC::CallFrame::describeFrame`. `nm -gU` printed one symbol for the same binary: read exports with `dyld_info`.

## Whole real documents out (`trees/trees.ts`; Bun 1.4.5, macOS arm64)

> [!CAUTION]
> **@deprecated** `walk` as a general decoder. Both `tape` and `tape_atom` lose own `__proto__` properties and leading U+FEFF in key or value pools. The same decoder serves `tape_text`, `tape_sonic` and `walk_only` (see `bench/trees/trees.ts`, read 2026-12-12). Counterexamples on those routes (not run). Timings cover the listed documents only. No ranking for a corrected walker.

Rust holds one whole real-world document (simdjson's example set: deep and wide, many distinct and integer-like keys, number-heavy, string-heavy, non-ASCII), parsed once into `serde_json::Value` with document key order; JS needs the same value. Routes: `json_tree` Rust serialises its tree per call, `cstring` return, `JSON.parse`; `json_text` Rust hands over JSON text it already holds, same path without serialising; `parse_only` `JSON.parse` of the text already in JS (no boundary; the floor of any JSON route); `napi` builds the value (each distinct key once per call, `node_api_create_object_with_properties` per object, `napi_create_string_utf8`); `tape` the generic tape (`trees/src/lib.rs` `tape_out`: u32 ops, tags for number, string, object, array, true, false, null; key names in their own text, once per call; string offsets in UTF-16 units) walked by JS with key strings cut by `slice`; `tape_atom` the same with each key made a property-key string once per call (`Object.keys({[k]: 0})[0]`; one object holding all keys reorders integer-like keys and returned wrong values on `citm_catalog` and `gsoc-2018`). Fresh process per cell, two runs (run 2 reversed), 5–500 rounds in 300 ms; each cell compares `JSON.stringify` of its result with that of `JSON.parse` of the file: 132 of 132 `ok true`, a planted missing member `ok false` in both runs. Cells: µs per document, median run 1 ; run 2, then live KB the result holds (JSC `heapStats` heap + extra memory after a full collection, run 2). Study wall time 33.9 s.

| document (text KB) | json_tree | json_text | parse_only | napi | tape | tape_atom |
|---|---|---|---|---|---|---|
| twitter (617) | 607 ; 612 (628 KB) | 420 ; 431 (629 KB) | 357 ; 358 (629 KB) | 670 ; 674 (732 KB) | 486 ; 489 (967 KB) | 360 ; 360 (968 KB) |
| citm_catalog (1687) | 798 ; 847 (1452 KB) | 977 ; 984 (1451 KB) | 854 ; 863 (1452 KB) | 1225 ; 1294 (1456 KB) | 690 ; 730 (1493 KB) | 861 ; 882 (1494 KB) |
| canada (2198) | 4243 ; 4400 (3082 KB) | 2347 ; 2336 (3082 KB) | 2229 ; 2192 (3082 KB) | 2685 ; 2660 (3082 KB) | 1491 ; 1753 (3082 KB) | 2021 ; 1921 (3082 KB) |
| github_events (64) | 67 ; 66 (187 KB) | 44 ; 43 (187 KB) | 38 ; 40 (187 KB) | 65 ; 64 (131 KB) | 55 ; 54 (217 KB) | 49 ; 50 (218 KB) |
| gsoc-2018 (3250) | 3252 ; 3166 (10830 KB) | 1385 ; 1405 (6922 KB) | 1227 ; 1221 (6921 KB) | 1693 ; 1730 (7359 KB) | 1224 ; 1258 (11703 KB) | 1680 ; 1575 (11703 KB) |
| marine_ik (2914) | 6416 ; 6513 (3286 KB) | 3131 ; 3075 (3286 KB) | 2898 ; 2961 (3286 KB) | 4030 ; 4048 (3287 KB) | 2790 ; 2914 (3289 KB) | 2370 ; 2536 (3290 KB) |
| mesh (707) | 1428 ; 1487 (713 KB) | 714 ; 715 (713 KB) | 675 ; 685 (713 KB) | 716 ; 720 (713 KB) | 532 ; 557 (713 KB) | 541 ; 549 (712 KB) |
| instruments (215) | 146 ; 150 (113 KB) | 154 ; 156 (113 KB) | 140 ; 141 (113 KB) | 224 ; 230 (116 KB) | 187 ; 187 (118 KB) | 130 ; 131 (119 KB) |
| random (499) | 1003 ; 1011 (808 KB) | 673 ; 689 (808 KB) | 568 ; 553 (808 KB) | 1014 ; 988 (1055 KB) | 605 ; 618 (1521 KB) | 581 ; 589 (1523 KB) |
| update-center (521) | 1050 ; 1014 (1618 KB) | 656 ; 653 (1618 KB) | 601 ; 604 (1618 KB) | 883 ; 902 (1217 KB) | 660 ; 671 (2044 KB) | 549 ; 557 (2044 KB) |
| numbers (147) | 279 ; 288 (78 KB) | 115 ; 123 (78 KB) | 109 ; 112 (78 KB) | 77 ; 82 (78 KB) | 65 ; 66 (78 KB) | 64 ; 65 (78 KB) |

Ratios (the slower run against the faster, so each range spans both runs), best tape variant per document against each route: against `json_tree` 1.09–4.50x faster (`citm_catalog` 1.09–1.23, `twitter` 1.69–1.70, number-heavy `canada`, `marine_ik`, `mesh` 2.42–2.95, `numbers` 4.29–4.50); against `json_text` 0.86–1.92x (`github_events`, 64 KB, is the one document where JSON text is faster: 0.86–0.90; every tape cell walks a tree parsed before timing, so this ratio holds only for a producer holding both tree and text: one holding only text parses first: next table); against `parse_only` 0.76–1.75x (string-heavy `twitter`, `gsoc-2018`, `random` 0.94–1.00); against `napi` 1.18–1.88x. Neither tape variant won everywhere: substring keys won on `citm_catalog`, `canada` and `gsoc-2018`, atomised keys on the other eight; the cause is not isolated, and picking the better variant per document flatters the tape. Live memory: equal to JSON's on number-heavy documents, 1.54–1.88x JSON's on string-heavy ones (`twitter` 1.54, `gsoc-2018` 1.69, `random` 1.88): every string is a `slice` of one decoded text, while `JSON.parse` makes separate strings. Per-string decoding in the tape (no pinning, separate strings) is not run.

Producer holding only JSON text (same method; `ROUTES=json_text,tape_atom,tape_text,walk_only,rs_parse,rs_scan`; 132 of 132 `ok true`, plant `ok false` in both runs; wall time 32.9 s). `tape_text` = Rust parses the text to a `serde_json::Value`, then writes the tape, JS walks it; `rs_parse` = that parse alone; `rs_scan` = `serde_json` parse into `IgnoredAny` (every byte scanned, every number parsed, nothing allocated); `walk_only` = the JS walk alone over a tape filled once in setup. `rs_scan + walk_only` bounds a parser that writes the tape with no tree, before counting its tape writes. µs per document, min–max over the two runs:


| doc | json_text | tape_text | rs_parse | rs_scan | walk_only | bound=scan+walk | bound/json_text |
|---|---|---|---|---|---|---|---|
| twitter | 425-431 | 1442-1462 | 1039-1079 | 284-287 | 157-158 | 441-445 | 1.02-1.05 |
| citm_catalog | 964-1010 | 3263-3312 | 2365-2432 | 792-797 | 499-521 | 1291-1318 | 1.28-1.37 |
| canada | 2267-2340 | 7783-7967 | 5860-5913 | 1101-1101 | 710-1066 | 1811-2167 | 0.77-0.96 |
| github_events | 42-44 | 146-148 | 95-96 | 26-26 | 20-20 | 46-46 | 1.05-1.10 |
| gsoc-2018 | 1363-1412 | 3754-3930 | 2000-2052 | 692-700 | 847-858 | 1539-1558 | 1.09-1.14 |
| marine_ik | 2996-3040 | 9796-10124 | 7339-7410 | 2280-2282 | 1080-1086 | 3360-3368 | 1.11-1.12 |
| mesh | 700-707 | 1885-2006 | 1373-1383 | 449-450 | 294-295 | 743-745 | 1.05-1.06 |
| instruments | 151-152 | 597-609 | 472-472 | 127-130 | 47-48 | 174-178 | 1.14-1.18 |
| random | 656-665 | 2082-2211 | 1515-1522 | 402-404 | 260-264 | 662-668 | 1.00-1.02 |
| update-center | 636-636 | 1893-1982 | 1318-1363 | 322-323 | 215-237 | 537-560 | 0.84-0.88 |
| numbers | 118-119 | 273-274 | 206-208 | 77-80 | 33-34 | 110-114 | 0.92-0.97 |

`tape_text` against `json_text`: 2.29–4.03x slower on every document. The bound beat `json_text` on `canada` (0.77–0.96), `update-center` (0.84–0.88) and `numbers` (0.92–0.97) and lost on the other eight. `walk_only` on `canada` moved 710 to 1066 between runs.

The same with sonic-rs 0.5 (SIMD parse, arena tree; `ROUTES=json_text,tape_sonic,rs_sonic,walk_only`; 88 of 88 `ok true`, plant `ok false` in both runs; wall time 19.8 s). `tape_sonic` = sonic-rs parse, then the same tape writer, then the JS walk; `rs_sonic` = the parse alone. µs per document, min–max over the two runs:

| doc | json_text | tape_sonic | rs_sonic | walk_only | tape_sonic/json_text |
|---|---|---|---|---|---|
| twitter | 421-441 | 640-641 | 212-214 | 156-161 | 1.45-1.52 |
| citm_catalog | 964-984 | 1499-1514 | 487-494 | 505-507 | 1.52-1.57 |
| canada | 2302-2310 | 2951-3298 | 1290-1291 | 694-1073 | 1.28-1.43 |
| github_events | 43-43 | 73-73 | 18-18 | 20-21 | 1.70-1.70 |
| gsoc-2018 | 1361-1409 | 2166-2188 | 467-467 | 863-864 | 1.54-1.61 |
| marine_ik | 2940-3015 | 5066-5198 | 2056-2074 | 1064-1068 | 1.68-1.77 |
| mesh | 698-714 | 1162-1206 | 478-483 | 295-301 | 1.63-1.73 |
| instruments | 152-154 | 245-246 | 82-84 | 48-49 | 1.59-1.62 |
| random | 654-665 | 839-849 | 162-165 | 257-261 | 1.26-1.30 |
| update-center | 636-644 | 761-777 | 145-146 | 221-224 | 1.18-1.22 |
| numbers | 115-120 | 157-160 | 73-73 | 32-33 | 1.31-1.39 |

`tape_sonic` against `json_text`: 1.18–1.77x slower on every document. `rs_sonic + walk_only` (a tape writer costing nothing) against `json_text`: faster in both runs on 7 of 11 (`update-center` 0.57–0.58, `random` 0.63–0.65, `twitter` 0.83–0.89 the largest gains), slower on `citm_catalog`, `marine_ik`, `mesh`, mixed on `canada`. The gap between the two (on `twitter` 640 against 369) is the Rust tape writer: key hash lookups, a copy and a UTF-16 unit count per string.

## Reading a fixed-shape struct back

| Route | Cost (one call + 8 field reads) |
|---|---|
| `Float64Array` + `Uint8Array` views over one reused buffer | 1 ns |
| `DataView` getters over the same buffer | 2 ns |
| `ptr` arg + `read.f64` / `read.u8` | 33 ns |

`read.*` is for a pointer you do not hold as a typed array; over a buffer you own, views or `DataView` are 15–30x faster.

## Callbacks

- A `JSCallback` called from Rust on the JS thread costs 21.6 ns per call (1000 calls per FFI call); passing `cb.ptr` instead of `cb` changes nothing measurable.

## What survives each route

| Value | JSON text | napi |
|---|---|---|
| `NaN`, `Infinity` | become `null` | kept |
| `-0` | becomes `0` | kept |
| `undefined` in an object | key dropped | kept |
| `BigInt` | `JSON.stringify` throws | kept |
| `Date` | ISO string | kept (the same object) |
| `Map` | `{}` | kept |
| typed array inside an object | `{"0":…,"1":…}` | kept |
| lone surrogate (`"a\ud800b"`) | escaped as `\ud800`; `serde_json` rejects the text | kept as a JS value; napi utf8 gives Rust `U+FFFD`, napi utf16 gives the raw `0xD800` unit |

`TextEncoder` and a `cstring` argument also turn a lone surrogate into `U+FFFD`.

## Batching

Batching tiny objects into one call saves little: per object, 724 ns alone against 668 ns inside a 1000-object array (JS → Rust), 226 ns against 186 ns (Rust → JS). The time goes into serialising or walking the value, not the call: a plain `dlopen` call costs 1–2 ns and a napi module call 21 ns (Scalars).

## Routes that did not lead on the tested shapes

- **`JSCallback` once per node** (Rust calls JS to build the value): 2–42x slower than the best route, except on the two long strings, where it ties napi.
- **A hand-written tagged binary format** with a `DataView` encoder or decoder in JS: ties JSON at best (tiny object, 1000 records in); beats JSON only on number arrays, where typed arrays are 7.5–23x faster still.

## Async completion routes

> **@deprecated** as storage or cancellation patterns. In `bench/async/src/lib.rs`, `submit_bulk`, `m_bulk` and the byte-output branch of `m_strings` send addresses to another thread. The numeric napi path takes its count from the input without checking output capacity. A reference does not prevent transfer, resizing or concurrent writes. The bulk cancellation flag is global. Treat the results as costs for those exact setups only. The same lifetime restriction applies to `bench/design/src/lib.rs`’s `run`.

Bun unless marked. Compare like delivery contracts. These timings omit the cost of choosing a route and recovering from failure.

| Route | Latency p50 (parked worker) | Per job, 100 000 in flight | Scope or trade-off |
|---|---|---|---|
| bulk over napi: input and output arrays, one threadsafe function per batch | Bun 1.1–5.8 µs, Node 3.1–3.7 µs | 0.5–1.13 ns | grouped jobs, amortized per job |
| bulk over `dlopen`, threadsafe `JSCallback` per batch | 1.1–1.5 µs | 0.5–1.6 ns | `--no-addons` |
| threadsafe `JSCallback` doorbell + `dlopen` drain | 7.2 µs (1.0–2.3 µs spin-then-park) | 158 ns | Bun: one promise per job |
| napi threadsafe function doorbell + `dlopen` drain | 7.2 µs | 157 ns | similar to the row above, needs napi |
| napi threadsafe function, one promise per job | 7.3 µs (Node 5.0 µs) | 187 ns (Node 393 ns) | each job needs its own promise and its result is a string (Node 540–567 ns against 673–722 ns through the doorbell) |
| napi threadsafe function doorbell + napi drain | 7.4 µs (Node 4.7 µs) | 221 ns (Node 335–416 ns) | Node: numbers and objects (objects 441–465 ns against 639–654 ns through a promise per job) |
| napi `async_work`, one promise per job | 8.3 µs (Node 5.6 µs) | 866 ns (Node 1418 ns) | when the library has no worker thread of its own: it runs on the runtime's thread pool, at 3.6–4.6x the per-job cost of a threadsafe function promise |
| polling with `setImmediate` + drain | 2.2 µs (Node 14.7 µs) | 160 ns | it keeps the event loop busy while jobs are pending (CPU not measured), for latency no better than spin-then-park (2.2 against 1.0–2.3 µs) |
| pipe doorbell (Rust writes a byte; Bun `Bun.file(fd).stream()`, Node `net.Socket({ fd })`) + drain | 18 µs (Node 8.4 µs) | 159 ns | higher latency than the threadsafe callback in Bun and threadsafe function in Node |
| waiter `Worker` blocked in an FFI wait, `Atomics.notify` → main `Atomics.waitAsync` + drain | 9.0 µs | 158 ns | extra worker hop |
| `Worker` that makes the synchronous call and `postMessage`s back | 9.0 µs | 450 ns | can wrap a synchronous interface |

One persistent Rust worker thread; JS submits `(id, x)` with a synchronous call, the worker returns `x + 1`, JS resolves one promise per job. `lat`: 2000 sequential awaited jobs (after 200 warm-up), p50/p99 per job. `thr`: 100 000 jobs in flight, wall time per job. `stress`: 1 000 000 jobs in waves of 100 000, each result checked; RSS growth over the run (in-flight bookkeeping, not a leak test). Three fresh processes per cell (median shown), one for stress. Every cell: 0 wrong, 0 duplicate, 0 left pending.

| Route | Bun lat p50 / p99 | Bun thr | Bun stress | Node lat p50 / p99 | Node thr | Node stress |
|---|---|---|---|---|---|---|
| threadsafe `JSCallback` per job | 7.17 / 13.9 µs | 368 ns | 361 ns | — | — | — |
| threadsafe `JSCallback` doorbell + `dlopen` drain | 7.21 / 13.7 µs | 158 ns | 136 ns | — | — | — |
| same, worker spins forever | 1.00 / 5.2 µs | 170 ns | 145 ns | — | — | — |
| napi tsfn, promise per job | 7.33 / 16.8 µs | 187 ns | 181 ns | 4.96 / 16.1 µs | 393 ns | 318 ns |
| napi tsfn doorbell + `dlopen` drain | 7.17 / 15.3 µs | 157 ns | 133 ns | — | — | — |
| napi tsfn doorbell + napi drain | 7.42 / 17.9 µs | 221 ns | 212 ns | 4.71 / 15.7 µs | 335 ns | 309 ns |
| napi `async_work`, promise per job | 8.25 / 17.0 µs | 866 ns | 859 ns | 5.62 / 18.7 µs | 1418 ns | 1426 ns |
| pipe doorbell + `dlopen` drain | 18.0 / 33.8 µs | 159 ns | 140 ns | — | — | — |
| pipe doorbell + napi drain | 18.7 / 31.4 µs | 220 ns | 201 ns | 8.38 / 23.2 µs | 347 ns | 310 ns |
| `setImmediate` polling + `dlopen` drain | 2.21 / 9.96 µs | 160 ns | 134 ns | — | — | — |
| `setImmediate` polling + napi drain | 2.21 / 10.3 µs | 250 ns | 218 ns | 14.7 / 33.6 µs | 384 ns | 316 ns |
| waiter `Worker` (blocking FFI wait, `Atomics.notify`) + `waitAsync` + drain | 8.96 / 17.8 µs | 158 ns | 132 ns | — | — | — |
| `Worker` makes the call, `postMessage` | 9.04 / 14.2 µs | 450 ns | 437 ns | — | — | — |

- Submitting 1000 jobs per `dlopen` call (`batch`) instead of one: 179–191 ns per job on every drain route, against 157–160 ns: no gain.
- Floors: Rust thread → Rust thread round trip through `std::sync::mpsc` 4.2 µs (park and wake); one `setImmediate` yield in Bun 332 ns.
- Spin-then-park worker on the per-job doorbell route (one run each): spin 10 µs → 1.5 / 13.9 µs, 167 ns; 50 µs → 1.0 / 5.0 µs, 154 ns; 200 µs → 1.0 / 5.5 µs, 146 ns. CPU in the idle second after the last job: parked 2 ms, spin 50 µs then park 2 ms, spin forever 1004 ms.

Bulk route (`bulk.ts`): 1 000 000 inputs in one `Float64Array`, Rust writes `x + 1` into a JS-owned output array and rings one threadsafe `JSCallback` per batch; spin-then-park worker. Three fresh processes each, all 1 000 000 results checked, 0 wrong: batch 1000 → 1.16, 1.59, 1.15 ns per job; batch 100 000 → 0.59, 0.53, 0.56 ns; batch of one, 2000 sequential → p50 1.50, 1.17, 1.08 µs, p99 11.1, 11.3, 6.0 µs.

Bulk route over napi (`bulkn.ts`: `bulk(xs, out, tag)`, both arrays held by `napi_create_reference` until a napi threadsafe function releases them and calls `bell(tag)`), three fresh processes each, 0 wrong: Node batch 1 p50/p99 3.71/14.3, 3.33/16.5, 3.08/12.7 µs; batch 1000 0.94, 0.83, 0.76 ns per job; batch 100 000 0.51, 0.52, 0.49 ns. Bun batch 1 1.13/5.63, 5.75/14.4, 1.58/15.3 µs; batch 1000 0.92, 0.73, 0.95 ns; batch 100 000 0.55, 0.53, 0.48 ns.

Bun, batch 1000, `dlopen` bulk and napi bulk alternating in fresh processes (five pairs): 1.29/0.65, 1.09/0.69, 1.28/0.75, 1.36/0.76, 1.15/0.87 ns per job; napi faster in 5 of 5. A sixth napi run outside the pairs: 1.13 ns. The two differ in the doorbell (threadsafe `JSCallback` against napi threadsafe function) and in how the arrays are passed (`ptr()` against `napi_get_typedarray_info`); which one costs the difference is not isolated.

String results in bulk (`s.ts`, napi; 100 batches × 1000 strings of 1 KB, three fresh processes each, every string checked): completion builds a JS string array with `napi_create_string_latin1` — Bun 106.8, 107.7, 107.4; Node 210.9, 237.4, 245.7 ns per string. Rust writes bytes + end offsets into JS-owned arrays, JS decodes each with `TextDecoder("latin1")` — Bun 159.1, 154.5, 160.9; Node 203.1, 211.5, 214.0. Same, nothing decoded — Bun 65.9, 65.7, 64.7; Node 63.9, 59.9, 61.4.

Cancellation (`s.ts`, `CASE=cancel`): one 10 000 000-job napi bulk batch, `cancel(1)` right after submit, flag checked every 1024 jobs. Bun: 1 completion, 0 done (3 of 3). Node: 1 completion, done 0, 1024, 0. Finished prefix correct and the first unfinished slot untouched in all six.

`Worker.terminate()` 20 ms after a worker submitted a napi bulk batch that sleeps 200 ms before writing (`ASYNCX_BULK_SLEEP_MS=200`): exit 0, 10 of 10, Bun and Node.

> [!WARNING]
> Keeping a JS reference proves neither fixed storage nor exclusive use. Reading `.buffer` changed live views' addresses on the same Bun version. The GC experiment below does not authorize asynchronous writes.

`ptr()` stability (`pin.ts`): a typed array of 8 B, 64 B, 1 KB and 1 MB, pointer taken once, then 50 × (2000 allocations of the same size + `Bun.gc(true)`): `ptr()` returned the same address and Rust read JS's later writes through the old pointer, every size, 3 of 3 runs.

Spin 50 µs then park, three more runs of the per-job doorbell route: lat p50/p99 1.08/7.29, 2.33/12.08, 1.04/8.63 µs; thr 193, 202, 203 ns.

Node, napi tsfn doorbell + napi drain against a promise per job (`thr`, three runs; the drain decodes strings from an external view of Rust's bytes): number 400/374/416 against 374/381/378 ns; 1 KB string 673/722/698 against 567/557/540 ns; object 465/460/441 against 654/653/639 ns.

Per job by result kind, `thr`, three runs, median [all three]:

| Route | number | 1 KB string | object `{a,b,c}` |
|---|---|---|---|
| Bun threadsafe `JSCallback` doorbell + drain | 150 [148,150,151] | 406 [406,406,411] | 173 [169,173,226] |
| Bun threadsafe `JSCallback` per job | 352 [342,352,354] | 511 [506,511,520] | 363 [363,363,370] |
| Bun napi tsfn, promise per job | 188 [186,188,198] | 304 [300,304,306] | 250 [243,250,250] |
| Bun napi `async_work` | 881 [855,881,885] | 999 [909,999,1005] | 869 [869,869,921] |
| Bun `Worker` + `postMessage` | 422 [400,422,422] | 687 [685,687,696] | 434 [421,434,437] |
| Node napi tsfn, promise per job | 354 [347,354,358] | 505 [498,505,507] | 616 [608,616,620] |
| Node napi `async_work` | 1364 [1327,1364,1393] | 1517 [1490,1517,1520] | 1653 [1634,1653,1668] |

Number-only routes build the string by `TextDecoder("latin1")` over a view of Rust's bytes and the object in JS; napi routes build both with napi on the JS thread.

## Lifetime and corner cases (raw outcomes)

| Probe | Outcome |
|---|---|
| Node, unreferenced napi tsfn, job pending, nothing else alive | process exits; result lost |
| Node, referenced tsfn; Node `async_work` | process waits; result delivered |
| Bun, the same three plus threadsafe `JSCallback` | delivered; the job takes microseconds, so this cannot show whether Bun waits for a slow one |
| plain `JSCallback` called from a Rust thread | hang, 10 of 10 (`timeout` exit 124) |
| `Worker.terminate()` during a threadsafe `JSCallback` flood | SIGSEGV, 10 of 10 (exit 139) |
| `close()` during flood; dropped `JSCallback` after GC; `process.exit()` during flood; napi env used on a Rust thread | exit 0, 10 of 10 each |
| 1 MB JS buffer held by Rust, JS drops it, 20 × (allocate 1 MB + `Bun.gc(true)`) | Rust's byte sum 1 048 576 → 7 339 976 (memory reused) |
| 64 KB buffer transferred with `structuredClone` while held | old view length 0; Rust still reads all 64 KB |
| uncaught Rust panic in an exported function | abort, exit 134, Bun crash report |
| `catch_unwind` around the panic | returns the error value |
| JS throws in a synchronous callback (1-iteration loop) | `Error: boom` caught by the JS caller of the outer call |
| Rust → JS → Rust, 1000 callbacks | correct sum |
| Rust stores 1 into a `SharedArrayBuffer` slot 50 ms after `Atomics.waitAsync(…, 500)` starts | `timed-out` after 500 ms, slot reads 1 |
| `dlopen` of one path in main thread and a `Worker` | same static address; a shared counter continues across threads |
| 5 threads × 10⁶ atomic increments through one library | 5 000 000 |
| `process.dlopen` of one path in main and `Worker` | same static address, different `napi_env` |
| Main and `Worker` each call `init()`, which stores napi tsfns in process-wide statics; main then awaits a promise | never resolved in 2 s, 3 of 3 |
| 300 ms job, nothing else alive, Bun: threadsafe `JSCallback` / unreferenced tsfn / referenced tsfn | exit before delivery / exit before delivery / delivered (3 of 3 each); Node: unreferenced exits, referenced delivers |
| Node, napi threadsafe function left referenced after the last batch | still running when killed by `timeout` at 120 s. No exit time established |
| SIGTERM listener: `cancel(1)` on a running 10 000 000-job napi bulk batch (`ASYNCX_BULK_SLEEP_MS=300`), await its completion, exit (`shutdown.ts`, `CASE=drain`) | completion received (`done` 0) in 5 of 5 per runtime, after 554–559 ms (Bun) and 551–559 ms (Node); exit 0. These runs slept the 300 ms test delay twice, because the probe also slept on its empty start-up batch (2 × 300 − 50 = 550; at 100 and 200 ms the waits were 154–158 and 354–359 ms); without that, 249–254 ms (Additional observations) |
| Worker handshake: the worker stops and joins its flooding Rust thread (`flood_stop`), `close()`s the threadsafe `JSCallback`, replies; main then terminates (`CASE=handshake`, Bun) | exit 0, 10 of 10; the no-handshake control (`edge.ts` `terminate-worker-during-flood`) in the same build: SIGSEGV, 10 of 10 |
| `close()` on the only `dlopen` handle 50 ms into a 300 ms threadsafe `JSCallback` flood (`lib-close-during-thread`) | exit 0, 5 of 5; 84–98 k calls before close, 509–520 k after |
| `close()`, then a call through the closed handle (`call-after-close`) | returned the right value, 5 of 5 (the Rust library stays mapped; see next row) |
| process map (`vmmap`) before and after `close()` on the only handle | plain C dylib (`int one(void)`): mapped, then gone, 3 of 3; the async Rust `cdylib`: mapped both times, 3 of 3 |
| `Worker` opens, calls, closes its own handle; main calls after (`worker-closes-its-handle`) | worker saw 1, main 2 (shared counter kept), 5 of 5 |
| return type of one pointer-returning function declared four ways (`return-types`) | `usize` bigint, `i64` bigint, `ptr` number, `u64_fast` number, 5 of 5 |
| Node `fs.createReadStream` on a pipe fd | `process.exit()` hangs until killed; `net.Socket({ fd })` exits |

## Routes from the Bun FFI docs (`extra/x2.ts` group 7, `extra/edges2.ts`; Bun 1.4.5, macOS arm64; docs read 2026-12-11)

Timed, median of 5 rounds in one fresh process per cell:

| Call | ns |
|---|---|
| fresh 32 B pointer from Rust each call, 4 `u8` reads: `read.u8` ×4 / `new DataView(toArrayBuffer(p, 0, 32))` / `new Uint8Array(toArrayBuffer(...))` | 30.5 / 82.7 / 84.0 |
| same, one `f64`: `read.f64` / `new Float64Array(toArrayBuffer(...))[0]`. **@deprecated** Both checks accept any number including `NaN`. | 17.7 / 83.2 |
| ASCII text out 16 B: `cstring` return / `new CString(p)` / `new CString(p, 0, n)` / `TextDecoder` over `toArrayBuffer(p, 0, n)` | 15.6 / 25.8 / 24.5 / 102.4 |
| same, 1 KB | 68.6 / 86.6 / 67.4 / 161.2 |
| same, 64 KB | 2729 / 2841 / 1852 / 3115 |
| no-argument call: `dlopen` symbol / `CFunction` from an address / `linkSymbols` from an address | 1.0 / 1.0 / 1.1 |

The 64 KB row in isolation (one process, 2000 calls after 200 warm-up): `cstring` return 3.33 µs, `new CString(p, 0, n)` 1.98 µs. Non-ASCII text (`é` repeated, 2 bytes each), one process per run, 3 runs, routes in random order; ns per call:

| Bytes | `cstring` return | `new CString(p)` | `new CString(p, 0, n)` | `TextDecoder` over `toArrayBuffer(p, 0, n)` |
|---|---|---|---|---|
| 16 | 29–30 | 37–40 | 37–39 | 121–130 |
| 1024 | 207–229 | 642–652 | 648–690 | 302–324 |
| 65536 | 9143–9698 | 15117–16592 | 13953–14378 | 10635–10963 |

Not run: text mixing ASCII and non-ASCII.

Every call reaches Rust: a function counting its calls in an atomic saw exactly 1 000 000 and 10 000 000 calls from a plain loop (2 runs), at 2.1–2.6 ns per call over 10 000 000 (empty loop 0.12–0.14 ns). The gap to the 1 ns harness cells is not attributed: this function also does an atomic increment, and the harness loop differs.

Outcomes (`edges2.ts`, 2 runs, identical except RSS):

| Input | Outcome |
|---|---|
| `DataView`, `subarray(1)`, `SharedArrayBuffer`-backed view as `buffer` | each read correctly |
| plain `ArrayBuffer` as `buffer` | `TypeError: bun:ffi 'buffer' argument must be a TypedArray or DataView` |
| view detached by `buffer.transfer()` as `buffer` | no throw; Rust saw a null pointer |
| zero-length view as `buffer` + `buffer_length` | non-null pointer, length 0 |
| resizable buffer grown from 2 to 8 bytes after the view | read correctly through `buffer_length`; view length 8 |
| `ptr()` of a detached or zero-length view | returns (does not throw) a `TypeError` with code `ERR_INVALID_ARG_TYPE` ("A pointer to empty memory doesn't work"); passing that value as a `ptr` argument throws "bun:ffi cannot convert argument to 'ptr'" |
| view detached by `postMessage(buf, [buf])` to a `Worker` / by `structuredClone(buf, { transfer })` | `byteLength` 0; as `buffer` Rust saw a null pointer (postMessage, 2 of 2); `ptr()` returned the same `TypeError` (both routes) |
| `ptr` argument given a `Uint8Array` / a `BigInt` address | both read correctly |
| `ptr(u, 2) - ptr(u)` / `ptr(u.subarray(2)) - ptr(u)` | 2 / 2 |
| 16 B typed array after 400 000 allocations + 2 `Bun.gc(true)` | same `ptr()`; Rust read 77 through its kept pointer after JS wrote 77 |
| `toArrayBuffer(p)` with no length over `aaaaa\0` | 5 bytes |
| `new CString(p, 0, 6)` over the bytes `h \0 i é \xff` | `"h\u0000ié�"`, the same as `TextDecoder`; `new CString(p)` gives `"h"` |
| `read.i64` / `read.u64` / `read.ptr` | `bigint` / `bigint` / `number` |
| 20 000 `JSCallback`s dropped, 2 full GCs: closed / not closed | RSS +1.4 and +0.5 MB / +2.3 and +2.3 MB |

## Additional observations (Bun 1.4.5 / Node 26.13.1, macOS arm64)

FFI cells (`extra/x2.ts` group 8; median of 5 rounds, one fresh process per cell; ns):

| Call | ns |
|---|---|
| mostly-ASCII text out (`hello wörld ` repeated), 16 B: `cstring` return / `new CString(p, 0, n)` / `TextDecoder` | 24.6 / 37.6 / 126.4 |
| same, 1 KB | 588.0 / 707.1 / 759.9 |
| same, 64 KB | 35113 / 38406 / 38288 |
| one `u32` argument (returns `f64`) | 1.0 |
| `f64` identity: pure / also does an atomic `fetch_add` | 1.1 / 1.9 |

Arity with literal arguments (`extra/ar.ts`, one process per arity, 3 rounds of 2 000 000 calls after warm-up, `f64` args): 15 → 2.1–2.2, 16 → 2.6, 17 → 2.7, 18 → 2.9–3.0, 19 → 3.3, 20 → 3.6–3.7 ns. Spread calls (`extra/sp.ts`, 2 runs): 20 args literal 3.0–3.3 ns, spread from a prebuilt array 34.9–38.6, spread from `Array(20).fill(1)` each call 68.1–69.1, `apply(null, prebuilt)` 30.5–31.0; 8 args literal 2.8–3.4, spread 25.1–25.8. The harness cell `f.f20(...Array(20).fill(1))` (61–65 ns) measured the spread, not the arity.

Every FFI call reaches Rust: a counting function saw exactly 1 000 000 and 10 000 000 calls from a plain loop (2 runs).

napi with literal arguments (`matrix.ts`, Bun; ns): 1 / 2 / 3 / 5 / 8 / 10 / 16 number args 39.3 / 43.6 / 43.7 / 48.5 / 60.4 / 67.2 / 92.8. BigInt 2^100+5: `napi_get_value_bigint_words` 49.1, `napi_create_bigint_words` 32.5, hex text as a `cstring` argument parsed in Rust 85.8. Cells shared with the earlier run read about 25% higher here (`BigInt64Array` FFI 48.5 against 39.2), so compare only within a run.

Node (`node-napi.mjs`, same module, literal args, median of 5; ns): `nop` 10.1; 1 / 16 number args 16.4 / 61.1; `napi_typeof` null 20.2; `napi_get_null` 9.7; `bigint_int64` in 5n / 2^53 15.5 / 36.3, out 20.3; `bigint_words` in / out 42.0 / 29.4; `Date` in / out 21.3 / 44.7; array of 100 `get_element` 2762, with `has_element` 5100, holey 3052; `BigInt64Array` of 100 `typedarray_info` 38.5.

Typed-array addresses across GC (`extra/mv.ts`): 1000 arrays of 1–256 B, address kept by Rust from a `buffer` argument, 20 rounds of 600 000 allocations + `Bun.gc(true)`: 0 stale reads through the kept pointer and 0 changed `ptr()` addresses (2 of 2 runs).

Termination (`exit/` `layer.ts`, `async/shutdown.ts`):

| Case | Outcome |
|---|---|
| C `atexit` flush blocking on a `Mutex` a live writer thread keeps taking | flushed (len about 20 000 000), exit after 114–315 ms (3 of 3) |
| same, another thread holds the lock for 3 s | exit after 3014–3018 ms, flush saw len 0 after the holder released (3 of 3) |
| same with `try_lock`, skip when busy | "BUSY (skipped)", exit after 114–115 ms (3 of 3) |
| `flock(LOCK_EX\|LOCK_NB)` by a second process while the holder lives / after the holder is SIGKILLed | -1 / 0 (3 of 3) |
| SIGKILL 20–80 ms into a loop rewriting a 4 MB file of one repeated byte (each child completed at least 4 writes), 30 kills each | one `writeFileSync`: torn 0; same bytes in 64 KB `writeSync` chunks: torn 22; temp file + `renameSync`: torn 0 |
| two SIGTERMs (50 and 300 ms) to a process whose listener runs a 2 s async shutdown | plain listener: graceful exit at 2052–2053 ms, the second signal had no effect (2 of 2); listener calling `process.exit(130)` on the second: exit 130, signal logged at 301 ms (2 of 2) |
| `Worker` owning a napi bulk batch (`ASYNCX_BULK_SLEEP_MS=300`): cancel, await completion, reply, then `terminate()` / `terminate()` with the batch running | replied `stopped 0` and survived 10 of 10 / survived 10 of 10 (writes into freed memory not observable) |
| drain, after the probe stopped sleeping on its start-up batch | completion `done` 0 after 249–253 ms (Bun) and 253–254 ms (Node), 3 of 3 each |

Not run: `fsync` against power loss, PID-file sweeps, `shm_unlink`, lease timeouts.

## Process end (`exit/`)

One library arms every cleanup hook: C `atexit`, a napi env cleanup hook, an unreferenced threadsafe function with a finalizer, an external `ArrayBuffer` with a finalizer, a Bun `toArrayBuffer` deallocator (JS keeps both buffers reachable), a Rust thread-local with `Drop` on the JS thread and on a parked Rust thread; JS adds an `exit` listener. Each hook writes one marker with raw `write(2)`. Bun 1.4.5 and Node 26, macOS arm64, 3 fresh processes per cell; every cell gave the same markers 3 of 3, identical in both runtimes except the Bun deallocator (Node has none).

| Ending | Exit | Markers |
|---|---|---|
| event loop drains | 0 | js-exit, env-cleanup, tsfn-finalize, external-ab-finalize, tls-js-thread, atexit |
| `process.exit(0)` | 0 | js-exit, tls-js-thread, atexit |
| uncaught throw; unhandled rejection | 1 | js-exit, tls-js-thread, atexit |
| `process.abort()` | SIGABRT | none |
| SIGTERM, SIGINT, SIGHUP, SIGKILL, no JS listener | that signal | none |
| JS listener for SIGTERM or SIGINT calls `shutdown()`, then `process.exit(0)` | 0 | shutdown-call, js-exit, tls-js-thread, atexit |
| JS SIGHUP listener calls `shutdown()`, then `process.exit(0)` | 0 | shutdown-call, js-exit, tls-js-thread, atexit |
| `exit` listener calls `shutdown()`; `process.exit(0)` | 0 | js-exit, shutdown-call, tls-js-thread, atexit |
| Rust null write on the JS thread | SIGSEGV | none |
| Rust thread calls `exit(7)` 50 ms after the call, JS idle | 7 | atexit only |
| `write()` to a pipe with its read end closed, on the JS thread | 0 (process went on) | `write=-1`, then the natural-end set |
| SIGUSR1, no JS listener | Bun: SIGUSR1; Node: alive 3 s later, SIGKILLed; Node printed "Debugger listening on ws://127.0.0.1:9229" | none |
| async JS SIGTERM listener: awaits a 100 ms timer, then `shutdown()`, then `process.exit(0)` | 0 | async-start, async-after-100ms, shutdown-call, js-exit, tls-js-thread, atexit |
| `unhandledRejection` listener calls `shutdown()`, then `process.exit(1)` | 1 | rejection-handler, shutdown-call, js-exit, tls-js-thread, atexit |
| `napi_set_instance_data` finalizer, every ending above | runs exactly where the env cleanup hook runs: drained loop (also after the worker-thread panic and the EPIPE write) and `Worker.terminate()`; never on `process.exit()`, throws, signals or native exit |  |
| JS SIGUSR1 listener calls `shutdown()`, then `process.exit(0)` | 0 | shutdown-call, js-exit, tls-js-thread, atexit (no debugger message) |
| uncaught throw, `uncaughtException` listener calls `shutdown()`, then `process.exit(1)` | 1 | uncaught-handler, shutdown-call, js-exit, tls-js-thread, atexit |
| Rust `panic!` in a napi function body | SIGABRT | none (Rust's panic message printed) |
| Rust `panic!` on a spawned Rust thread, JS goes on | 0 | js-alive-after-panic, then the natural-end set |
| JS function of an unreferenced napi threadsafe function throws, called from a Rust thread | Bun 1; Node 0 | Bun: js-exit, tls-js-thread, atexit; Node: "DEP0168 Uncaught Node-API callback exception detected", js-alive-after-throw, then the natural-end set |
| threadsafe `JSCallback` throws, called from a Rust thread (Bun only) | 1 | js-exit, tls-js-thread, atexit |
| JS SIGTERM listener, then native `signal(SIGTERM, h)` with `h` returning | alive 3 s later, SIGKILLed | native-sigterm only |
| `Worker.terminate()` (worker armed everything too), main ends naturally | 0 | worker's env-cleanup, tsfn-finalize, external-ab-finalize, bun-dealloc (Bun), tls-js-thread, all before `terminate()` resolved; then the main thread's natural-end set; no worker js-exit |

`tls-rust-thread` (the parked Rust thread's thread-local) never appeared, and the main thread's Bun deallocator never ran.

## Linux arm64 observations (one session, no decisions drawn)

One run of the `async/` probes in an OrbStack VM (Linux 7.2, aarch64, 14 CPUs), `rust:1-slim` container, Bun 1.4.5, no Node. A VM's scheduler is not bare-metal Linux, and each probe ran once or three times, so these rows are observations only; nothing in `HLD.md` is decided from them.

- Floors: Rust thread round trip 15.2 µs (macOS 4.2 µs); `setImmediate` yield 366 ns. Idle CPU: parked 2, spin forever 1005, spin 50 µs then park 2 ms/s.
- Per-job routes, three processes each, lat p50/p99 µs and thr ns: threadsafe `JSCallback` doorbell + drain 1.54/28.3, 1.50/15.0, 20.9/41.2; 204, 234, 254. Same with spin 50 µs: 1.42/51.4, 10.9/25.4, 6.37/31.9; 209, 229, 233. napi tsfn promise per job: 1.50/3.87, 1.50/3.67, 1.83/32.6; 203, 201, 203. napi tsfn doorbell + napi drain: 2.12/35.8, 18.7/38.8, 1.67/9.29; 287, 292, 320. Latency split into fast and slow processes.
- Bulk, batch 1000, `dlopen`/napi alternating: 1.12/1.02, 1.15/1.00, 1.32/1.26, 1.20/1.34, 1.21/1.30 ns per job. napi batch 1: 8.33/60.1, 7.04/29.0, 8.25/25.3 µs; batch 100 000: 0.67, 0.67, 0.58 ns.
- Bulk strings, ns per string: napi-built array 135.4, 127.1, 120.3; bytes + decode 228, 188, 163.3.
- Corner cases: plain `JSCallback` from a Rust thread hangs 10 of 10; `Worker.terminate()` during a threadsafe flood SIGSEGV 10 of 10; `close()` during flood, `process.exit()` during flood, napi env on a Rust thread: exit 0, 10 of 10 each. Held 1 MB buffer after GC: Rust's sum 1 048 576 → 0. `Atomics.waitAsync` on a native store: timed out at 500 ms with the slot at 1. One library instance for main and `Worker`; napi gives each its own env. Uncaught panic printed `Aborted` (exit status not captured). JS throw in a synchronous callback reached the JS caller. tsfn in a static across two envs: main promise never resolved, 3 of 3. 300 ms job: threadsafe `JSCallback` lost the result, referenced tsfn delivered, 3 of 3 each. `Worker.terminate()` during a napi bulk batch: exit 0, 3 of 3. `ptr()` address unchanged through GC at every size, 3 of 3.

## API design probes (`design/design.ts`; Bun 1.4.5, macOS arm64; one fresh process per cell, two full runs, raw lines)

> [!CAUTION]
> **@deprecated** `slab_*` and `locked_*` as handle implementations. Both truncate fractional IDs in `unpack`. The unlocked slab also accepts unoccupied slots and can overwrite live ones. These timings exclude the missing checks. The batch probe uses one global cancel flag and callback, so it cannot establish isolation between concurrent calls.

Handles are called through a JS class method on 64 live objects (4 000 000 calls × 5 rounds, median). Batches run 1 000 000 jobs on a Rust thread writing into a JS-owned `Float64Array`, ringing a threadsafe `JSCallback` per chunk and at the end; every result is checked. Cancel runs 1 µs jobs and calls `cancel()` 50 ms in, while the JS thread awaits. A first run typed the raw-pointer handle as `usize`, which crosses as a `BigInt`: 3.45 ns per call, discarded; the runs below type it `ptr`.

Run 1:
```
handle:ptr | 1.55 ns per call (rounds 1.54–3.59) | sum ok true
handle:slab | 1.82 ns per call (rounds 1.81–2.83) | sum ok true
handle:locked | 4.86 ns per call (rounds 4.83–6.04) | sum ok true
handle:stale | get before close 7 | close returned 0 | get after close NaN | second close returned -1
chunk:1000000 | total 0.81 ms | first result usable after 0.814 ms | bells 1 (expected 1) | wrong 0
chunk:100000 | total 0.87 ms | first result usable after 0.152 ms | bells 10 (expected 10) | wrong 0
chunk:10000 | total 1.04 ms | first result usable after 0.096 ms | bells 100 (expected 100) | wrong 0
chunk:1000 | total 1.33 ms | first result usable after 0.084 ms | bells 1000 (expected 1000) | wrong 0
chunk:100 | total 8.88 ms | first result usable after 0.105 ms | bells 10000 (expected 10000) | wrong 0
cancel:1 | stop latency 89 µs | jobs run 49724 of 1000000
cancel:64 | stop latency 140 µs | jobs run 49728 of 1000000
cancel:1024 | stop latency 221 µs | jobs run 49152 of 1000000
cancel:16384 | stop latency 16133 µs | jobs run 65536 of 1000000
dlopen | first 502.4 µs | second, same library 27.6 µs
study wall time 0.6 s
```

Run 2:
```
handle:ptr | 1.54 ns per call (rounds 1.52–2.79) | sum ok true
handle:slab | 1.84 ns per call (rounds 1.79–2.81) | sum ok true
handle:locked | 4.80 ns per call (rounds 4.79–5.88) | sum ok true
handle:stale | get before close 7 | close returned 0 | get after close NaN | second close returned -1
chunk:1000000 | total 0.90 ms | first result usable after 0.900 ms | bells 1 (expected 1) | wrong 0
chunk:100000 | total 0.86 ms | first result usable after 0.146 ms | bells 10 (expected 10) | wrong 0
chunk:10000 | total 1.03 ms | first result usable after 0.090 ms | bells 100 (expected 100) | wrong 0
chunk:1000 | total 1.40 ms | first result usable after 0.073 ms | bells 1000 (expected 1000) | wrong 0
chunk:100 | total 5.64 ms | first result usable after 0.078 ms | bells 10000 (expected 10000) | wrong 0
cancel:1 | stop latency 86 µs | jobs run 49187 of 1000000
cancel:64 | stop latency 120 µs | jobs run 49280 of 1000000
cancel:1024 | stop latency 153 µs | jobs run 49152 of 1000000
cancel:16384 | stop latency 330 µs | jobs run 49152 of 1000000
dlopen | first 548.2 µs | second, same library 27.4 µs
study wall time 0.5 s
```

Bundling: `bun build --target=bun --minify` of a program importing one of two exports kept the unused export's symbol name when both symbols sat in one `dlopen` descriptor, and dropped it when each export had its own module and `dlopen` call.

Dual load (cells `dual:ffi-first`, `dual:napi-first`; same build, two runs, identical lines each run): one file opened by `dlopen` and by `process.dlopen` in one process shares its statics. A separate instance would have read 0.

```
dual:ffi-first | ffi wrote 42, napi read 42 | napi wrote 7, ffi read 7 | shared true
dual:napi-first | ffi wrote 42, napi read 42 | napi wrote 7, ffi read 7 | shared true
```

## Counterexamples to check before reusing a benchmark

These are correctness probes on macOS arm64, Bun 1.4.5, 2026-12-12. The handle and tree cases use the unchanged benchmark libraries. The probes say nothing about the speed of a corrected implementation.

**Pointer stability.** For each length from 1 through 2048 elements, construct a fresh `Uint8Array`, `Uint16Array`, `Uint32Array`, `Float64Array` or `BigUint64Array`. Compare two consecutive `bun:ffi` `ptr(view)` reads before and two after reading `view.buffer.byteLength`. Repeat with `void view.buffer` before the first pointer. Check the byte length and repeat each case twice. Never dereference the old address.

For each type the pairs agreed internally. Across the first buffer access the address changed at lengths 1–1000 and stayed the same at 1001–2048. With the buffer accessed first it stayed the same throughout. Keeping the view alive did not prevent the change. This tests one operation on fresh arrays, without transfer, resize or concurrent access. The GC probe in `async/pin.ts` tests a different hazard. Test suggested by [OpenTUI's FFI guidance](https://github.com/anomalyco/opentui/blob/main/AGENTS.md) (read 2026-12-12).

**Handle validity.** Run the release `design` library twice in fresh processes. Before any allocation, `slab_get(0)` returned 0. For `h = slab_new(42)`, both `h` and `h + 0.5` read 42. Fill the remaining slots with `slab_new(i)` for 1 ≤ i < 1024. The first handle still read 42. One more allocation `b = slab_new(88)` made it read NaN without a close. Closing `b` returned 0, reading it returned NaN and a second close returned −1. Yet reading `b + 1048576` after close returned 88. Both runs agreed. The benchmark casts to integer, cycles through slots and compares generations without checking occupancy.

**Tree fidelity.** Build `trees` as below. Save `JSON.stringify(JSON.parse(input))` for each row as `<name>.json` and run `CELL=<route>:<name> bun bench/trees/trees.ts <built trees dir> <input dir>` twice in fresh processes. Read the final `ok` field even on exit 0. Both runs gave the same comparison against `JSON.stringify(JSON.parse(text))`.

| Input | `plant` (delete first key) | `json_text` | `tape` | `tape_atom` | `napi` |
|---|---|---|---|---|---|
| `{"3":"\u0000","20":"ñ日😀","k":"a"}` | false | true | true | true | true |
| `{"__proto__":{"k":1}}` | false | true | false | false | true |
| `{"k":"\ufeffa","next":"b"}` | false | true | false | false | true |
| `{"\ufeffa":1,"b":2}` | false | true | false | false | true |

In isolation, assignment to `__proto__` on `{}` with an object value changed its prototype and created no own key. Defining a data property preserved both. Decoding UTF-8 for `"\ufeffa\0ñ日😀"` round-tripped only with `ignoreBOM: true` in the default vs explicit comparison. Losing the first code unit also shifts subsequent slices. Stringification alone misses prototype and signed-zero differences.

### Complete replies

**Same signatures, different ownership (macOS arm64, Bun 1.4.5 and Node 26.15.1, 2026-12-19).** Two batch entry points in one development library took the same arguments. Both returned 2 for `[]` with one byte of capacity and left the destination unchanged. Their collectors also had identical signatures. With three bytes available, the legacy collector wrote `[]`, left the third byte intact and consumed the reply. The exact collector returned zero and wrote nothing. A subsequent two-byte copy returned zero for the legacy call and delivered `[]` for the exact call. Two trials per route in one process per host. No timing comparison.

**Admission (macOS arm64, Bun 1.4.5 and Node 26.15.0, 2026-12-12).** Substitute an object with a length getter and string conversion for the UUID or a one-create batch. Before primitive validation, Bun FFI ran both conversions and the next create returned 1. Bun Node-API inspected the getter and reported uncertain execution for the rejected batch. With validation, both hosts on preferred and fallback routes rejected both objects without invoking either hook. The next create returned 0.

**Capacity before copy (debug Bun FFI, same host).** Inject a destination one byte short for a held frame. Intercept the copy before native entry. The unchecked reader offered 1118 bytes of capacity for 1117 bytes of storage. Checking the destination first prevented the copy, discarded once and allowed the next frame read. This required replacing the allocator in isolation.

Count dispatches separately from copies. For the capacity comparisons in the table, two fresh processes per case agreed on macOS arm64, Bun 1.4.5 and, for the generator, Node 26.13.1 (2026-12-12). The decoder controls also ran on both hosts. Counters at the JS call sites observed calls into exports. Destination contents and the Rust writers establish what was copied. Neither measures host internals or ranks speed.

| Synchronous call | Ordinary path | What changed with capacity |
|---|---|---|
| Create generators in batches of 32, 32, 32 and 1 | FFI dispatched each batch once. Replies were 759, 769, 769 and 25 bytes. Starting at 256, the first two needed a separate copy. Node-API returned a string in one call per batch. | Starting at 758 also needed two extra calls, 759 or 760 needed one, 1345 needed none. Each FFI reply reached the destination once. A short attempt wrote nothing. |
| Update state in Rust from JS arguments (legacy slot) | One execution announced the exact size, one read copied the result and arguments. Two presses advanced the count to 1 then 2. Setting an 1800-byte field gave 2187 bytes in and 3999 out. | For a separate 409-byte reply, capacities 1, 93, 408, 409 and 410 copied the fitting bytes. The 93-byte prefix split an emoji. Reads left the reply intact. |
| Read selected text on a 120 × 32 screen (legacy retry) | Empty and 6-byte answers fit once. A 338-byte selection ran collection, sorting and joining twice, writing 256 then 338 bytes. | With the same selection, 337 copied a prefix, 338 and 339 fit. The 6-byte selection needed two reads at 1 and 5, one at 6 and 7. |

**Generator.** Compare the release build below with and without counters around the native calls. Use automatic selection, forced Bun Node-API and forced Node FFI with `--experimental-ffi`. Check every ID from 0 through 96, a domain error, repeated close and refusal after close. The bound of 1345 uses the compact array of 32 `{value:{result:id}}` objects with up to 20 decimal digits per ID. It reserves extra space and applies only to that success shape. The general dispatcher accepts arbitrary batches. [Node-API string creation](https://nodejs.org/api/n-api.html#napi_create_string_utf8) copies UTF-8 input even though the caller needs no output buffer (read 2026-12-12).

**Legacy copy protocol.** In isolated FFI processes, force the destination constructor to throw at 759. A diagnostic call to the legacy copy export with 758 left a filled buffer untouched. At 759 it returned IDs 0–31. A further copy returned zero and the next create got 32. The diagnostic recovered a committed result the ordinary wrapper did not return.

The legacy copy contract requires the same thread and no intervening request. A nested create during allocation through the same wrapper or a second open got 32, the outer copy returned zero and the next create got 33. The ordinary runs showed no spontaneous reentry.

**Protected batch.** On the same hosts the dispatch and copy counts above held with explicit collection or discard. With automatic FFI selection on Bun and fallback FFI on Node, a forced allocation failure reported execution and forbade replay. The next create got 32. On a fresh batch, nested calls through both opens were refused. Closing during growth still delivered IDs 0–31 and the other open got 32 next.

**Mixed opens.** During FFI growth, create one generator through Node-API. With only an FFI guard, opening the same file through a symlink let Node-API take 32. With admission at dispatch that call failed before execution and FFI got 32 next. With separate copies Node-API got 0 and FFI got 32. Two fresh release processes per host and file arrangement agreed on the protected behavior. These are injected interruptions. They do not model process death or allocator abort.

**Legacy state and selection.** Use the debug Bun FFI drivers. Compare the reducer's result and both arguments to the JS implementation. Repeat the large selection on a fresh instance. Between reads, deliberately replace a reply with another of the same length. The 409-byte result changed from `a🙂` to `b🙂`. A malformed request then signaled failure while the previous reply remained readable. Replacing a 401-byte reply with 2799 bytes during forced growth returned 401 bytes of invalid JSON. Clearing selection between reads returned empty. Expanding it from 6 to 338 bytes returned just the first 6, indistinguishable from the original text. These are controlled interleavings, not observed races.

**Legacy frame observation.** On the debug Bun FFI driver and its JS counterpart (Bun 1.4.5, 120 × 32, 2026-12-12), repeated idle reads agreed. Send Down and read rows before requesting another render. JS still showed Button and Rust showed Text field. Press a control and read its background in the same interval. JS returned the idle color and Rust the pressed color. Both agreed after rendering. Neither comparison forced overflow. This probes driver behavior between input and presentation, not a visible application defect.

**Resize before presentation.** On the same drivers (Bun 1.4.5, 2026-12-12), render at 120 × 32, shrink to 80 × 24 and grow back. In each direction read rows and backgrounds at (0,0) and (67,14) immediately after resize, then render. Both readers reported the new height early. JS returned a garbled title and black at both cells. Rust returned the new title and colors. Both restored the original rows after the final render. Checking only height or the final frame misses both failures.

**Legacy frame capture.** The retrying FFI reader painted on each capture (Bun 1.4.5, macOS arm64, 2026-12-12). In three fresh processes at 120 × 32, change the view between writes. At initial capacities of one byte and one byte short, the reader replaced the original 1118-byte frame with the next 606-byte frame. In reverse at one byte, it returned only 606 bytes of the new 1118-byte frame. These forced interruptions do not establish overflow at ordinary capacity or a race in routine use.

**Presented cells (Bun 1.4.5, macOS arm64, debug FFI and JS, 2026-12-12).** Repeat Down, press and both resizes above. Both drivers retained the previous rows, dimensions and colors until render. A read at the first column beyond the width failed. JS frame events counted one paint on open, Down and each resize, zero on reads and an idle flush. The Rust frame counter advanced once across a forced short render, color read, short row read and both discards. Twelve repetitions of U+0065 U+0301 survived ordinary input and capture on both drivers without overflow.

**Owned text (same debug FFI).** The 338-byte selection used one selection call and one exact copy. With a one-byte destination, clearing, expanding or substituting equally long text left the original answer intact. Empty succeeded. A second open could read a fitting reply but could not replace an outstanding large one. A short finish and stale discard failed. Discard allowed the next selection. A frame survived another presentation in either size direction and a separate read survived closing the view.

**Injected failures (same driver).** Returning 1117 valid bytes for a promised 1118 failed before decoding. A full write with an invalid first byte failed decoding. Allocation failure discarded the reply. Reporting failure after discard exposed both errors. The next frame remained readable in each case. Failing diagnostic lookup on open and resize preserved the failed operation and the diagnostic error with one lookup each. A subsequent resize reported its own invalid size.

**Owned state reply (debug Bun FFI).** Set the field to `a🙂`, then to `é🙂` repeated 300 times. On identical inputs the legacy reply and the result with only mutable arguments took 409 vs 361 bytes and 3999 vs 2156 bytes. Both matched JS. These are wire sizes only.

A second open could still run the legacy call with `b🙂` but could neither replace the held `a🙂` nor start another protected call. A short copy left the destination untouched. A stale discard failed. Forcing allocation to throw left state unchanged and the next press advanced it once. A frozen intent succeeded and a read preserved nested identity. These checks cover synchronous calls on one thread.

Whole-record replacement lost a caller field and disconnected a held tab reference. With changed-field writes, both runtimes kept the field, updated the held tabs and accepted a press with read-only sidebar width. On a resize that tried to change that width, JS changed the collapsed flag before throwing. The bridge rejected both changes together. An invalid UTF-8 byte inside a JSON string produced U+FFFD on the legacy route and refusal on the protected route.

A press with an annotated string list or an unsigned index set to `-0` exposed false writes. Comparing whole JS values dropped the annotation or changed the sign. Locking either field turned that into a refusal. Comparing ordered strings and integer values preserved both fields, locked or writable. When the log was full of identical events, one more identical event produced equal contents in both runtimes. JS replaced the list while the bridge retained it.

An injected allocation failure survived successful discard. Consuming the ticket during that interruption made discard fail too. Throwing the discard error alone hid the original failure. Aggregating the errors exposed allocation first and discard second. Neither interruption changed state, and the next press counted once.

**Decoder control.** For the view `AB` inside `!ABC!`, asking for three bytes with `subarray` returned `AB`. Rebuilding the view from its buffer and offset exposed `ABC`. A fatal UTF-8 decoder accepted a valid truncated prefix, rejected cuts inside a four-byte character, overlong NUL, an encoded surrogate and byte 255, then decoded valid text again. Preserving leading U+FEFF also requires [ignoring BOM handling](https://encoding.spec.whatwg.org/#interface-textdecoder) (read 2026-12-12). Check the producer's count against the actual destination before decoding.

**Empty or invalid storage.** On both hosts the same fatal decoder returned `""` for a fresh empty view, a one-byte view after transferring its buffer and a two-byte view invalidated by shrinking its buffer. The built-in `ArrayBuffer` getters for `detached` and `resizable` distinguished the latter two and rejected shared storage. All three passed `util.types.isUint8Array`. An own `byteLength` of 3 on a two-byte view fooled ordinary property access. The intrinsic typed-array getter still returned 2.

### Binding identity

A successful call can silently access the wrong state. In the development bridge above, open FFI and Node-API on one file via a symlink or on two separate files with identical bytes (SHA-256 prefix `9dbde8fa6430`). Test both orders on Bun 1.4.5 and Node 26.13.1 with `--experimental-ffi`, macOS arm64, 2026-12-12. Two fresh processes per combination agreed.

Reset both tables. Create through the first binding, another open of the first, then the second. Close the extra open, create through first and second, reset first and create through second again. For a separate sequence check, reset both and create one generator through each. Generate twice using the first handle at the same timestamp with zero-filled draws. Change only the second call's binding.

| Files | IDs in creation order | Both calls through first | Second call through other |
|---|---|---|---|
| One | 0, 1, 2, 3, 4, 0 | Sequence advanced | Sequence advanced |
| Identical copies | 0, 1, 0, 2, 1, 2 | Sequence advanced | First value repeated |

This deliberate switch tests ownership. The ordinary loader selects at open. With both files available it chose FFI on Bun and Node-API on Node. Removing the preferred file selected the other route and preserved a conversion and a domain error. Forcing the missing route failed. Removing both produced an aggregate of two failures.

**Packed selector, macOS arm64, 2026-12-12.** Bun 1.4.5 and Node 26.15.0 recovered through the remaining file, then used the preferred file again on the next open after restoration. With older binaries exposing the same conversion names, each forced open refused the incompatible batch protocol. With one old file and one current file, automatic open delivered an empty batch through the current file on both hosts and Deno 2.9.9. Separately, changing a Rust argument from `u32` to `usize` under the same name failed compilation against the generated signature.

**No input handle.** On Bun 1.4.5, macOS arm64 (2026-12-19), reset each table, then create four generators with identical arguments. The ordinary development loader used FFI and returned IDs `0, 1, 2, 3`. Alternating FFI and Node-API on the same file gave the same IDs. Alternating between byte-identical copies gave `0, 0, 1, 1`. Both starting orders agreed in two fresh processes. The switch was deliberate. The ordinary loader picks one route at open.

**Reentrant close.** Closing during input allocation consumed a generator ID before dispatch was guarded. With the guard the next create kept that ID. In the frame reader on Bun, closing during output preparation reached an intercepted native call for both rows and selection. Resolving the handle after preparation rejected both reads with zero entries. The interception prevented an actual stale pointer dereference.

**Effects before dispatch.** On the same hosts, stringify `{ get first() { return ++reads }, second: 1n }` starting at zero. Both threw `TypeError` before dispatch. A fallback reading `first` got 2. Spreading once and using the copy for both steps gave 1 with one getter call. This control only covers these fields. A spread can itself observe extra properties and change identity.

**Session routing, Bun 1.4.5 and Node 26.15.1, macOS arm64, 2026-12-19.** The JS session adapter used the installed loader with injected host operations. Both routes used the same schema and session key. A represents the first route's table and B the alternate's. Zero means refusal before acceptance.

| First route refuses | Open | Read | Shutdown | Release reference |
|---|---|---|---|---|
| Nothing | A | A | A | A |
| Open | B | A | A | B |
| Read | A | B | A | A |
| Shutdown | A | A | B | A |
| Read and shutdown | A | B | B | A |

Both route orders gave these results with separate tables. With one shared table every step reached the same state. Refusing only the first stream read sent the next read to A with a stream key from A and an entry key from B. The probe checks [JS routing](boundary.md#handle-arguments). It does not show that a deployed session uses separate tables.

### Runtime permissions

Module discovery alone can pick an unusable fallback. With both files from [the binding probe](#binding-identity) present, open automatically, then force each route independently as a control. Check a known conversion, a domain error, repeated close and rejection after close. Two fresh processes per setting agreed on macOS arm64 with empty `NODE_OPTIONS`, 2026-12-12.

| Runtime and switches | Automatic choice | Forced controls |
|---|---|---|
| Bun 1.4.5, default | FFI | Both worked |
| Bun, `--no-addons` | FFI | Addon disabled |
| Node 26.13.1, default | Node-API | Both worked |
| Node, `--no-addons` | FFI | Addon disabled |
| Node, `--no-experimental-ffi` | Node-API | FFI module absent |
| Node, both disable switches | Both failures | Addon disabled, FFI module absent |
| Node, `--permission` | Both failures | Addon disabled, FFI access denied |
| Same, `--allow-ffi` | FFI | Addon disabled |
| Same, `--allow-addons` instead | Node-API | FFI access denied |
| Same, both grants | Node-API | Both worked |

Permission runs allowed file reads for the script and libraries. With FFI denied, `process.getBuiltinModule("node:ffi")` still returned an object. The attempted operation reported `ERR_ACCESS_DENIED`. Disabling the module returned `undefined`. Adding `--experimental-ffi` changed neither the default nor the addons-disabled result on this build. Check the [Node CLI](https://nodejs.org/api/cli.html#--allow-ffi) and [FFI build requirements](https://nodejs.org/api/ffi.html) for the target (read 2026-12-12). These probes exercise a standalone FFI route. A route using an addon shim has another dependency.

**Recovery depends on the owner.** On macOS arm64 (2026-12-12), open the development bridge against an empty directory, then invalid files, then its release binaries at the same paths. Bun 1.4.5 and Node 26.15.0 preserved both causes on each failure. Two subsequent opens in each process converted the known UUID correctly and closed. This exercises failed opens, not replacement of a loaded library.

On that Node build, disabling addons and disabling FFI together yielded `ERR_DLOPEN_DISABLED` and `ERR_UNKNOWN_BUILTIN_MODULE`. With file reads allowed under `--permission`, the second cause changed to `ERR_ACCESS_DENIED`. Granting only FFI selected FFI. Granting only addons selected Node-API. Both converted correctly. Rebuilding cannot repair either permission.

**Process-owned binding.** In a separate consumer, the lockfile was newer than its library. The public metadata call threw the same stale-input error object for known, unknown and known keys within each process. This held in two fresh processes per host in the original permission study and one per host in the recovery study. Bundling the metadata adapter without its library in the latter gave one repeated missing-file error instead. Neither refusal is a metadata answer.

After rebuilding the independent development addon, fresh processes on both recovery hosts returned the expected known group, unavailable groups with unchecked labels and no recorded fields for the unknown key, then the known answer again. Node with addons disabled returned the same answers via FFI with one fallback warning. On Bun, disabling addons blocked both routes because FFI also loads a shim. Omitting only that shim beside the same library in an isolated adapter bundle exercised Node-API fallback with one warning. Both hosts retained both causes across repeated calls when both routes failed. These results cover development bindings.

### Construction and generated bindings

**Loader failures.** Injected loaders on Bun 1.4.5 and Node 26.15.1 (2026-12-19) isolate how the helpers handle errors. They cannot establish a native leak. At `d85ab93`, the installed `native-boundary/open` JS and declarations matched the local build byte for byte. Two runs per host agreed.

- Return an unresolved promise to `openBinding`. Before resolution it reports success with that exact promise. The async entry delivers its resolved value.
- With one permitted route, refusal stops the open. With two, both helpers try the alternate even when the first throws an aggregate containing acquisition and close failures.
- Throw A, then an aggregate containing B followed by A. Both entries return the second error with B first. A getter for `errors` ran once per open. Returning an object whose `includes` reports true hid A entirely. Throwing the same error twice returned it once. Independent plain errors stayed ordered.

**Error identity.** At `7048ecb`, two consumer installations matched the local JS and declarations. Throwing an aggregate on one forced route returned the same object as throwing its first cause on one route and the aggregate on the next. Both helpers retried after clean refusal and after injected close failure. Throwing an error proxy on a forced synchronous route triggered its prototype trap.

**Attempt count.** At `1aa5efc` on the same hosts and installations, the first loader threw A. Returning B from the dependency check, throwing B there and throwing B inside the alternate produced the same summary and ordered causes. Only the last entered the alternate.

**Blocked alternate.** On Bun 1.4.5 (2026-12-19), both installed copies reported the first loader's aggregate and the dependency check's error in order. With the same error also inside the first aggregate, the helper returned that aggregate alone. The check still ran and blocked the alternate. The error survived, but the result lost the separate check.

**Dependency check.** At `f8b49c6`, two installations matched the local JS and declarations. On Bun 1.4.5 and Node 26.15.1 (2026-12-19), returning `null`, `false`, `0` or `""` after a first refusal opened the alternate just like `undefined`. An object or promise became the second cause. Returning or throwing an error blocked entry. A forced route or successful first open skipped the check. The malformed returns were injected in JS.

**Incompatible loader contracts.** In two clients at `deb0ca9`, both installed helpers accepted a returned refusal object as a binding. Throwing triggered fallback. Both loaders ran when they tried to call a missing callback. Neither reached the simulated acquisition if the callback came first. Both reached it if the callback came last.

Static imports of a missing export or subpath failed before the client ran. Importing the installed name reached the loader. These checks used new client code with old packages and injected JS loaders on Bun 1.4.5 and Node 26.15.1 (2026-12-19).

**Embedded loaders.** On the same hosts, Bun built minified ESM clients with static named imports. Each used an installed sync or async helper or a stub with only its proposed replacement name. Matching pairs entered the loader once. A missing export stopped the build for embedded imports and stopped startup for external imports. Swapping packages after a successful build stopped the external client. The embedded client still ran its original loader. This checks linking only. Neither probe acquired native resources.

**Route capture and async handoff.** At `3d3632b`, two installations matched the local JS and declarations. Injected loaders on Bun 1.4.5 and Node 26.15.1 (2026-12-19) gave the following results. No native resource was acquired.

- Replace the first slot with a getter that returns the original route and rewrites the second slot. After refusal both helpers entered the replacement. With ordinary slots both entered the requested alternate.
- Return a binding with a throwing `then` getter from an async loader. One getter read caused a second open. The result reported success with the alternate. Returning the same binding inside a plain object, returning a symbol or removing the getter each took one open and delivered the first result.

**Reentry during acquisition.** In two Bun 1.4.5 runs (2026-12-19), a bundled client used the installed selector with one permitted route. An injected loader called the same synchronous open once before returning. The nested call got a second binding. The outer call overwrote it with its own binding or failure. The next call saw the outer result. Without reentry each case entered the loader once. No native resource was acquired.

**Warning after recovery.** Both installed copies matched the local JS. Both helpers returned the alternate and the original error. Reading `recoveredFrom.message` ran a throwing getter once and prevented delivery. An ordinary message or skipping the read allowed delivery. One run per case and host, with no native resource or warning sink.

**Nested recovery.** On Bun 1.4.5 and Node 26.15.1 (2026-12-19), a bundled session client used the installed helper with injected host operations. Fail schema reading or let it succeed and fail callback setup on first use. Vary only whether close throws. Also fail close alone after a successful read. Each case stopped a forced route. With two routes, even a failed close allowed the alternate to submit and release once per call on two successive calls. In the callback case the second call reused the failed setup.

With clean rollback, reenter the public call once from the warning handler. Schema recovery opened the alternate twice instead of once. Reentry during callback recovery kept one setup attempt. A throwing warning stopped the first call before submission in both cases. Only a throw during schema recovery caused the next call to repeat discovery. These checks cover JS decisions. No native resource was acquired.

**Schema reuse.** On the same hosts, an injected session binding assigned operation 1 to a catalog request. Change only the next binding's number to 2. The client still sent 1 after reopening at the same path and after switching in either direction on zero receipt. With matching numbers each route received the expected operation. The receiving adapter stopped at invocation. This checks JS dispatch without replacing a native binary.

**Reply codes.** In two Bun 1.4.5 runs (2026-12-19), injected adapters kept the catalog command and payload `[]` fixed. Swap only the accepting binding's value and failure codes. After direct reopen or fallback in either direction, the client returned the failure as an empty catalog and rejected the value. Only the discovery schema was read. The accepting route released the reply once. Matching schemas worked with either numbering on each forced route. This tests JS interpretation, not a deployed binary change.

**Same path, different protocol.** Bun 1.4.5 and Node 26.15.1 on macOS arm64 (2026-12-19) loaded C fixtures with identical signatures. Each submission counted entries and wrong commands and returned failure. After reading the schema, redirect the same symlink before dispatch. Compare leaving it unchanged with changing one field at a time.

- Close and reopen with the old schema. Renumbering command 1 to 2 caused one wrong submission. Swapping success 3 and failure 4 delivered success. Changing the version from 1 to 2 still allowed one submission.
- Keep the first handle open. All cases called that instance once with the right command and reported failure.
- Reopen and validate on the second handle. Compatible cases sent the right command once and reported failure. The version change stopped before submission. All three methods agreed with the path unchanged.

These are controlled FFI calls. They test [binding identity](compatibility.md#foreign-calls) independently of the session adapter. They establish no frequency of replacement in deployment.

**Primitive names.** At `7f1414b`, compile the offline generator's assertions beside an unmangled C function taking and returning `u32` (rustc 1.100.1, 2026-12-19). Adding `use core::primitive::u64 as u32;` left the Node 64-bit target's `uint32` descriptors unchanged. Both assertions using bare names compiled. An explicit `::core::primitive::u32` assertion rejected the changed function. Changing the spelling to `usize` instead changed the descriptors to `uint64` and failed the original check. No native call was made.

**@deprecated** Raw identifier input to the local offline generator. With an explicit unmangled C function taking and returning `u32`, selecting `read_word` generated parseable TS. Selecting `r#type` emitted an invalid unquoted key. Selecting `type` instead reported a missing declaration. Bun's TS parser checked the generated text on the same host. No compiled symbol was tested.

A three-byte subview of a 64-byte buffer reported 42 after shadowing `byteLength` on the view. The intrinsic typed array getter still returned three on both hosts. This distinguishes [three possible lengths](compatibility.md#foreign-calls) without passing invalid lengths to native code. It establishes no reachability through a caller that allocates its own private views.

With the existing `ffi` example, pass a fixed unmangled C function taking a byte pointer. Import the emitted Bun table and call `viewSource`. A `u32` or named opaque pointer result yields one wrapper. Naming the function `__proto__` yields no own key and no wrapper. Results of `*mut u8` or `*const u32` emit `buffer`, which Bun rejects for missing bounds. An unsupported `f32` fails generation. Two runs on the same Bun host, no native invocation.

On macOS arm64, register `getenv` without invoking it. The generator emits `ptr` for both opaque argument and result. Node 26.15.1 accepted both. Deno 2.9.9 rejected either position independently. Both accepted `pointer` and rejected a bogus argument in two runs each. Both registered `buffer` in either position with `pointer` in the other. Registration proves no ownership. A [Deno buffer result](https://docs.deno.com/runtime/fundamentals/ffi/#supported-types) represents a pointer or null (read 2026-12-19).

### Wasm ownership and initialization

Local test modules compiled from WAT with `wasm-tools parse` 1.263.0. Bun 1.4.5 and Node 26.15.1 on macOS arm64 agreed (2026-12-19). These cases test [binding assumptions](compatibility.md#wasm-bindings). They establish neither adoption nor a speed ranking.

- **State.** Instantiate one module three times. Give A and B the same imported memory and C a separate memory. A stored 41 at offset 8. B read 41 and C read 0. Incrementing an instance-local global in A, B, A returned 1, 1, 2. Memory identity alone would merge separate counters.
- **Views.** Start with one page, maximum two. Write 91 at offset zero. On fresh unshared memories, both `grow(0)` and `grow(1)` left the old view with length zero. On shared memory the old view kept its original 65,536 bytes even when the new buffer had 131,072. A fresh view read 91 in every case. Neither the old view's length nor a change in capacity reliably signals when to refresh it.

**@deprecated** Retrying after unclassified initialization failure. In the local build of `native-boundary/open`, use `new WebAssembly.Instance` for sync open and `WebAssembly.instantiate` for async open. Force that route, then offer a working alternate.

| Module setup | Forced result | Host callbacks | Imported byte at offset zero | With alternate |
|---|---|---|---|---|
| Normal start | Ready | 0 | 0 | First binding |
| Missing function import | LinkError | 0 | 0 | Alternate |
| Start executes `unreachable` | RuntimeError | 0 | 0 | Alternate |
| Call host before trap | RuntimeError | 1 | 0 | Alternate |
| Initialize with `(data (i32.const 0) "X")` before trap | RuntimeError | 0 | 88 | Alternate |

Both helpers retried even when initialization changed host state. The same trap without a callback left two different byte values. Only the adapter can establish [clean refusal](boundary.md#opening-a-binding).

### Loader type checks

TypeScript 7.1.2, strict mode, declaration prototypes only (2026-12-19). With the [proposed call](boundary.md#opening-a-binding), returning plain `symbol` inferred `Result<unknown>` and allowed an unrelated symbol. Returning `Outcome<Binding>` from generic `ready` and `Outcome<never>` on failure preserved both binding methods in sync and async declarations. Bare bindings and unrelated symbols failed compilation.

A release parameter typed `() => void` accepted an async function. Requiring `() => undefined` rejected a valid `close(): void` wrapper too. Inferring the callback first and checking its return type rejected visible promises on the sync path and accepted that wrapper. Widening the async function to `() => void` before the call bypassed the check.

Excluding `PromiseLike` rejected a binding with a throwing `then` getter typed `never`. Excluding `Promise` instead accepted that binding and rejected a direct `Promise` argument. Neither proves readiness at runtime.

### Foreign declaration checks

The [ffi-rs 1.3.7](compatibility.md#foreign-calls) archive's `index.d.ts` and `index.js` matched `scripts/types.d.ts` and `scripts/type.js` at `d93e174` byte for byte (2026-12-19). With TypeScript 7.1.2, `--strict --noEmit`, define a two-`I32` sum returning `I32`. The compiler accepted `sum([])` and `sum(["one", false])`. Assigning `sum([1, 2])` to either `string` or `never` failed. Assigning synchronous `load` results for `Float` and `I16` to `never` succeeded. A positive assignment to `number` alone misses both errors. This checks types only.

In the same revision, synchronous `load` passes the address of Rust's zero-sized unit to `ffi_call` for the result. The worker allocates one pointer's size. Neither establishes the required space for every return type. The synchronous path also reads the OS error after conversion and cleanup, while the worker reads it immediately. Treat these as source constraints on reuse. No native failure rate or performance follows from them.

### Shared dependencies

Count opens at the library and shim, then follow the first operation through release. On macOS arm64 with Bun 1.4.5 and Node 26.13.1 (2026-12-12), isolated bundles used one development library. Each process requested the route list twice, alternated a process ancestry read and a fresh job authority twice, then requested known, unknown and known metadata.

| Condition | Observed outcome |
|---|---|
| Missing library, either host | One search and the same error on every call. Previously the schema loader reported that one failure twice. |
| Bun, value shim missing | Rust opened and closed once instead of five times after the shim failed. One addon fallback warning. The route list, ancestry presence, active job count and metadata matched the intact layout. |
| Bun, addons disabled | Both value paths failed. Direct FFI delivered both route lists. |
| Node, addons disabled and value bridge missing | The host binding failed. Direct FFI still loaded the schema, submitted twice and released both receipts. |
| Node, addons and FFI disabled, or permissions denying both | One FFI lookup, both causes and no raw bootstrap. With addons working, the default path made no FFI lookup. |

With the Bun production constant set and the shim missing, direct reads succeeded and value calls failed without loading the development addon. This checks selection with the development binary. Combined production artifact (not run).

**Packed selector on the same platform.** On Node 26.15.0, disabling addons and omitting the value bridge still delivered two route lists through direct FFI. Adding `--no-experimental-ffi` yielded both causes with one FFI lookup across the two reads. With a missing registration symbol, throwing after each real library close previously hid the symbol failure and skipped the second close. Rollback now reports the symbol and both close errors in order. On Bun 1.4.5 two metadata reads succeeded without the value shim.

On the same Bun host, failing just the first ancestry factory still returned ancestry via the value binding. A new job authority opened and the next ancestry call retried the original factory. One shim load served four attempts across three distinct factories.

**Configuration refusal.** On the same Bun host, three separate parsers shared one Wasm loader. Turning built-in parsers off refused that setting. Turning them back on previously repeated the refusal without opening. The final parser now opens the same engine and parses `{"x":7}` correctly. An injected failed close after rejection preserved both failures. Closing during a failed Wasm load started no fallback, compared with one before.

### Session handoff

Count accepted calls between two known receipts in an isolated process. A rejected promise alone hid a submission. These observations use a local development library on macOS arm64 (2026-12-12), opening real sessions without sending a turn.

- **Bun 1.4.5, value path.** Cancelling inside an input getter or on an injected refusal previously admitted one call each. Both now admit zero. An injected empty receipt stops with unknown outcome. An explicit zero without cancellation admits one call through direct FFI, with one input read.
- **After acceptance.** Interrupt delivery on the same Bun path by cancelling after the read, throwing at wrapper registration or throwing after reply release. Each ran both releases once and a subsequent native read rejected the abandoned key as stale. Injecting a second error after reference release preserved both errors in order.
- **Direct FFI, Bun 1.4.5 and Node 26.15.0.** With fallback disabled, the registration interruption left a stale key, cancellation in the getter admitted zero calls and a subsequent session delivered measurements and closed.

The injected errors exercise cleanup paths. They do not establish that ordinary registration fails or that a native release which itself fails frees anything.

**Close and host death, same development setup.** On Bun, closing inside a preview getter still admitted the preview and a later read. With a lease, only open and shutdown reached submission. Holding a real read after native completion and before JS delivery let shutdown finish first. Repeated close joined the same promise and released the reference once, after delivery.

In two successive Bun workers a session remained readable from the parent after termination. With ownership on the native slot, the parent could read the key before termination and received a stale reference afterwards. Its own session stayed usable. This held across two worker lifetimes each on Bun 1.4.5 and Node 26.15.0 through both direct FFI and the value interface. This checks host thread exit with a retained session, not process recovery or termination inside a native callback.

**Last pending read.** On Bun, a worker with only a direct FFI measurement outstanding exited with code 13 before delivery. A referenced message port kept it alive. Releasing the loop reference when the last waiter resumed allowed natural exit. A native wait running alongside the read would mask this failure.

## Rerunning

`bench/` holds:

- `src/lib.rs` + `shim.c`: the Rust library (plain FFI, `cc()` targets and napi module in one `cdylib`) and the `cc()` shim;
- `bench.ts`: object shapes; `matrix.ts`: scalars, strings, bytes, records; `struct.ts`: the fixed-shape struct;
- `extra/`: a second library (`src/lib.rs`), `x2.ts` (remaining scalar types, byte-pointer passing, output ownership, struct reading, callbacks), `f2.ts` (deallocator, threadsafe callback, blocking, `Worker`) and `flags.ts` (run under `--no-ffi-cc`, `--no-addons`, and as a `bun build --compile` executable);
- `async/`: the async library (`src/lib.rs`: one worker thread, every completion route, the corner-case exports), `async.ts` (routes × `lat`/`thr`/`batch`/`stress`; env `ROUTE`, `MODE`, `ASYNCX_RESULT` 0/1/2 for number/1 KB string/object, `ASYNCX_SPIN=1` or `ASYNCX_SPIN_US=<µs>` for the worker kind), `drive.ts` (every route × mode × runtime in fresh processes), `edge.ts` (corner cases, env `CASE`), `life.ts` (process lifetime with a pending job, Bun and Node), `idle.ts` (idle CPU per worker kind), `bulk.ts` (array-in, array-out route; env `B` batch size), `probe2.ts` (per-env handles in statics, slow-job lifetime; env `CASE`), `bulkn.ts` (bulk over napi, Bun and Node; env `B`), `pin.ts` (`ptr()` address stability under GC), `s.ts` (bulk string results, cancellation, terminate during a bulk batch; env `CASE`), `shutdown.ts` (async drain in a SIGTERM listener, Worker stop-join-close handshake; env `CASE`);
- `exit/`: the process-end probe (`src/lib.rs` arms every cleanup hook; `exit.mjs` ends one process one way, Bun or Node; `drive.ts` runs every runtime × ending in fresh processes);
- `design/`: the API-shape probes (`src/lib.rs`: raw-pointer and broken slab handles, a chunked-doorbell batch with a cancel flag; `design.ts` runs every cell in a fresh process; also the dual `dlopen` + `process.dlopen` probe);
- `objects/`: records out as JS objects (`src/lib.rs`: JSON text, four napi build styles, typed arrays for a JS loop, a generic tape; `objects.ts` runs every cell in a fresh process and compares each whole output with a JS reference; `retain.ts` measures what a kept `slice` keeps alive);
- `exports/gen.ts`: writes `native-api-symbols.md` from a Bun executable and a Bun source checkout at the matching `bun-v<version>` tag (`bun exports/gen.ts "$(asdf which bun)" <checkout> > ../native-api-symbols.md`); it refuses a tag that does not match the binary;
- `run.ts`: the driver.

Copy it to a scratch directory, then:

```bash
cargo rustc --release --lib --manifest-path <dir>/Cargo.toml -- -C link-arg=-undefined -C link-arg=dynamic_lookup
cargo build --release --manifest-path <dir>/extra/Cargo.toml
bun <dir>/run.ts <dir>/matrix.ts <dir>    # likewise bench.ts (STORAGE=double for packed floats); extra/x2.ts with <dir>/extra
bun <dir>/storage.ts <dir> [objects-first]
bun <dir>/strout.ts <dir>   # text-out routes ranked in one process
bun <dir>/strin.ts <dir>    # text-in routes on distinct flat strings
cargo rustc --release --lib --manifest-path <dir>/design/Cargo.toml -- -C link-arg=-undefined -C link-arg=dynamic_lookup && bun <dir>/design/design.ts <dir>/design   # handles, chunked results, cancel latency, second dlopen, dual FFI + napi load
cargo rustc --release --lib --manifest-path <dir>/objects/Cargo.toml -- -C link-arg=-undefined -C link-arg=dynamic_lookup && bun <dir>/objects/objects.ts <dir>/objects   # records out as JS objects, every route
cargo rustc --release --lib --manifest-path <dir>/trees/Cargo.toml -- -C link-arg=-undefined -C link-arg=dynamic_lookup && bun <dir>/trees/trees.ts <dir>/trees <simdjson jsonexamples dir>   # whole real documents out (the files ship in the simdjson npm package and repository)
for w in plain objectKey encodeDecode toWellFormed concatEmpty; do bun <dir>/objects/retain.ts $w; done   # slice retention, add u for non-ASCII
bun <dir>/extra/edges2.ts <dir>/extra
bun <dir>/exit/layer.ts <dir>/exit   # after building exit/ as above
CELL=<i> node <dir>/node-napi.mjs <dir>   # napi per-kind cells under Node; CELL=count first
bun <dir>/extra/{ar,sp,mv}.ts <dir>/extra [arity]
bun <dir>/extra/f2.ts <dir>/extra
bun --no-addons <dir>/extra/flags.ts <dir>/extra <dir>
cargo rustc --release --lib --manifest-path <dir>/async/Cargo.toml -- -C link-arg=-undefined -C link-arg=dynamic_lookup
bun <dir>/async/drive.ts <dir>/async      # Bun and Node; CASE=<name> bun <dir>/async/edge.ts <dir>/async for one corner case
cargo rustc --release --lib --manifest-path <dir>/exit/Cargo.toml -- -C link-arg=-undefined -C link-arg=dynamic_lookup
bun <dir>/exit/drive.ts <dir>/exit       # one JSON line per runtime × ending × repeat
```

**@deprecated** Never infer coverage from `run.ts`. On child success it keeps only the last stdout line. A planted omission on stdout (`matrix.ts`) or stderr (`x2.ts`) produced the same table and exit 0 as the clean control. Compare expected route identities from before validation with actual results and reject missing, repeated or unexpected rows. Plant a wrong value of the right type and a missing result in each checker.

Keep each timed cell in a fresh process. Cells sharing one process charge each other's garbage collection (a 1 KB copy timed 21 µs beside 1 MB cells against 0.17 µs alone). Restore native state in `setup` because every other cell's check runs first in the same process.
