# JS ↔ native boundary measurements

Use the [benchmark tables](benchmarks.md) to choose candidates or [reproduce a result](benchmarks.md#rerunning). A default needs a [public call measurement](boundary.md#verification) from selection through cleanup for the stated host, version and input class. Mark unmeasured choices `(not run)`.

> [!CAUTION]
> Reproduce a result with its exact program and inputs. Keep the measured probes in `bench/` byte-identical. Match the [export classifier](benchmarks.md#rerunning) to the runtime source layout. Never ship a probe. Before using a result, check the driver, its warning and the [counterexamples](#counterexamples-to-check-before-reusing-a-benchmark). Exclude broken cases. A changed program needs a new study and new figures.

Use the [same independent expectations](compatibility.md#proof-of-coverage) for timings and correctness. Reject a missing route and a wrong answer of the right type and size. Trace what each route checks and when it stops observing. A skipped case, printed failure or missing answer invalidates the comparison even on exit 0. Carry exclusions into recommendations wherever they appear.

For live JS memory on Bun, call `Bun.gc(true)`, then add `heapSize` and `extraMemorySize` from the same `heapStats()` sample. Measure growth across many retained items. The `bun:jsc` value `memoryUsage().current` misreported live objects here.

Compare from identical producer state. Include the incumbent, equivalent local or reduced answers, forced alternatives and automatic dispatch. Vary cold and reused calls, overflow, failure and retention when relevant. Interleave fresh process pairs with an identical-build control. Report distributions and uncertainty. Recheck rankings on fresh inputs.

## Avoidable work

Compare the full input reaching the addon for identical array calls after different prior requests. Alignment gaps count as transmitted bytes even when Rust skips them. Clear only reused gaps and count copies of nested bytes separately from the numeric arrays.

**Waiting inputs.** Compare a queued request to direct encoding of the same input. Mutate the original before inspecting the snapshot. Count explicit scratch allocations, slices and retained buffer sizes separately. At `ddf60d1` even an eight-byte floating-point subview allocated 16 KB of scratch and an eight-byte slice. At `bfdaf0a` it required only the slice. Converted lists, text, empty requests, mixed arrays and framed JSON needed neither that scratch nor a final slice. Mixed JSON encodes its text separately to avoid retaining worst-case UTF-8 capacity. These observations cover request buffers, not total memory or latency.

**Queue handoff.** Hold one place, enqueue a burst, then return each place in order. Repeat after withdrawing alternate waiters. Measure enqueue, withdrawal and drain separately. At `6d3cb08`, doubling from 8,192 to 16,384 waiters more than tripled median drain time on Bun, Node and Deno. Starting a fresh Set iterator per handoff revisits deleted entries. This measures synchronous queue work alone. Use installed calls to check FIFO under reentry and refilling.

Keep a survivor queued after one handoff. Add and withdraw one waiter repeatedly without granting the survivor. Compare live heap after collection across equal batches. On Node a saved Set iterator reduced drain time but retained memory with each batch. Link only live waiters so both withdrawal and handoff touch just their neighbors.

With 16,384 waiters, compare `6d3cb08` to `1c68ec7` across seven fresh processes per build and host, alternating order after three warmups of 1,024 calls in each process. Median drain alone fell from 32.35 to 1.20 ms on Bun, 35.28 to 0.68 ms on Node and 38.61 to 0.68 ms on Deno. Including admission, median queue time improved 7.6–11.1×, or 2.4–4.7× with alternate waiters withdrawn. A second identical build varied most on Deno (6.46 vs 9.17 ms including admission). Excludes promise continuations, encoding and native execution.

Start at the answer the caller consumes. Count crossings, passes, allocations, copies, wakeups and bytes kept alive. Separate what the contract requires from what the chosen representation requires. A full snapshot must materialize the requested output. A count can often stay at the producer. A borrowed view can eliminate a copy while retaining an entire allocation. A measured best time is no physical lower bound.

For 10× lower latency, the change must remove 90% of the original elapsed time. For 100× it must remove 99%. If the unchanged work on the critical path already exceeds the target, change where the answer is computed or what crosses. Preserve the requested result. Do not sum overlapping stages.

Compare automatic selection with the best eligible fixed path on fresh inputs. Include the cost of deciding, cache misses, transitions under pressure, tail latency under contention and recovery after pressure drops. Keep inputs and promised effects equal. Discard a shortcut that changes the answer or leaves extra work for the caller. Report trade-offs where no path wins across [all relevant costs](boundary.md#verification).

For Wasm, separate compilation, instantiation and calls on a live instance. Count transfers across memories, growth and retained pages. Compare with native calls under the same permissions and delivery guarantees. No default target ranking (not run).

**Event loop under a burst.** Submit all calls in one turn, then time every following turn of the host until the last answer. At `a153193` 2,000 answers of 200 rows blocked one turn for 61 ms on Bun 1.5.0, 120 ms on Node 26.15.1 and 99 ms on Deno 2.9.9 (macOS arm64, release build, one run each). Rust signals once per filled queue, so a delivery that stops early must schedule its own return. With 2 ms per turn, 10,000 one-row answers blocked for 2.6, 8.5 and 5.7 ms against 12, 38 and 26 ms in one piece (medians of nine alternating pairs under heavy foreign load). The 2,000 larger answers took longer in total on Bun and Node. Their best runs were 149 against 105 ms and 200 against 178 ms. The load makes these numbers unfit for ranking hosts.

On Wasm a function that asks JavaScript in a loop chained microtasks. 20,000 questions gave a 1 ms timer no turn on any host. Budget the whole turn, never the single step.

## Ordered delivery

**Finite model, 2026-12-20.** For [ordered streams](boundary.md#closing-with-work-in-flight), take three results of sizes 1, 2 and 1 with room for two bytes. Hold the last result first. The first fits and drains. The middle now needs two bytes and only one is free. The last cannot drain before the middle. Reserving for the first alone still allows this stall.

Compare all orders of three results of one or two bytes each, with one to three slots and byte limits from the largest result to their sum. Admit the first fitting offer, retry skipped offers and immediately drain the contiguous prefix. Stop when no offer fits or all results drain. Count each held result against both limits.

| Admission rule | Stalls in 522 cases | First offer admitted first |
|---|---:|---:|
| Admit anything that fits | 299 | 522 |
| Also protect the next result | 10 | 334 |
| Reserve all missing predecessors together | 0 | 270 |
| Leave room for each predecessor in turn | 0 | 326 |

For the last rule, scan backwards including the proposed result. Subtract held items and bytes from capacity. Each missing result must fit what remains because earlier results can drain before it starts. Independently enumerating all completion orders under the same limits gave 326 cases with a legal order starting with the first offer. This assumes known sizes, independent production and immediate consumption. The model measures neither throughput nor worker availability. A more expensive check can lose despite admitting more work.

## Release exposure

Identify the JS, native and Wasm artifacts in each build. Benchmark the same call with the [exposure option](boundary.md#release-exposure) off and on. Hold inputs, permissions and promised results fixed. Include automatic selection, forced paths and failure.

Report [cost](boundary.md#verification), lost routes and which names, operation links, signatures and layouts each artifact reveals alone and together. Repeat with a second operation that shares a withheld detail. Fewer symbols or bytes alone cannot prove less exposure. The [benchmark tables](benchmarks.md) omit this comparison.

**Control, macOS arm64, 2026-12-19.** In one release-profile development bridge, all four names in the generated FFI table occurred in the native bytes and external definitions. Bun 1.4.5 bound all four and read the ABI. The binary also exported two other C operations and the addon registration function. The byte-identical addon exposed two callable properties and an ABI constant on Bun and Node 26.15.1. Those property names were absent from the external definitions. Both addons reported the same ABI and evaluated an empty batch. Checking either table alone misses part of the interface. This is a visibility check on a development artifact. No exposure or performance gain measured.

## Counterexamples to check before reusing a benchmark

### Async results and cancellation

**@deprecated** for the claims below. The [async timings](benchmarks.md#async-completion-routes) describe the archived programs only. These limits follow from the source at `a0d5d01` (read 2026-12-20).

| Claim | What escapes the check | Evidence needed |
|---|---|---|
| Every bulk write ran | [FFI](../bench/async/bulk.ts) and [napi](../bench/async/bulkn.ts) skip comparison at batch size one. Other sizes reuse the first batch's warm-up output. | Change inputs or poison destinations after warm-up. Omit the first measured write and require failure even for one element. |
| Early results are usable | [Chunk delivery](../bench/design/design.ts) timestamps the first callback and inspects values only after the terminal one. | Read the published prefix before allowing another write. |
| Correct value | [Per-job](../bench/async/async.ts) checks skip object field `b` and accept any string of the expected length. [Bulk strings](../bench/async/s.ts) check lengths or just the final offset. | Change a middle field, an interior offset and one character without changing the total size. Check the delivered values. |
| Exactly one completion | The duplicate counter sees only paths through `settle`. A promise can hide a second completion. The cancel case samples after 500 ms and checks only the first slot beyond the completed prefix. | Count producer completions and deliveries per request through drain. Check all promised untouched bytes after last access. |
| Independent cancellation | [Design](../bench/design/src/lib.rs) shares a callback and resets one stop flag on every run. The [bulk worker](../bench/async/src/lib.rs) also reads one flag across batches. | [Overlap independent calls](boundary.md#verification) and check stop, delivery and release separately. |
| Idle CPU | [The sample](../bench/async/idle.ts) starts 20 ms after submission without observing completion. | Observe the final drain before starting the CPU interval. |
| Safe termination | [Worker handshakes](../bench/async/shutdown.ts) record replies but wait a fixed time after requesting termination. [Awaiting termination](../bench/async/s.ts) alone still cannot establish native last access. | Observe shutdown and final access from a surviving owner before reuse. |

With the archived checks alone, two blank outputs yielded zero errors at batch size one and two errors at size two in both drivers. Changing only `b` passed where changing `a` failed. With one completed item, `[1, 0, 9]` counted as untouched after completion just like `[1, 0, 0]`. These are counterexamples to the checks. They say nothing about how often native writes fail.

### String retention

**@deprecated** `bench/objects/retain.ts` reports allocator usage. Compare live heap growth instead. Assignment to `{}` lost the key `__proto__`. A default UTF-8 round trip lost leading U+FEFF and replaced a lone surrogate. A computed property `Object.keys({ [s]: 1 })[0]` preserved each of those strings, NUL, an integer key and the empty string.

On Bun 1.4.5, macOS arm64 (2026-12-19), decode 8,000,000 repeats of one character plus a counter from UTF-8. Keep `slice(3, 11)` from each new parent. Compare with keeping the same text independently. Check every retained value. Two fresh processes per case, order reversed, gave the same rounded sums after full GC.

| Retained result | Reported heap + extra memory after 1, 10, 20 parents, MB rounded |
|---|---|
| Slice or `concat("")` | `y` 16, 153, 305. `é` 31, 305, 611. |
| `toWellFormed()` | `y` 16, 153, 305. `é` 0, 0, 0. |
| Independent text, computed key or UTF-8 round trip | Both 0, 0, 0. |

Engine counters can differ from physical memory. Zero means less than half a megabyte. Neither `toWellFormed()` nor key conversion guarantees independent storage across engines.

### Pointer, handle and tree controls

These are correctness probes on macOS arm64, Bun 1.4.5, 2026-12-12. The handle and tree cases use the unchanged benchmark libraries. The probes say nothing about the speed of a corrected implementation.

**Pointer stability.** For each length from 1 through 2048 elements, construct a fresh `Uint8Array`, `Uint16Array`, `Uint32Array`, `Float64Array` or `BigUint64Array`. Compare two consecutive `bun:ffi` `ptr(view)` reads before and two after reading `view.buffer.byteLength`. Repeat with `void view.buffer` before the first pointer. Check the byte length and repeat each case twice. Never dereference the old address.

For each type the pairs agreed internally. Across the first buffer access the address changed at lengths 1–1000 and stayed the same at 1001–2048. With the buffer accessed first it stayed the same throughout. Keeping the view alive did not prevent the change. This tests one operation on fresh arrays, without transfer, resize or concurrent access. The GC probe in `async/pin.ts` tests a different hazard. Test suggested by [OpenTUI's FFI guidance](https://github.com/anomalyco/opentui/blob/main/AGENTS.md) (read 2026-12-12).

**Handle validity.** Run the release `design` library twice in fresh processes. Before any allocation, `slab_get(0)` returned 0. For `h = slab_new(42)`, both `h` and `h + 0.5` read 42. Fill the remaining slots with `slab_new(i)` for 1 ≤ i < 1024. The first handle still read 42. One more allocation `b = slab_new(88)` made it read NaN without a close. Closing `b` returned 0, reading it returned NaN and a second close returned −1. Yet reading `b + 1048576` after close returned 88. Both runs agreed. The benchmark casts to integer, cycles through slots and compares generations without checking occupancy.

**Tree fidelity.** [Build `trees`](benchmarks.md#rerunning). Save `JSON.stringify(JSON.parse(input))` for each row as `<name>.json` and run `CELL=<route>:<name> bun bench/trees/trees.ts <built trees dir> <input dir>` twice in fresh processes. Read the final `ok` field even on exit 0. Both runs gave the same comparison against `JSON.stringify(JSON.parse(text))`.

| Input | `plant` (delete first key) | `json_text` | `tape` | `tape_atom` | `napi` |
|---|---|---|---|---|---|
| `{"3":"\u0000","20":"ñ日😀","k":"a"}` | false | true | true | true | true |
| `{"__proto__":{"k":1}}` | false | true | false | false | true |
| `{"k":"\ufeffa","next":"b"}` | false | true | false | false | true |
| `{"\ufeffa":1,"b":2}` | false | true | false | false | true |

In isolation, assignment to `__proto__` on `{}` with an object value changed its prototype and created no own key. Defining a data property preserved both. Decoding UTF-8 for `"\ufeffa\0ñ日😀"` round-tripped only with `ignoreBOM: true` in the default vs explicit comparison. Losing the first code unit also shifts subsequent slices. Stringification alone misses prototype and signed-zero differences.

### Complete replies

**Terminal UI, isolated macOS arm64 trial (2026-12-26).** With generated calls the lab owns the captured frame and applies only changed arguments. The binding owns reply collection. Compare TypeScript and Rust through the same navigation and seeded input sequence. Test selection separately from frame text. Block a later field during writeback and require unchanged state followed by a successful action.

**Separate the paired driver from the interactive launcher.** With the packed library at `19d4f5c`, withholding dispatch in the Rust driver stopped opening, key presses, string and byte input, structured actions, logic, frame reads and selection reads at their respective calls. Restoring each call restored progress. The interactive launcher uses the renderer directly. In a pseudo-terminal, answer the Kitty query and send Ctrl+C there or after the first synchronized frame. Original and trial both popped keyboard mode, restored the screen and exited normally. Early exit can precede painting. The echoed launch command can contain the screen name before the renderer starts.

To interrupt a real frame read, fail allocation only above the inline buffer and require the fault to fire. Height alone did not force collection. At 1200 × 100 the request was 43,400 bytes. The error retained uncertainty and its cause. Both labs returned the original rows afterwards. Closing one refused its next read and preserved the other's answer. This checks continued use, not the time at which native memory was reclaimed.

**Handwritten UUID bridge, isolated macOS arm64 trial (2026-12-26).** Withhold only `copy_reply` on a valid two-byte collection. The independent writer still returned two. The delegated writer returned zero, preserved both sentinel bytes and blocked a sibling dispatch until discard. With the writer restored, collection consumed the claim once. Verify the next generator ID after growing a short reply. Matching only the first answer misses resubmission. The generated service removes this slot entirely. Repeat the caller checks there with an answer above its own inline capacity.

**Generated UUID service.** The previous table lacked the type fingerprint and failed before opening. Regenerate it with the producer. On each route require the entire sequence of 1,024 generator IDs and the next ID after collection. Separately lose the oversized answer during allocation. The next ID must still be 1,024. This rules out both skipped dispatch and replay.

**Isolated bridge, macOS arm64 (2026-12-26).** With the packed library at `19d4f5c`, Bun and Node 26 passed conversion and both sequences above on their default and fallback debug routes. Withdrawing package opening blocked the ordinary loader. Withdrawing dispatch alone blocked both synchronous calls after a successful open. The JS archive validator rejected native payloads and dependencies by policy and accepted the trial build. This tests the isolated service, not a released package.

Both trials covered debug and release with forced FFI and Node-API on Bun 1.5.0, Node 26.15.1 and Deno 2.9.10, plus Node-API on Node 22.23.4 and 24.24.0. Automatic selection passed the same conversion and batch corpus on each host. Only Bun and Node 26 exercised automatic fallback. This establishes local compatibility, not adoption or speed.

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

**Table identity (Bun 1.5.0, 2026-12-20).** Two simultaneous opens of the same file reported one table identity. A byte copy reported another. Override just the value adapter's identity during open, measurement and shutdown. It received three submissions before the owner check and none afterwards. Direct FFI delivered all three. With matching identity the value adapter still received all three. Identity distinguishes loaded tables, not malicious code in the process.

### Native initialization

Count worker loader calls separately from library initializers. A shared image can initialize once across repeated opens. Check each answer in declaration order with repeated symbols interleaved among distinct ones. Use conflicting signatures on a variadic function to expose accidental alias sharing.

**A failed bind can run code (macOS arm64, 2026-12-20).** A C library wrote one marker from its initializer and a second from an integer function returning 17. In fresh processes Bun 1.5.0, Node 26.15.1 and Deno 2.9.9 delivered both markers and 17. Requesting a missing symbol in that library produced the first marker before throwing on all three. A missing file produced neither marker. Node gave `ERR_FFI_CALL_FAILED` for both failures. Two runs agreed. No claim about unloading or other libraries follows.

Check the delivered value independently of entry. With `result` and `returns` but no `return` on Node, both markers survived and JS received `undefined`. Adding `return: "int32"` restored 17. Keep the missing path inside the permitted directory. With permission for the original file alone, Deno rejected the other path before file discovery.

### Runtime permissions

**File reads are a separate capability (2026-12-20).** With the batch binary outside the readable client directory, Deno 2.9.9 and Node 26.15.1 permitted direct FFI and the exact addon via `process.dlopen` under the corresponding native grants. The ABI read and empty batch succeeded. `createRequire` failed resolving the same addon and a separate file check stopped both routes. On Node the client directory was readable. On Deno the grants named the two binaries and prompts were disabled.

**Deno checks the file (2.9.9, same platform and date).** In a bundled development client with both files readable and prompts disabled, vary [FFI permission](https://docs.deno.com/runtime/fundamentals/node/#use-packages-with-native-addons) for the addon and shared library. With both grants or the addon alone, automatic open delivered via Node-API. With only the library it delivered via FFI. With neither it returned two denials. Forced opens succeeded exactly for the granted files. Each success converted the known identifier, returned an empty batch, closed twice and rejected both methods afterwards. Two fresh runs per case agreed. These calls exercise the existing bridge, not the proposed selector.

**Revocation can leave a callable binding.** With the marker library on that Deno build, revoke the file grant after opening. The permission query changed from granted to prompt. A fresh open failed with `NotCapable`, yet the original call still returned 17. Without revocation both returned 17. Two runs agreed. Treat [current authority](boundary.md#binding-and-execution) separately from a cached open.

**Reopening the client can also succeed after revocation.** Force each route in the bundled Deno bridge above. After revoking its sole file grant, both the original permission status and a fresh [synchronous query](https://docs.deno.com/api/deno/permissions/#Deno.Permissions) reported `prompt`. Both existing services still converted the known identifier and evaluated the empty batch. Opening again failed with `NotCapable` for direct FFI but succeeded for Node-API, including both calls. Keeping the grant allowed both opens on both routes. Two fresh runs per case agreed. A new service need not load a new binary.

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

#### Metadata reads

On the previous development build (2026-12-20), open the FFI and addon adapters separately on Bun 1.5.0 and Node 26.15.1. All four returned 209 own keys. Capturing just the two readers on a separate object preserved the matrix and every listed single-key answer. This reduces what the client can access. The host still constructed its exports.

On the ordinary Bun path and Node with addons or FFI disabled separately, groups and labels agreed for all 17 keys. Two also had recorded fields, absent from the matrix. Unknown keys including `__proto__` and `constructor` returned unavailable groups and unchecked labels. Mutating either reply left the next read unchanged. Sharing JS replies would leak writes across callers. A generated table alone would bypass [binary freshness](#runtime-permissions).

On the previous binary, separate FFI and addon opens on both hosts echoed all listed identifiers. Appending a null character and suffix to a known identifier preserved the full string and returned no available group. A lone high surrogate, a lone low surrogate and U+FFFD all came back as U+FFFD. This compares the adapters' string conversion. The echo cannot identify the original JS key.

#### General binding

Resolve the development interface with its package settings in TypeScript 6.0.3 (2026-12-20). Of 137 top-level keys, 22 came from other files. Seven required construction, two required a nested `.open` and one call was optional. On the previous development build both nested owners were themselves functions. A top-level function check would still pass if their static methods disappeared.

On the same configured project, TypeScript 7.1.2 lacked root `createProgram`. Its `typescript/sync` entry opened the project on Node 26.15.1 but failed reading the child pipe descriptor on Bun 1.5.0 (macOS arm64). `typescript/async` opened it on both. On Bun each name, optional flag, call and construct signature count and presence of `.open` matched 6.0.3. This compares roles only, not parameter or result types.

In an isolated project with that async checker, remove the base of a declared service. The checker kept `read`, lost inherited `release` and returned false for `isErrorType()`. With `skipLibCheck` on, semantic diagnostics missed the loss. With it off, checking the importing TS file still missed it. Including the declaring file exposed TS2307. Restoring the base cleared it. A separate invalid declaration caused TS2304 only in the project-wide comparison.

Following all properties reached 319 call or construct paths, including string methods on instance data. Skipping three synthesized prototype edges left 137, including both static factories. The producer declarations had 210 value exports. All required roles matched, yet [direct assignment failed on 60 root keys](#binding-type-differences).

On copies of the previous binding from Bun 1.5.0 and Node 26.15.1 with addons or FFI disabled separately on Node, the [client-derived check](boundary.md#resolving-the-interface) rejected each required omission, each constructor replaced by an arrow and each static factory replaced by a bare function. Omitting the optional call succeeded. All requested top-level slots were writable and the object had 72 extra own keys. Checking once and then exposing the object would allow replacement.

An ordinary mapped description accepted omission of the optional key. Requiring each description and deriving presence separately rejected that omission, wrong presence, an omitted inherited constructor, a call replacing `new` and a missing `.open` (TS2344). The complete roles compiled. A separate constructor with a static method required both roles. These checks cover the description, independent of which members exist at runtime.

On Bun 1.5.0 and Node 26.15.1 the [constructibility check](boundary.md#resolving-the-interface) accepted the declared constructors, a class, its bound form and a proxy around the class. It rejected an arrow, concise method, async function and generator. Neither the monitored constructor nor its property trap ran. Replacing the probe proxy with an ordinary function triggered a property read. This checks support for `new` only.

#### Binding type differences

The general binding and previous producer declarations share some types. TypeScript 6.0.3 rejected 61 assignments under the client settings, counting a static method and its parent. Checking [argument tuples and results](boundary.md#matching-a-call) explained all 60 affected roots. Arguments alone failed on 36 paths, results alone on 13 and both on 11. A wrong literal failed and its matching control compiled.

**Arguments.** At direct calls in the adapter package, 26 of the 47 affected paths already supplied compatible values, including owned buffers and explicit nulls. On the other 21, varying only the producer input type resolved 16 with readonly sequences, three with enum wire literals and one with both. The last passes a previously returned handle back to its owner. Mapping its fields cannot prove its identity. These observations cover those call sites, not every allowed invocation.

**Results.** Of 24 paths, seven differed on element absence, narrower strings or returned services. The other 17 encountered `unknown`. Three used JSON values. For the other 14, substituting the Rust task's JS result in the compiler resolved eight. Two still needed narrower tags and four returned handles with their own argument or reply differences. For example, two routes return the same reader whose chunk method declares `unknown` but writes a buffer.

**Runtime controls (2026-12-20).** Previous development build on Bun 1.5.0 and Node 26.15.1 with addons or FFI disabled separately on Node. A frozen array and its mutable copy both gave two strings around an own null element. The declaration also allowed undefined. The installed Rust writer converts the absent element to null. A nonzero-offset byte view produced the same fingerprint as its exact buffer copy and a different one from the full allocation. Overwriting the input immediately after the ordinary queued update preserved the original answer.

**Constructor escape on those bindings.** A trial wrapper refused construction after its admission flag closed. Sharing the host prototype still let the child construct another usable instance through `constructor`. With a private instance and separate public prototype, both constructor paths and a detached method refused after close. The accepted operation completed. The child retained public subclass identity but lost native `instanceof`. This tests wrapper design, not native shutdown.

#### Loader and generator controls

**Reporting can lose a usable binding (same hosts, macOS arm64).** Normal opens refused the library after a lockfile change. With the previous build explicitly selected, deny only the value shim on Bun by throwing at its addon load. On Node run with `--no-addons`. In fresh processes load twice and vary only the first fallback warning.

| Reporter | Bun source entry | Node distribution entry |
|---|---|---|
| Returns | One warning, same binding | One warning, same binding |
| Reenters once | Two warnings, same binding | Two warnings, same binding |
| Throws once | First call threw the injected error. Second warned again and delivered. | Both threw the same cached aggregate containing the injected error. |

Bun attempted the shim once per process. Duplicate warnings alone cannot count native loads. The source reports before assigning the cache. The distribution catches the report inside the fallback attempt. These are different loaders with an injected reporter fault. Neither result verifies a rebuilt library.

**Independent bridge control.** With both release files present on Bun 1.5.0, use fresh processes for automatic, FFI-only and addon-only opens with and without `--no-addons`. Automatic chose FFI in both settings. Only the restricted addon failed (`ERR_DLOPEN_DISABLED`). Each success converted the known identifier, returned an empty batch, tolerated two closes and rejected both methods after close. Apply [permission failures](#runtime-permissions) to the dependencies actually used.

**A partial guard can accept an incomplete binding (2026-12-20).** Compare the required members of the development TS interface, including inherited ones, with both Node-API guards. On Bun 1.5.0 the guards accepted an earlier addon's intact exports. Remove one property at a time from copies of its descriptors. The guards rejected a missing metadata matrix reader but accepted a missing single-key reader and other omissions. This checks the guards in isolation. The normal loader refused the old file on freshness grounds. No missing export was observed in that file.

With the fresh library, withholding the single-key reader only on FFI left the matrix callable and the missing reader cached. Checking the declared roles before either route returns rejects this host and recovers both readers through the addon. Separately, omitting each required root from either host failed validation. These checks cover member availability, not argument or result conversion.

**Removed openers.** The records below that name `openBinding`, `openBindingAsync` or two helpers, one sync and one async, measured public functions that no longer exist. They retried after any ordinary throw. Their results still apply to any loader that does the same.

**Installed loader control (Bun 1.4.5, 2026-12-20).** Resolve `native-boundary/open` from the sync and async caller directories. Both installed JS files had SHA-256 prefix `4d3eee6a9216`. Compare with `src/open.ts` at `815f3d1`. In each helper throw the same error before or after incrementing a counter. A forced route failed with zero or one increment respectively. With a second route that incremented and returned 13, both calls succeeded with 13 and the counts were one and two. Throwing the same error on both routes yielded one error in the installed copies and two ordered entries in the checkout. This isolates JS retry and reporting with injected loaders. No native write was observed.

**Reachable causes.** On Bun 1.4.5 (2026-12-19), both helpers in the local `native-boundary/open` build returned the injected first error by identity as `error` on a forced failure, as both `error.cause` and `error.errors[0]` on exhaustion, and as `recoveredFrom` on success through the alternate. JSON serialization of each result omitted the injected message. Checking only serialized output misses [what a JS client can read](boundary.md#release-exposure).

**Same error, different effects.** With the packed helpers at `1318cc4` on Bun 1.4.5 and Node 26.15.1 (2026-12-19), throw one error object before changing a counter, then repeat with an increment before the throw. Both sync and async helpers returned the same error on a forced route. With two routes both delivered the alternate and retained that error in both cases. The counter distinguished the effects. The error could not.

On those hosts, `Error.isError` recognized ordinary and aggregate errors. It rejected a forged prototype, an error proxy and a revoked proxy without triggering property or prototype traps. This permits preserving error identity without inspecting a loader's properties.

On both hosts and Deno 2.9.9, `isPromise` from `node:util/types` recognized a pending promise and a resolved promise from another JS context. A thenable, a proxy with throwing traps and a revoked proxy tested false without triggering the traps. This check can reject a promise returned through `unknown`. It cannot certify readiness.

**Loader failures.** Injected loaders on Bun 1.4.5 and Node 26.15.1 (2026-12-19) isolate how the helpers handle errors. They cannot establish a native leak. At `d85ab93`, the installed `native-boundary/open` JS and declarations matched the local build byte for byte. Two runs per host agreed.

- Return an unresolved promise to `openBinding`. Before resolution it reports success with that exact promise. The async entry delivers its resolved value.
- With one permitted route, refusal stops the open. With two, both helpers try the alternate even when the first throws an aggregate containing acquisition and close failures.
- Throw A, then an aggregate containing B followed by A. Both entries return the second error with B first. A getter for `errors` ran once per open. Returning an object whose `includes` reports true hid A entirely. Throwing the same error twice returned it once. Independent plain errors stayed ordered.

**Error identity.** At `7048ecb`, two consumer installations matched the local JS and declarations. Throwing an aggregate on one forced route returned the same object as throwing its first cause on one route and the aggregate on the next. Both helpers retried after clean refusal and after injected close failure. Throwing an error proxy on a forced synchronous route triggered its prototype trap.

**Attempt count.** At `1aa5efc` on the same hosts and installations, the first loader threw A. Returning B from the dependency check, throwing B there and throwing B inside the alternate produced the same summary and ordered causes. Only the last entered the alternate.

**Blocked alternate.** On Bun 1.4.5 (2026-12-19), a dependency check blocked the alternate in both installed copies. If its cause also occurred inside the loader's aggregate, only that aggregate survived. Otherwise both failures survived in order.

**Dependency check.** At `f8b49c6`, two installations matched the local JS and declarations. On Bun 1.4.5 and Node 26.15.1 (2026-12-19), returning `null`, `false`, `0` or `""` after a first refusal opened the alternate just like `undefined`. An object or promise became the second cause. Returning or throwing an error blocked entry. A forced route or successful first open skipped the check. The malformed returns were injected in JS.

**Incompatible loader contracts.** In two clients at `deb0ca9`, both installed helpers accepted a returned refusal object as a binding. Throwing triggered fallback. Both loaders ran when they tried to call a missing callback. Neither reached the simulated acquisition if the callback came first. Both reached it if the callback came last.

Static imports of a missing export or subpath failed before the client ran. Importing the installed name reached the loader. These checks used new client code with old packages and injected JS loaders on Bun 1.4.5 and Node 26.15.1 (2026-12-19).

**Package self-reference.** With the local packer at `9952716`, a synthetic `open.js` re-exported a value from a private sibling. The archive omitted the sibling. Node 26.15.1 still returned the value inside the source package. Removing only its enclosing manifest changed `import.meta.resolve` from the source build to the installed entry. Node and Bun 1.4.5 then failed on the missing file. Adding only that file to the installation restored both calls without enabling a direct package subpath import (2026-12-19). This isolates module resolution. The shipped loader was not the fixture.

**Embedded loaders.** On the same hosts, Bun built minified ESM clients with static named imports. Each used an installed sync or async helper or a stub with only its proposed replacement name. Matching pairs entered the loader once. A missing export stopped the build for embedded imports and stopped startup for external imports. Swapping packages after a successful build stopped the external client. The embedded client still ran its original loader. This checks linking only. Neither probe acquired native resources.

**Route capture and async handoff.** At `3d3632b`, two installations matched the local JS and declarations. Injected loaders on Bun 1.4.5 and Node 26.15.1 (2026-12-19) gave the following results. No native resource was acquired.

- Replace the first slot with a getter that returns the original route and rewrites the second slot. After refusal both helpers entered the replacement. With ordinary slots both entered the requested alternate.
- Return a binding with a throwing `then` getter from an async loader. One getter read caused a second open. The result reported success with the alternate. Returning the same binding inside a plain object, returning a symbol or removing the getter each took one open and delivered the first result.

**Reentry during acquisition.** In two Bun 1.4.5 runs (2026-12-19), a bundled client used the installed selector with one permitted route. An injected loader called the same synchronous open once before returning. The nested call got a second binding. The outer call overwrote it with its own binding or failure. The next call saw the outer result. Without reentry each case entered the loader once. No native resource was acquired.

**Reentry across readers.** On Bun, open the same host through a second reader during shim loading. Reserving only the first reader allowed two shim loads and two successful handoffs. Reserve the shared registration before loading. Require one load, immediate refusal of the nested request and successful reuse by both readers after publication.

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

A three-byte subview of a 64-byte buffer reported 42 after shadowing `byteLength` on the view. The intrinsic typed array getter still returned three on both hosts. This distinguishes [three possible lengths](compatibility.md#foreign-calls) without passing invalid lengths to native code. It establishes no reachability through a caller that allocates its own private views.

**Generator controls at `1a0793b`.** With an explicit unmangled C function taking and returning `u32`, selecting `read_word` generated parseable TS. Selecting `r#type` emitted an invalid unquoted key. Selecting `type` instead reported a missing declaration.

With that generator, pass a fixed unmangled C function taking a byte pointer. Import the emitted Bun table and call `viewSource`. A `u32` or named opaque pointer result yields one wrapper. Naming the function `__proto__` yields no own key and no wrapper. Results of `*mut u8` or `*const u32` emit `buffer`, which Bun rejects for missing bounds. An unsupported `f32` fails generation. Two runs on the same Bun host, no native invocation.

**Compiled control.** On macOS arm64 (2026-12-19), a Rust library exported `r#type` and `__proto__` adding one and two respectively. With computed keys, both `type` and `__proto__` were own properties of the table and the loaded functions on Bun 1.4.5, Node 26.15.1 and Deno 2.9.9. Input 1 returned 2 and 3.

On macOS arm64, register `getenv` without invoking it. At `1a0793b` the generator emitted `ptr` for both opaque argument and result. Node 26.15.1 accepted both. Deno 2.9.9 rejected either position independently. Both accepted `pointer` and rejected a bogus argument in two runs each. Both registered `buffer` in either position with `pointer` in the other. Registration proves no ownership. A [Deno buffer result](https://docs.deno.com/runtime/fundamentals/ffi/#supported-types) represents a pointer or null (read 2026-12-19).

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

**Nested opens.** On the same hosts with the packed helpers at `a4272a2`, force the last module above inside a loader and rethrow its error. Repeat by throwing that exact object without instantiating. Both outer helpers failed with one route and delivered the alternate once with two. The imported byte was 88 after initialization and 0 in the control. Forcing only the inner route leaves the [outer retry](boundary.md#opening-a-binding) intact.

**The same names can carry different values.** Two fresh runs per host on macOS arm64 (2026-12-20, Bun 1.5.0, Node 26.15.1, Deno 2.9.9) used small WAT modules. The [JS import and export lists](https://www.w3.org/TR/wasm-js-api-2/#modules) showed the same names and kinds throughout. Each `read` passed its argument to JS, then added one to the reply in Wasm.

- With `i32`, JS received 17, returned 22 and the caller got 23. With `i64` both sides used BigInt. Changing just the import result to `i64` and narrowing back to `i32` inside the module kept the export type. Instantiation succeeded and JS received 17 **before** the Number reply caused a TypeError.
- Returning `Promise.resolve(22)` to the synchronous `i32` import delivered **1** to the caller without throwing. Entry and a numeric result can both survive a broken callback.
- With a one-page unshared memory, the original view over `memory.buffer` kept 65,536 bytes on the ordinary call and fell to zero after growth inside JS. Both delivered 23. A data segment followed by a startup trap left byte 88 without entering JS on all three hosts.

### Lifecycle sources

Follow each rule to the failure it prevents. The [Asupersync source](https://github.com/Dicklesworthstone/asupersync/tree/fcffa932) links use revision `fcffa932` (read 2026-12-19). **Beacon** is a private reference for job control. Its revision, locations and study notes are under that alias in `.private/consumers.md` where available.

| Boundary decision | Evidence and its limits |
|---|---|
| [Reserve before publishing](boundary.md#closing-with-work-in-flight) | Asupersync [reserves a spawn](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/record/region.rs#L882-L898), [carries the reservation with the request](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/record/region.rs#L923-L971) and [serializes admission with close](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/record/region.rs#L1875-L1896). Otherwise close can miss work between dequeue and registration. [Zero pending spawns](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/record/region.rs#L1851-L1859) alone cannot replace [close notification](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/cx/scope.rs#L946-L951). |
| [Bound nested calls](boundary.md#execution-and-lifetime) | [Budget composition](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/types/budget.rs#L9-L25) tightens deadlines and quotas. Check [`Budget::INFINITE`](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/types/budget.rs#L220-L258) for the initial priority. Applying a limit to each child still lets siblings overspend it together. |
| [Preserve causes](boundary.md#closing-with-work-in-flight) and [effects](boundary.md#when-another-attempt-is-safe) | [Outcome aggregation](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/types/outcome.rs#L562-L582) can keep just one of two errors. Reversing their order can hide a cleanup failure. Severity alone cannot establish whether a write committed. |
| [Keep the issuing table and executor](boundary.md#handle-arguments) | Compare [generation reuse](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/types/wasm_abi.rs#L1279-L1304), [cancel and join](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/types/wasm_abi.rs#L2044-L2140) and [scope close](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/types/wasm_abi.rs#L1822-L1877) with the [independent host work below](#task-records-and-host-work). A generation is local to a table. Retiring a record cannot end another executor's borrow. |
| [Keep job control with the runtime](boundary.md#who-decides-what) | Beacon's design separates a pending request from accepted work. A stop can cross acceptance. Its binding can release a receipt before the worker exits. The receipt alone proves neither job completion nor safe reuse. |
| [Separate observation from consumption](boundary.md#delivery-and-observation) | Beacon's contract permits repeated observation of one completion. Its event reader retains an unacknowledged event. A recorded publication between read and subscribe went unseen. That case covers registration order only. |

To find moved code, open the pinned revision and search the current tree for the enclosing symbol or heading. Compare the same failure before updating a citation. Keep the revision, location and limits with the evidence. Flag inaccessible evidence and explain the rule without relying on private access.

### Cancellation across the boundary

**Keep the input until capacity is yours.** In Asupersync (read 2026-12-20), dropping a pending [send](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/channel/mpsc.rs#L751-L780) can drop the value. Reserving first leaves the value with the caller. [Commit can still fail](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/channel/mpsc.rs#L1671-L1714) if the receiver disappears. Dropping an [unused permit](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/src/channel/mpsc.rs#L1768-L1777) returns capacity. Check the input and the slot independently.

Beacon's direct and addon paths share [byte and item limits](boundary.md#closing-with-work-in-flight) per native table. Both reserve capacity, storage, receipt and notification before copying. Overwriting both JS buffers immediately after submission preserved the original catalog on both paths (Bun 1.5.0, 2026-12-20).

On the same host, filling either limit through one path blocked the other in both directions. Empty reads still worked at the byte limit. Both paths closed real sessions with all ordinary slots occupied. Releasing receipts restored admission after worker exit. These checks cover input snapshots and pending calls. They do not measure total native memory or establish optimal limits.

**Count stop requests at the recipient.** On Bun 1.5.0 (2026-12-20), hold a cursor read and a separate session pull pending through Beacon's JS adapters. Both forwarded ordinary abort once and neither forwarded it after settlement. Stopping propagation in an earlier listener suppressed the cursor stop, yet JS still reported cancellation after the read returned. A synthetic abort event triggered both adapters. Passing a private dependent signal to each restored both distinctions.

These controls exercised the wrappers with controlled destinations. They establish neither worker termination nor lost production data. Injecting a throwing first stop listener skipped the second on a shared token. The ordinary pull creates a token per wait. Injecting a failed cursor close hid the preceding read failure or abort. The native close task drops the reader and returns success, so this tests error handling only.

### When a poll advances

Compare two fresh sessions on the same scripted turn through Beacon's Bun development binding (1.5.0, 2026-12-20). Keep both replies on one. Ignore the first reply on the other. The control delivered a reasoning delta then a model chunk. The next poll on the second session also delivered the model chunk. Rust advances before JS conversion. Both terminal histories contained the delta, but polling after the terminal returned an error.

Requesting cancellation after one step returned a request event. The next poll delivered acknowledgement and a cancelled terminal result. Stopping all polls on request would strand that result. This fixture exercises [ordered commands](boundary.md#ordered-operations), not the separate reader that retains an event until [acknowledgement](boundary.md#delivery-and-observation).

### Task records and host work

The [Asupersync demo](https://dicklesworthstone.github.io/asupersync/asupersync_web_demo.html) separates a Wasm task record from JS execution. These are raw export checks on Bun 1.4.5 with the [demo binary](https://dicklesworthstone.github.io/asupersync/packages/browser-core/asupersync_bg.wasm) (SHA-256 prefix `690f4b07feac`, 2026-12-19). The [source revision](#lifecycle-sources) alone cannot identify the deployed binary. Compare the digest before reusing these results.

- **Owner.** Instantiate the module twice with separate memories. Both first child scopes had identical serialized handles. Closing B with A's bytes closed B alone, just like using B's own bytes. B rejected a wrong ABI major before close and rejected its stale handle after slot reuse. Compatibility and generation checks both worked but could not identify the [issuing table](boundary.md#handle-arguments).
- **Completion.** Queue an independent `MessageChannel` message alongside a task. It arrived after `task_cancel`, after joining with a supplied cancellation outcome and after closing the parent in separate runs. Parent close invalidated the child while a sibling remained usable. Waiting for the message before joining reversed the order. The ledger had no ownership of that port.

Check what the executor controls. At `fcffa932` the [local Rust executor](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/asupersync-browser-core/src/local.rs) polls its own futures and drops them on cancellation. The [bridge](https://github.com/Dicklesworthstone/asupersync/blob/fcffa932/asupersync-browser-core/src/lib.rs) rejects caller-supplied joins for those futures and aborts registered fetches outside the registry borrow. These are source observations. The port check measures neither path nor browser performance.

### Installed entry points

**Check JS and types independently (2026-12-20).** In a scratch package, re-export the same `openBinding` through two entries and a type-only union through one. Install the unpacked archive outside the checkout. With Bun 1.5.0 `build --library --target=node --splitting` and the export map extended for the second entry, both imports shared the function on Bun, Node 26.15.1 and Deno 2.9.9 on macOS arm64. Strict NodeNext in TypeScript 7.1.2 preserved numeric inference and rejected an empty route list, async result and unknown union member.

Withhold one file at a time. Removing the shared JS chunk broke Node resolution while types passed. Removing either private declaration broke type resolution (TS2307) while Node passed. The type-only file had no JS counterpart.

With the shared function alone, copying the entire ordinary compiler output left extensionless imports unresolved on Node, Deno and strict NodeNext. Mapping a private `#lib/*` import worked until the Bun client redirected it in `paths`. Independent Bun bundles produced distinct functions. A split tsdown 0.23.9 build also preserved identity with adjusted entry names. These are packaging controls, not evidence about a future factory or its cost.

### Installed binding clients

Before compiling an isolated consumer, resolve its workspace imports and vendored library to real paths inside the copy. A shared dependency directory can silently redirect both to the live checkout. Keep build caches and output directories private to the copy. Verify each native input against its recorded patch before starting the release build.

**Service protocol (macOS arm64, 2026-12-26).** With inherited generation disabled, the installed source dependencies passed the service's request schema and session replay tests, including refusal of incomplete history. These exercise protocol behavior, not generated TypeScript readers. Cold test compilation exceeded the routine budget. Report it separately even when running the resulting tests is fast.

**Service dependency removal (macOS arm64, 2026-12-26).** Resolve each migrated package with `cargo tree --locked -p <package> -e normal,build`, then include `dev` separately. Repeat with the launcher's exact target and feature flags. Require the intended root and replacement in each graph before checking for both `ts-rs` and `ts-rs-macros`. Invert surviving edges to find who still needs the trait. A workspace lockfile cannot tell which caller pays for it.

The release graph and database test graph both retain the external protocol without either legacy crate. The inherited derive accepts annotations without emitting trait implementations. The manual implementation is disabled. The previous generator reached the release graph and entered the database graph through development edges alone. This comparison proves removal, not adoption. Check freshness before embedding the combined library. A development addon cannot establish what the CLI loads.

**Independent development service (Bun, macOS arm64, 2026-12-26).** Rust service module names matched the emitted tables and each table symbol matched a native export in both directions. The joined client alone omits the independently opened syntax highlighter. With the packed binding and addons disabled, the downstream reader located the function name after a comment containing a non-BMP character. Withhold just that dispatch and the reader fails. This checks JS string offsets and name lookup on the development path. Symbol agreement alone proves neither argument compatibility nor execution.

For Blood buffer reuse, bound the module instead of exhausting the host. The fixture starts at 17 Wasm pages and caps memory at 48 (3 MB). On Bun a 1 MB loan grew memory to 33 pages. Without freeing it the next allocation returned zero. With release the allocator reused the address. Recheck both cases when replacing the compiler output. This distinguishes failure to return whole loans, not smaller leaks.

On Linux, take source, tool pins and dependency manifests from the same commit. Reuse locked JS dependencies and compilation only. Keep one Cargo cache per architecture. Replace it when the Rust toolchain, build recipe or Cargo dependency graph changes. A source edit must invalidate workspace outputs on native and Wasm even if file dates go backwards, while retaining unchanged dependencies. Run every installed client and Rust test on cache hits. Break a client alone to expose a cached verdict. Measure cold, source edit and warm runs separately through cleanup.

The compiler can run on the build CPU. Check the target separately in the Rust tests and each JS runtime. Load both C and Rust libraries there. Exercise Bun's inline C calls too. They need the target headers at runtime even when GCC built the library successfully. A successful cross-build alone says nothing about register layout or callback delivery.

Use the unpacked local archive outside the checkout. The following checks used Bun 1.5.0, Node 26.15.1 and Deno 2.9.9 on macOS arm64 with TypeScript 7.1.2 (2026-12-20). These are isolated clients. They establish neither adoption nor a speed ranking.

Trigger producer failures explicitly. An overflowing shift can panic in a debug build and return a value under optimization. Check the last valid input as well as native recovery and Wasm invalidation after the failure.

Isolate damaged submission receipts from event injection. Rust can still complete a call after JS rejects its receipt. A later test that corrupts the next event on that port can damage the wrong call.

For the service consumer run `bun run check:installed --consumer` with the local client in `.private/consumer.mts`. Keep private inputs outside the archive. From the public entry require the known key, matrix, unknown key and route catalog. Check the actual methods, row agreement and route inventory. Omit an unrelated export as a control.

On a development build, withhold only the FFI file from the packed offer. Require the failed attempt, recovery through the real addon on the original binary and the same answers and releases. This exercises recovery after a missing file. It cannot establish production fallback where the caller permits FFI alone.

**Fixed-size result from another crate (Bun, macOS arm64, 2026-12-26).** Read a custom terminal theme through the public service. Vary all slots and retain leading zeros. Installed FFI, packed FFI and packed addon recovery returned all 16 hex colours in order and the file attribution. Removing only bright white returned null on all three. Withholding only palette dispatch stopped the public read on both packed routes. This covers the settings reader through conversion, excluding application of the colours to a live terminal.

**Bundled service imports (Bun, macOS arm64, 2026-12-26).** Resolve the archive outside the checkout and check the path before bundling. A nested package with its own manifest still resolved the parent’s source alias. With the packed entry, metadata, catalog and incremental digest matched under both build settings. Withholding either `joinCalls` or `cachedBinding` stopped both. Withholding `offerBuilds` stopped development including addon recovery, while withholding `nativeCalls` stopped only the production configuration.

An isolated bytecode executable with the headless library embedded reproduced the production results and import failures. Omitting the asset at compile time failed at library resolution. Removing an adjacent file cannot exercise that failure.

**Ordinary command with the combined library (Bun, macOS arm64, 2026-12-27).** An isolated copy built the combined release library and the full CLI from one revision, with the packed binding in place of any workspace link. A sandbox denied the user’s real data folders. On a new disposable database the ordinary repair command returned the native integrity result and the statistics command read the schema. Built again without the asset, the same command stopped at native resolution even with a working development library beside it. The first attempt failed for another reason: the copy still held the committed tables while the library was newer. Regenerate tables after every overlay of consumer files.

Exercise an owned object too. Submit a byte update, mutate the input and request the final value before awaiting either. Compare the result with a fixed vector. Require construction, update, finish and release in order while the wrapper is still reachable. Matching values alone miss a handle left for garbage collection.

Change only the second module's type fingerprint. Require its join key in the trusted cause so a caller can locate the stale table without opening each library again. Check the resolved binary before regenerating anything.

For the joined service, enumerate the consumer's declaration files independently of the join. Keep separately opened optional services out of its requirements. Compare declared method names and arities with the tables passed to the runtime, including each receiver and optional signal. Check module functions on the opened service. An instance declaration and a matching table cannot prove a method actually works on a returned object.

Check order against the original generated call array. Declarations group methods by receiver and cannot tell which number Rust dispatches. Swapping two methods after joining must fail before either can run, even when both still have the expected arity.

Compile the consumer package with its own compiler settings and the packed dependency beside it. Emit declarations. Change only the byte parameter of the returned object's update method to text. The wrapper must fail at the call even though construction still type-checks.

Compare the installed and packed runtimes on the same fresh binary. Fail this substitution check if either side omits a call, even on a correct refusal. The [legacy table test](../scripts/service-client.mts) checks refusal separately. For a coordinated upgrade compare the old and rebuilt pairs against the same caller expectations. Record each pair’s binary separately because rebuilding changes it.

Check aggregate answers against the caller's independent list of required members and each member's detail read. Include members the caller recognizes outside its ordinary roster. Equal aggregates can both omit a row or attach the right value to the wrong key.

**Nested rename (macOS arm64, 2026-12-26).** Build `echo(Page) -> Page` twice, changing only the Serde name of `Author.name` to `displayName` below `Page.authors: Vec<Author>`. Both directions of the generated types changed. The symbol stayed the same. Bun, Node and Deno FFI returned the expected page on matched builds and refused both crossed pairs at open. Strict TypeScript with bundler resolution consumed inferred `openService` and `cachedBinding` wrapper declarations and rejected the old field. A changed fingerprint alone tests the reader, without exercising the producer.

**Worker permission (Node, macOS arm64, 2026-12-26).** Open the joined metadata and catalog tables with only one carrier allowed. Make each reader first in a fresh process. Dropping its grant after delivery blocked both cached and detached calls on FFI and Node-API. Require normal exit too. A continuously waiting FFI worker prevented exit after the same correct refusals. This comparison covers idle revocation only.

If concurrent edits break the baseline, build both pairs from one committed snapshot in isolation. Resolve the public entry, generated tables, runtime and binary inside that snapshot. A result there applies only to that revision. Keep the live checkout’s freshness check intact.

Check the snapshot against the commit tree. Archive rules can omit example and test directories that Cargo needs even for unrelated builds. Read missing inputs from the same commit, since a live file can already belong to a different crate.

**Establish identity before counting calls.** With a competing private path alias, the public import and the client's package import alias resolved to the same binding on all three hosts. Redirecting the public package name itself with TypeScript paths selected the substitute on Bun. Removing the JS entry stopped all three hosts. Removing just its declaration failed strict NodeNext with TS7016. Native clients compiled with Node types and ES2023 alone.

**Choose the [reader contract](#metadata-reads) before generating.** On Bun and Node, the two-reader capture preserved every listed key's groups and labels, unknown keys, a null suffix and independence after reply mutation. The general capture rejected 136 required omissions one at a time, accepted the absent optional member and served metadata and a schema version from the same open. The two captures were 512 and 6,236 bytes respectively under Bun's minified Node build. Only use the smaller one where no other borrower needs the wider interface. Neither checks the [producer's result types](#binding-type-differences).

**Count releases, submissions and collections independently.** On all three hosts, forced FFI and Node-API and the ordinary order delivered the known conversion, a batch of 32 guard queries and the next empty batch. With the producer's byte adapter the large FFI reply needed one submission and one collection. Both saved methods refused after close. With native grants but no read grant for the binary, Node and Deno still delivered the conversion and empty batch. Revoking Deno's file-specific grant blocked cached, saved and fresh calls.

**Separate refusal from reachability.** Give each Wasm projection a private 256 KB array used by its reader. After close keep just the reader, just `close` or neither. Across three forced collections separated by event-loop turns, weak references on each host still reached all eight arrays in each saved-function group at feee36e, none in the discarded group. Revoking the method slots and borrower references left none reachable in any closed group for fresh or shared opens. Eight live services and one live shared instance remained usable. This measures reachability under those collections, not a deadline or total memory returned.

Under the same collection protocol on all three hosts, keeping shared services open retained eight of eight opening signals at e7bd8ce. Passing the release inputs directly at 0f5c06d left none reachable, matching independent opens. Signals held by their callers remained reachable. Closing the last sibling inside an injected permission check also exposed a successful handoff of a dead service. Reserving before the check kept the next read usable and gave a refusal the same release path as close.

Keep the plan and weakly observe each module returned by `WebAssembly.compile`. A missing export, wrong export kind and wrong result width each retained the rejected module at 867e1fe. At e7bd8ce all three were collectible on each host. Reopening kept the refusal without recompiling. A compatible plan retained its module and an abandoned plan did not. The [module validation rule](https://webassembly.github.io/spec/core/valid/modules.html#modules) requires disjoint export names (read 2026-12-20), so matching the requested declarations once suffices.

On Bun and Node a controlled ABI refusal let the alternate run after successful rollback. Injecting a throw after the same real close kept the failure and stopped even nested selection. The fault tests handling, not the frequency of close failures. A missing file restored before a fresh open allowed two independent services. Closing one spared the other.

**Separate Wasm startup from dispatch.** On all three hosts, a scalar reader needed no memory. Changing only the import width stopped startup. A callback followed by a trap and a data write followed by a trap each stopped fallback. Two instances sharing memory reused offset zero. Per-instance handle tables rejected a foreign handle and a freed one after growth. The adapter owns allocation identity. The runtime can refresh the view without knowing which allocation is live.

**Check the write even on cancellation.** Have Wasm store a byte in imported memory before calling JS. Withdraw before opening, in the callback or in a microtask queued by it. Compare a fresh open and a shared open with and without a sibling. On each host at ae9fe3b three shared withdrawals reported no effect after a write and two other cases lost the reason. At 97a6569 with a successful callback, cancelled calls preserved the reason and reported uncertainty after entry. The microtask came too late to cancel a successful fresh open.

Repeat with the callback throwing. Cancel one caller or both, with separate signals and with one shared signal. At 6de6315 the first waiter could miss the throw and the last could lose a queued withdrawal's reason. At 64842e6 each host delivered the startup failure after one write and one callback. Only callers withdrawn before delivery received their own reason.

**Withdraw after successful startup.** On Bun and Node, inject a throw after a real FFI close. At a47772d the first of two borrowers missed the failure when both withdrew between projection and delivery or only the second withdrew then. Reversing departure order reversed the loss. At e7732f2 both received the failure after one close. With one borrower still eligible, the service stayed usable until that borrower closed it. Injection tests failure handling only.

**Count work on reuse.** Keep one shared Wasm reader live. Borrow and close it 64 times with a signal, checking both string and symbol methods. On each host at ae9fe3b this enumerated the owner's keys 64 times and called `removeEventListener` 64 times without adding a listener. At 97a6569 both counts were zero during reuse.

**Close the caller during a grant check.** Inject close into the host check for a saved addon method. With a sibling still open, the caller entered the producer on all three hosts at 11270e6. At 1dc592b it made no entry. Closing only the sibling allowed one entry. This tests reentrant checks, not their frequency.

**Count cancellation work on a new instance.** Open and close 32 pairs of Wasm borrowers per host. Without signals, 11270e6 created 32 controllers and registered and removed 32 listeners. At 1dc592b all three counts were zero. With only the second borrower cancellable, its own listener remained the only one per pair.

**Separate withdrawal from event propagation.** Cross a fresh open, one borrower, two on one signal and an independent sibling in either order with ordinary abort, stopped propagation, a synthetic event alone and that event followed by abort. Check the reason, startup write, sibling and next open. On each host 3482b4b missed 12 of 20 cases, including two writes after everyone withdrew. At 024a53a none failed. `addAbortListener` also heard synthetic events on all three hosts and missed the stopped abort on Deno.

At 024a53a reusing one caller signal across 96 signalled requests created one private dependent signal per host. Unsignalled pairs needed no controller, dependency or listener. Passing the controller itself at ddb14c2 left a failed compile rejection unhandled, threw synchronously on a shared open and succeeded on reuse. At 024a53a the same mistake returned a failure before any attempt on all three hosts.

**Overlap opens on one signal.** With 128 concurrent Wasm requests on each host, 81abae1 registered 128 abort listeners for fresh opens and 129 for one sharing scope. At 0482974 each case registered one. Fresh opens still started 128 instances and the shared scope started one. With two signals across 128 scopes, withdrawing one before startup left 64 starts. With 128 distinct signals one scope needed 128 listeners.

Time a warm Wasm binding from the first borrow through one scalar read and close per recipient. Check a startup write and callback independently. For 2,048 overlapping borrowers on one signal the upper median batch took 1.86 → 0.65 ms on Bun, 9.36 → 1.03 on Node and 9.75 → 1.05 on Deno (81abae1 → 0482974, ten alternating pairs after four warmups). Small batches varied. Listener counts do not predict elapsed time.

Measure cancellation separately. Withdrawing all 2,048 before startup at 0482974 took 5.50, 3.62 and 7.41 ms respectively through delivery (upper medians of twelve alternating pairs after six warmups). Each request received its own error. Timing only the synchronous `abort` call in a separate run gave medians of 6.12, 3.38 and 10.42 ms. Do not subtract timings from different runs.

**Measure before compilation finishes.** On Bun, cancel and await one open at a time on the same Wasm binding. After 12,288 withdrawals and forced GC, extra live promises fell from 24,578 to 3 for fresh opens and 24,579 to 4 for shared opens (1266751 → 63a12f4). Neither run started an instance until the next successful open. Measuring only after that open hides the growth.

**Count discarded errors per scope.** Cancel 128 Wasm requests on one signal before startup. Match each error given a `causes` property to the actual recipient by identity. Across independent scopes 28e2f4d built 256 errors, against 129 in one scope. At a3e3388 both built 128 and delivered all 128 on each host. Fresh opens already did so.

Time independent scopes separately, from the first borrow through cancellation and delivery. With 512 scopes the upper median fell from 1.940 to 1.294 ms on Bun, 1.478 to 1.003 on Node and 1.982 to 1.299 on Deno (ten alternating pairs after four warmups). One shared scope saves only one error. With 2,048 borrowers its synchronous abort still took 4.994, 2.725 and 9.751 ms respectively at a3e3388 (thirteen pairs after six warmups).

**Isolate the cost of distinct errors.** At 63a12f4 aborting 2,048 borrowers on one signal took 4.83 ms on Bun, 2.84 on Node and 9.92 on Deno. A separate abort listener just constructing that many errors took 0.20, 2.11 and 9.44 ms. Freezing each error in that control brought the times to 3.24, 2.08 and 9.98 ms (upper medians of 16 rounds after eight warmups). These controls omit delivery and have different stacks. Sharing one error would give callers the same identity.

**Keep cancellation errors independent.** On Node and Deno at 538f251, writing `stack` succeeded even on a frozen error. Cloning the error forced formatting before the caller read it. On Bun, cloning lost `originalLine` and `originalColumn`. A throwing formatter at d855d51 stranded one of two withdrawing borrowers on Bun. At 538f251 both received their reasons, the sibling kept working and the next open succeeded.

**Include the cost of reading errors.** For 2,048 borrowers on one signal, synchronous abort at 538f251 took 7.70 ms on Bun, 3.43 on Node and 11.11 on Deno. An isolated prototype used a getter for withdrawals before the first attempt, capturing the stack on first read. Abort took 0.58, 0.66 and 0.67 ms respectively. Including delivery and checking every error, times were 9.23 → 11.21, 4.00 → 5.49 and 11.47 → 8.51 ms. These are upper medians of separate runs with 16 samples after four warmups.

Cancel 2,048 borrowers on one signal before startup on a warm Wasm plan. From the start of abort, time its return, delivery of all results and the first read of every error with `results.map(r => r.error)`. Require zero starts, distinct errors and the original reason. The table gives upper medians in ms for c7fd03b → packed b6d51b7 over 16 alternating pairs after eight warmups.

| Runtime | Abort returns | Results delivered | All errors read |
|---|---:|---:|---:|
| Bun | 5.344 → 0.246 | 5.396 → 0.288 | 5.404 → 3.426 |
| Node | 2.865 → 0.573 | 2.922 → 0.629 | 2.931 → 3.566 |
| Deno | 10.363 → 0.564 | 10.454 → 0.618 | 10.486 → 4.573 |

Reading every error cost more overall on Node. On Bun, retaining 16,384 results in batches of 512 took 1,942 → 456–457 live bytes per result before inspection and 1,922 → 1,551–1,552 after reading each error in a loop (two processes per build). The minified clients below each grew by 136 bytes, including cached readers that share failure reporting.

**Withdraw between routes.** Block the first Wasm module on a signature mismatch. Let one sibling finish the alternate while cancelling the other 2,048 borrowers on one signal. Require only the blocked step and both causes for each withdrawal. Using the same timing method, 168a003 → packed 040e8d8 gave these upper medians in ms.

| Runtime | Abort returns | Results delivered | All errors read |
|---|---:|---:|---:|
| Bun | 9.594 → 0.307 | 9.684 → 0.363 | 9.699 → 8.366 |
| Node | 3.689 → 0.789 | 3.797 → 0.861 | 3.894 → 4.380 |
| Deno | 11.163 → 0.758 | 11.229 → 0.824 | 11.267 → 5.701 |

With 128 withdrawals, frozen histories fell from 128 to one and errors built before inspection from 128 to zero. Reading all errors still produced 128 distinct objects. Isolating history sharing (9195607 → 040e8d8) in the Bun retention check before startup reduced unread results from 456–458 to 394 live bytes each. It added 25 minified bytes to the shared opener and none to fresh or cached clients.

**Check fixed builds separately.** Bundle an outside entry exporting `read` with external input variables using Bun's minified Node target. Keeping choice in `prefer` and file scheduling in fresh opens excludes async filesystem imports from fixed readers. Separating lifetime handling removes revocation and in-flight accounting from cached reads. Compare the cost for closable clients too. These are emitted bytes only.

| Client | 56d1b45 | feee36e | db276b9 | 97a6569 |
|---|---:|---:|---:|---:|
| Cached Bun host values | 7,257 | 7,034 | 6,712 | 6,952 |
| Cached addon | 5,768 | 5,653 | 5,331 | 5,573 |
| Cached Wasm | 8,950 | 8,993 | 8,625 | 8,865 |
| Fresh addon opener | 5,339 | 5,631 | 5,790 | 5,920 |
| Shared addon opener | 6,956 | 7,253 | 7,373 | 7,754 |
| All binding exports | 15,679 | 15,869 | 16,063 | 16,496 |

Hold the entry imports fixed. At 56d1b45 adding unused named imports changed the cached addon build by two bytes even though those adapters disappeared. Preserving failures through withdrawal at 64842e6 increased the shared addon opener from 7,754 to 8,189 bytes and the fresh opener from 5,920 to 6,009 versus 6de6315.

Sharing the outcome of an unclaimed service's close at e7732f2 cost 105 bytes for the shared addon opener, 12 for the fresh opener and 13 for each cached client versus a47772d.

Checking admission per borrower and skipping unused cancellation setup at 1dc592b changed the shared opener by +27 bytes, the fresh opener by +185, each cached client by −14 and all exports together by +337 versus 11270e6.

Isolating and validating cancellation at 024a53a added 300 bytes to the fresh opener, 247 to the shared opener and 302 to all binding exports versus 3482b4b. The three cached clients were unchanged.

Sharing notifications and formatting failures in one pass at 0482974 added 679 bytes to the fresh opener, 657 to the shared opener, 17 to each cached reader and 658 to all binding exports versus 81abae1.

Preserving withdrawal during a failed check and skipping discarded errors at a3e3388 added 18 bytes to the fresh opener, 113 to the shared opener, 25 to each cached reader and 118 to all binding exports versus 28e2f4d.

Detaching cancelled waits at 63a12f4 added 143 bytes to each addon opener, 183 to the cached Wasm reader and 326 to all binding exports versus 1266751. Cached native readers were unchanged.

Protecting delivery and the verdict from a stack formatter at 538f251 added 162 bytes to each measured client and to the combined exports versus d855d51.

**Do not substitute the whole host.** Comparing argument tuples and returns for 137 operations, including the two static factories, reproduced the [declaration differences](#binding-type-differences) on TypeScript 7.1.2. The two metadata readers and schema version compiled directly. On Bun and Node, replacing the matrix with an empty object before delivery made the adapter reject that call. The next read used the same host. Each request ran the reader and JSON conversion once.

**Use method syntax in a negative client.** A binding typed only by its service accepted narrower methods, dropped arguments and arbitrary replies to a void operation under strict NodeNext. Putting a mapped check inside the same generic interface still admitted those substitutions. The separate intersection in [the binding type](../src/binding.ts) rejected them while allowing a wider input. This covers single signatures. An overload's last signature cannot stand for its other calls.

### Loader type checks

TypeScript 7.1.2, strict mode, declaration prototypes only (2026-12-19). In a loader callback experiment a plain symbol erased binding inference. A branded symbol preserved it but still needed a separate owner for the result. [Private adapters](boundary.md#acquisition-outcomes) can return the result directly.

A release parameter typed `() => void` accepted an async function. Requiring `() => undefined` rejected a valid `close(): void` wrapper too. Inferring the callback first and checking its return type rejected visible promises on the sync path and accepted that wrapper. Widening the async function to `() => void` before the call bypassed the check.

Excluding `PromiseLike` rejected a binding with a throwing `then` getter typed `never`. Excluding `Promise` instead accepted that binding and rejected a direct `Promise` argument. Neither proves readiness at runtime.

### Rust wire values

**Closed and extensible fields (2026-12-20).** On Bun 1.5.0 the payload decoder, directly and through the catalog page reader, accepted all 33 declared file carriers with and without a string identifier, including a spelling retained for old archives. Unknown and mistyped carriers, a null or numeric identifier and an extra field failed. A separate stored content reader preserved unfamiliar strings and a number with an extra field through decode and encode. A null tag also round-tripped. Missing and explicit undefined tags failed. Neither result defines the other reader's input.

**Staging values beside the union (2026-12-20).** In a copy of the consumer, a frozen tuple from the serialized Rust slice replaced the handwritten list. The existing freshness check rejected a missing file and the import check rejected an unused one. With the import wired, both readers preserved all 33 carriers with and without an identifier and rejected eight malformed inputs each. The package compiled. Removing a member or adding an unknown one failed the two-way type check. This exercises the staged files, not a replacement derive.

**The generator against the original suite (macOS arm64, 2026-12-26).** The tests of `ts-rs` at `f4b8636`, unmodified, ran on this crate under the name `ts-rs`: 539 of 539 passed. The 381 files they export were byte for byte those of the original. Its example projects for dependencies, workspaces and a renamed crate exported and compiled. Each of the 21 optional type features built alone, without defaults. For each direction Serde wrote and read values that a TypeScript compiler then judged against the declaration. The legacy export keeps the object shape of a `#[serde(transparent)]` struct, as `ts-rs` does. The directional types give the inner type. Specta declares a float as `number | null`, because its JSON loses NaN. [Here it arrives](../scripts/every-value.mts), so `number` is true. An export writes a full set beside the old one and renames it into place. Only a kill between two renames can mix both, and the next export repairs that.

**Fractions in JSON (Bun, macOS arm64, 2026-12-27).** With the default parser of serde_json 1.0.157, 10,491 of 100,000 random fractions below 1 reached Rust with another last digit, and 10,360 of 100,000 below 1,000. None of 100,000 amounts with two decimals did, so chosen samples showed nothing. With `float_roundtrip` all arrive. In an unoptimized build a list of 10,000 random fractions took 3.83 ms there and back instead of 3.46 ms. Amounts and integers took the same time.

**Withheld answer fields (consumer types, 2026-12-27).** Removing one required field from each of 69 generated answer types in turn broke the type check of a real reader for 49 of them, never only of generated files. The three packages checked do not read the other 20 fields.

**Dependency name and export base (2026-12-20).** A two-variant enum with `ts-rs` 12.0.1 and defaults off exported under the original name. [Renaming the dependency](https://doc.rust-lang.org/cargo/reference/specifying-dependencies.html#renaming-dependencies-in-cargotoml) to `types` and importing `TS` through a local alias failed (E0433). Either `#[ts(crate = "types")]` or `extern crate types as ts_rs` restored the export. Cargo rejected both dependency keys together for the same package and version. This tests the [old derive's path](https://github.com/Aleph-Alpha/ts-rs/blob/7182ad8/macros/src/attr/enum.rs), not a new crate.

With `TS_RS_EXPORT_DIR` at `stage/rust/crates/demo/bindings`, each successful `export_all` with `export_to = "../../../../client/"` wrote the same union in `stage/client/Choice.ts`. Restricting writes to descendants of the export base would reject that layout.

**A dependency can change the declaration alone (2026-12-20).** Compile the consumer's fieldless file-carrier enum and handwritten array in an isolated offline crate. Use `ts-rs` 12.0.1 with defaults off, then enable only a sibling dependency using the same version with defaults and `no-serde-warnings`. Serde 1.0.230 and serde_json 1.0.157 produced identical kebab-case bytes in both builds. The first declaration used Rust names. The sibling build used the wire names.

Parsing the enum independently with syn 2.0.119 gave the same 33 variants in array order. The slice round-tripped. Serializing the fixed array itself failed with E0277. In TypeScript 7.1.2 strict mode, mutual assignability to the serialized union failed for the first declaration and a control missing one member. It held for the sibling build. This isolates feature unification on one enum. It does not establish a codec for other types.

### Declaration consumers

**Rust dependency and file dependency differ (2026-12-20).** In an isolated `ts-rs` 12.0.1 export with defaults off, an ordinary field needed its type's `TS` implementation. A skipped field and a literal package import compiled without it. An `as` projection required the substitute's implementation instead. Removing that implementation failed with E0277 even when inlining removed the separate output file. Compare the [trait and dependency visits](https://docs.rs/ts-rs/12.0.1/ts_rs/trait.TS.html) with the files actually imported.

In the checked-in client trees, the command reached 11 declarations and the frame 37 through local imports. Nine overlapped. Together they reached all 39 in that tree. Across five trees six filenames appeared in more than one. Two same-named node declarations reached four and 119 files respectively, including themselves.

The frame imports a terminal state through its events. A separate live session export inlines that same Rust enum as three literals. In isolation, removing only the enum's derive left the session field unable to compile (E0277). A reduced row with a flattened envelope failed the same way when the envelope lost its derive. Neither generated field imports the hidden type. Counting files alone would split the first pair and overlook the second dependency.

**Switching one dependency per crate (2026-12-20).** A two-crate probe used registry and path copies of the same `ts-rs` 12.0.1 source. Both mixed builds failed on the terminal state (E0277). Switching both manifests together preserved the turn and ingestion declarations without source edits. The session crate used one dependency for both. That makes ingestion cheap to move with it. Only the terminal state forced agreement in this probe.

**Read the generated decoder's answer (2026-12-20).** On isolated copies, changing a record alias to an interface stopped the consumer's schema generator. A local import alias made it look for a file named after the alias. Changing only the package of a qualified type retained the old schema. Renaming a required title field let generation finish, but decoding the old payload returned an empty object. Originally a title with only its value worked and an empty object failed.

After regeneration the domain package compiled with the title field renamed, optional or numeric in separate runs. Changing an overridden role from string to number also compiled and left the generated node decoder byte-for-byte unchanged. An undefined type failed with TS2304. Compilation alone missed each incompatible field change.

### Foreign declaration checks

**A symbol can name storage (2026-12-20).** In one C library on macOS arm64, mutate a scalar from 7 to 13 and redirect a pointer to a different scalar. Compare against native accessors. Bun 1.5.0 via an accessor, Node 26.15.1 via `getSymbol` and Deno 2.9.9 via a pointer view observed the changes. Deno's scalar declaration still returned 7 on the original binding. A second open saw 13.

Node and Deno returned the address of the pointer slot even when it held null. Reading the slot exposed the stored value. Deno's zero scalar stayed distinct from an unavailable optional symbol. A required missing symbol failed. The [Deno loader](https://github.com/denoland/deno/blob/v2.9.9/ext/ffi/static.rs#L35-L47) maps optional lookup errors to null, so that result alone cannot explain the failure. These were sequential reads while loaded.

**An untouched buffer can hide a skipped entry (2026-12-20).** On macOS arm64, Bun 1.5.0, Node 26.15.1 and Deno 2.9.9 called the same C shim through their own FFI. On separate streams give the same view at offset five a capacity of eight bytes, enough for only the inode. Checking before or after `readdir` returned `-ERANGE` with every byte intact. The late check lost the first entry. The next read returned `..`. With the early check, even a second refusal one byte below the target bound preserved `.` then `..`. Compare against actual stream order, never assume that order elsewhere.

Four raw names including multibyte and long names matched independent filesystem inode reads after end and close. Early close also succeeded. Separate unsigned 64-bit returns of 42 and 9007199254740993 arrived as bigint. These runs cover this target layout and ordinary reads. They establish neither an OS read failure nor a portable maximum.

**A name limit is not a byte bound (2026-12-20).** A Bun 1.5.0 worker on macOS arm64 read all 196 test files with names and inode numbers matching the created bytes and separate filesystem lookups. `fpathconf(_PC_NAME_MAX)` gave 255. One name used 765 bytes. The [Darwin header](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/dirent.h#L68-L71) specifies `MAXPATHLEN - 1` for 64-bit inodes, 1023 bytes here. On [Linux](https://man7.org/linux/man-pages/man3/readdir.3.html) even the declared array can be shorter than a returned name.

**Force a refill.** Replacing the descriptor with a non-directory after [open](https://github.com/apple-oss-distributions/Libc/blob/main/gen/FreeBSD/opendir.c#L374-L397) left a small listing intact. On the larger listing [readdir](https://github.com/apple-oss-distributions/Libc/blob/main/gen/FreeBSD/readdir.c#L57-L103) returned four entries then null with `EINVAL`. Normal end gave zero with a cleared error and retained a planted `EBUSY` otherwise. Injecting `EIO` after real close preserved both codes separately. The descriptor was closed. [Darwin frees the stream before closing the descriptor](https://github.com/apple-oss-distributions/Libc/blob/main/gen/FreeBSD/closedir.c#L55-L72). These are controlled faults, not observed production failures. Sources read 2026-12-20.

**Name identity, Bun 1.4.5 (2026-12-20).** At offset one in a live buffer, `new CString(ptr(buffer), 1, length).toString()` produced U+FFFD for each of the byte sequences `80`, `81` and `EF BF BD` in hex. ASCII and the euro sign round-tripped. A length bounds the read but cannot make arbitrary bytes a unique string key. This checks conversion only, independent of which names a filesystem permits.

The [ffi-rs 1.3.7](compatibility.md#foreign-calls) archive's `index.d.ts` and `index.js` matched `scripts/types.d.ts` and `scripts/type.js` at `d93e174` byte for byte (2026-12-19). With TypeScript 7.1.2, `--strict --noEmit`, define a two-`I32` sum returning `I32`. The compiler accepted `sum([])` and `sum(["one", false])`. Assigning `sum([1, 2])` to either `string` or `never` failed. Assigning synchronous `load` results for `Float` and `I16` to `never` succeeded. A positive assignment to `number` alone misses both errors. This checks types only.

In the same revision, synchronous `load` passes the address of Rust's zero-sized unit to `ffi_call` for the result. The worker allocates one pointer's size. Neither establishes the required space for every return type. The synchronous path also reads the OS error after conversion and cleanup, while the worker reads it immediately. Treat these as source constraints on reuse. No native failure rate or performance follows from them.

### Passing a view

On macOS arm64 (2026-12-20), a C function recorded the pointer offset and unsigned 64-bit byte count without reading memory. On Bun 1.5.0, `dlopen`, `linkSymbols` and `CFunction` with `buffer_length` gave (5, 3) for a byte view whose own length getter throws, (6, 6) for three 16-bit elements, (9, 7) for a DataView and (17, 0) for an empty slice. Passing a 40-byte destination then its three-byte prefix gave (4, 40) then (4, 3).

**The two arguments are independent.** Pass the first subview for the pointer but its parent for length. On all three Bun paths C received a length of 64 with only 59 bytes remaining. Bun `cc` rejected `buffer_length` at binding. Explicit `u64` reproduced every pair, including the mismatch, on all four Bun paths and direct Node 26.15.1 and Deno 2.9.9 FFI. This checks argument mapping on fixed storage. It establishes no borrow across a yield.

### Callback delivery

**Check the result in C.** On macOS arm64 with Bun 1.5.0, Node 26.15.1 and Deno 2.9.9 (2026-12-20), the same C library supplied and checked values independently in both directions. Ordinary same-thread calls and callbacks preserved 60 inputs per host across signed and unsigned 8/16/32/64-bit integers and 32/64-bit floats. Compare signed zero by bits and NaN by class. This covers valid values, not coercion or NaN payloads.

For `u64 → u64`, C passed the unsigned maximum. JS alternated 9007199254740993 and 18446744073709551614 over twelve calls per combination. Compare JS entry with native return. For pthreads use atomic markers in C and join away from the JS thread.

| Callback | Native caller | JS entered before native callback return | Correct answers in C |
|---|---|---|---|
| Ordinary on all three hosts | Registering thread | Yes | 12 per host |
| Bun `JSCallback` with `threadsafe: true` | Registering thread or pthread | No | 0 on each |
| Deno `UnsafeCallback.threadSafe` | Registering thread or pthread | Yes | 12 on each |

With a void pthread notification, Bun also returned before JS entry and Deno entered JS before return. The `registerCallback` contract in `@types/node` 26.6.12, `ffi.d.ts`, restricts callbacks to the registering thread. No foreign-thread invocation on Node.

**Wake before receipt.** On all three hosts a C call invoked an ordinary callback inline, then returned its ID. A microtask posted by the callback saw the ID stored on return. Inserting only `await Promise.resolve()` before storing it made all three miss. This checks same-thread ordering. The synchronous caller registers before yielding.

With an ID supplied before entry, mark the pending request ready on notification and check acceptance separately. C notified twice per request and repeated the previous ID on each subsequent call. Across acceptance, refusal and acceptance, both native values arrived once on each host. The fixture would abort on premature, duplicate or wrong collection.

**JS delivery cannot authorize a blocking join.** In a separate Deno run, after JS signalled entry and processed a MessagePort turn, two stack samples showed the owner in `pthread_join` and the callback thread waiting on a semaphore inside Deno. The run was stopped. Changing only the join binding to `nonblocking: true` completed twelve notifications and twelve requests. These observations distinguish [delivery mechanisms](boundary.md#native-calls-to-js), without estimating race frequency or testing forced termination.

**Return through a native bridge on Bun.** Two pthreads called a C callback taking a context and an output pointer. It posted only the request ID through a void thread-safe callback, then waited on that request's condition. JS answered in reverse order. A separate worker joined the callers. Both wide answers matched. Reuse both slots, cancel one call and send a stale answer of 77 before a valid zero for the other. Matching only by slot accepted 77 and rejected zero. Checking the request ID rejected 77 and delivered zero. Cancellation left the output untouched in both runs. This checks a producer with context, a failure status and independent threads.

**Node loop without addons.** On Node 26.15.1 with `--no-addons --jitless`, two pthreads published requests and signalled one `uv_async_t` on the registering loop. Each pair produced one wake for both IDs. After `setImmediate`, FFI replies in reverse order passed the same native checks, including duplicate and stale rejection, zero and cancellation. The joining worker exited and the close callback ran before unregistration. This covers normal close after drain.

The catalog adapter uses a separate loop handle per receipt. On a previous development binary under the same flags, groups of 1, 2 and 16 calls decoded matching catalogs and released every receipt with the adapter's `setImmediate`, a microtask or direct resolution. Normal freshness checks refused the binary before entry. These results concern delivery only.

With the loop kept alive, direct and microtask continuations finished before the next observed poll. The posted turn left a zero poll timeout. Withholding delivery left work pending across a poll boundary until an independent wake. A separate Node 26.8.1 report records direct resolution stalling until another event. Keep the explicit Node turn where progress is unproven. These runs cannot establish a version cutoff.

**Pipe wake.** With `--no-addons`, send the request IDs through a nonblocking pipe to a `net.Socket` reader and return answers through FFI. The same two pairs passed. The reader closed without error and the joining worker exited normally. Adding `--jitless` preserved those results. Ordinary same-thread scalar callbacks also passed under both flags. The flag alone cannot establish whether a route allocates executable memory.

Fill the pipe with zeros before either request and attach the reader after both posts. Both one-byte writes returned `EAGAIN`. The stream contained neither ID. Using those same bytes as a wake to take the two pending IDs from native state let both callers receive their exact replies. This relies on a live reader draining the same queue.

### Ordered commands

**A rejected command can have a valid reply (2026-12-20).** The same strict TS client compiled two starts against the generated command type. The file reference had inclusive lines 9–4, then 4–9. Sent in that order over the existing Rust diagnostic server's standard input, the first returned one protocol decode error frame. The second started and reached a completed terminal frame after the completion command. This distinguishes [receiver rejection](compatibility.md#who-rejects-a-call) from a failed exchange.

Through the [previous development binding](#construction-and-generated-bindings) on Bun and separately on Node with addons or FFI disabled one at a time, keep the start at 4. A null end and an end of 3 each returned a decode error. An end of 9 started and completion returned a terminal frame. The known metadata group matched its matrix entry and the unknown group reported unavailable. This exercises the earlier native artifact only.

**JS dispatch, Bun 1.4.5 (2026-12-20).** Queue two sends, a cancellation command and a poll on one session. Throw during the first conversion. Change the second prompt immediately after enqueue. In two runs the session read neither command before returning, rejected the first and read the changed prompt once. Holding the second reply blocked cancellation and polling, which entered in order after release. This used the existing JS caller with an injected recording binding. It establishes [when the caller reads and dispatches](boundary.md#ordered-operations), not native execution.

#### Command conversion

**Reading a field twice changed the result (2026-12-20).** Bun 1.5.0 serialized a start command for the cached local debug diagnostic server. Each case used a fresh process, a file range starting at 4, then completion and shutdown. The first frame distinguished acceptance from a protocol decode error. This measures the JSON path over standard input, without a native adapter or a rebuild.

| End field in JS | Sent in JSON | First answer |
|---|---|---|
| Missing or `undefined` | Absent | Started |
| `null`, `NaN` or `Infinity` | `null` | Expected an unsigned integer |
| 3 | 3 | Range must be ordered |
| 4, 9 or 4294967295 | Same number | Started |
| 4294967296 | Same number | Outside the unsigned 32-bit range |

A getter returned 9 on its first read and 3 thereafter. Serializing the command sent 9. Checking the field with `Number.isInteger` first sent 3. Separately, a nested `toJSON` returned an endpoint of 9 for its property key and 3 for the empty key. Encoding the range separately passed the empty key. Both changes turned a start into rejection. A plain endpoint of 9 survived both. UTF-8 conversion of the original text preserved all three answers.

### Recovery across callers

**Disable one decision at a time (2026-12-20, macOS arm64).** Isolated development clients used the packed helpers from `76033c1` with traces at import and loader entry. The installed and vendored helper JS and declarations matched across both clients but differed from the archive. The declaration diff renamed a private tuple and labelled its positions. Both JS versions retried after injected cleanup failure on Bun 1.5.0.

- With every selector disabled, metadata, ancestry, job creation and catalog reads failed. Disabling only service selection blocked ancestry and jobs with the shim present. Without it both succeeded through the general binding in either call order. Disabling general binding instead blocked both without the shim. Direct catalog reads still worked.
- On Bun, denying direct schema open sent two successive catalog reads through the value binding. Reporting failure after the actual schema close did too. On Node 26.15.1 with addons disabled and the value bridge absent, direct FFI submitted twice after either clean or failed value cleanup, even with the catalog first. Each submission had a matching result release. With no FFI tracer, denying both transports blocked both reads in either order. Denying FFI alone left all four operations working via the addon.
- On Bun the independent batch bridge reopened for each call. After a forced ABI mismatch, automatic selection delivered conversion and batch results via the addon even when close reported failure. Forced FFI stopped. Disabling the packed helper blocked both opens.
- With the shim absent, reentering from the metadata warning repeated selection and reporting. Throwing there lost the first answer. A second read succeeded. Without interference two reads shared one selection.

Close faults were throws after real release. Only clean refusal permits [recovery](boundary.md#package-adoption). These runs show a retry after reported failure. They establish neither a native leak nor behavior in a production build.

**Repeat with the packed cleanup marker (Bun 1.5.0, 2026-12-20).** Fail the actual close wrapper after successful discovery or failed setup on first use. Two ordinary catalog calls surfaced the close cause with one close attempt. Metadata still worked. Reenter from a throwing metadata warning and both reads succeed with one open and one report. On the independent bridge a clean ABI refusal still delivered through the addon. A failed close stopped automatic selection too.

**Count submissions after discovery (packed `open` from `76bf32a`, 2026-12-20).** On Bun 1.5.0, injecting the error from a synchronous loader returning a promise at dispatch setup exposed two fallback submissions for two reads. With both opens using the installed selector, the same injection produced zero submissions and returned the original error twice. Clean refusal allowed both reads. Throwing or returning a promise after real schema release stopped dispatch after either a successful or failed read. Independent metadata still worked.

On Node 26.15.1 with addons disabled, a forced bridge failure followed by clean close allowed two direct submissions. Throwing after close stopped both. With FFI permission withheld, one denied open led to zero library opens and zero submissions. Metadata first and catalog first gave the same counts. These development calls exercise the installed loader. They do not establish service factory adoption or the frequency of pending work.

**Change discovery only.** Renumber one operation or swap success and failure. Direct reopen and fallback to values both returned the original schema preparation result. Changing cursor width instead rejected setup. In reverse, a refusing value adapter with both code tables changed still recovered the original catalog through direct FFI on Bun and Node 26.15.1, including Node with addons disabled.

**Installed commands (packed `e03e2a7`, 2026-12-20).** Withholding only the installed command binding blocked the ordinary catalog read on Bun 1.5.0. Metadata still worked. The consumer emitted declarations naming the packed binding. Both catalogs matched on Bun and Node 26.15.1, including Node without addons. On both hosts the forced value route failed on explicit refusal and permitted direct recovery delivered the catalog. Failed bridge cleanup on Node without addons stopped submission in either call order. These checks cover command execution. Service factories remain separate.

**Command ownership (packed `5b81701`, 2026-12-21).** The installed Bun client injected cancellation and close of each input separately during method lookup. Each stopped before submission. A throw or negative receipt after entry blocked fallback and both input releases on close. A rejected handoff and a failed reply each released the reply and returned reference once. These injections test the adapter. They cannot establish worker completion after a lost receipt. The outside Bun, Node and Deno clients counted Wasm entries for cancellation and a signed result used as an invalid receipt.

**Installed service factories and runtime entries (packed `b8081ad`, 2026-12-20).** The four vendored entry declarations, JS and shared chunks matched the archive. On Bun 1.5.0, withholding borrowed selection blocked metadata and ancestry. A lost return after a real Job constructor stopped the outer alternate after one creation. The direct catalog remained live in both cases. With the shim absent, one failed open produced one warning. Reentering metadata from the warning and throwing preserved the answer. Two Jobs had distinct keys.

On Bun and Node 26.15.1, withholding the command host blocked the ordinary catalog while metadata worked. Withholding host values left direct reads usable. With addons disabled on Node, denying FFI or throwing after bridge cleanup produced zero submissions. Clean bridge refusal allowed two direct submissions for two reads. Reversing the metadata and catalog order preserved those counts. The close faults were injected after release.

The compiled Bun client with the installed development binary completed child work and joined conversation shutdown. Omitting the embedded bridge blocked fixed startup. Removing the adjacent development bridge recovered through the addon. A build flag alone cannot establish either layout.

**Isolated minified Bun binding entry.** With release defines the bundle shrank from 15,052 to 13,383 bytes. Two development method names survived before adoption and none afterwards. The development entry grew from 16,192 to 17,556 bytes. These are JS bundle sizes, not whole applications or runtime timings.

### Shared dependencies

**Factory ownership ([Beacon](#lifecycle-sources)).** The host lends a cached service but creates a fresh Job owner per call. The original factory published a weak reference before completing the wrapper (source read 2026-12-19). Throwing after the real constructor returned produced two distinct authority keys for one request while metadata stayed usable (2026-12-20). This tests lost delivery, not the frequency of wrapper failure. [Select before construction](boundary.md#opening-a-binding).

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

Count starts and releases per session alongside active native jobs. A rejected promise can hide a submission. A zero job count can hide duplicate releases.

**Installed service, Bun on macOS arm64 (2026-12-26).** On both FFI and Node-API, cancellation in the model getter admitted no start. An injected registration failure admitted one start, reported uncertain effect and released its key once. Wait for native job changes until the sibling alone remains. Two concurrent closes during a traffic read sent one shutdown and released the conversation once. The pending read returned null. A fresh read failed because the scope was closing. The sibling still returned measurements and closing it left no active children. These counts cover conversation keys, not independent traffic readers. No turn was sent.

**Nested transfer, same host.** Interrupt registration on a direct document or in a result with three documents and a ticket. Before rollback the native document count grew by one or three respectively. With rollback it returned to baseline before service close and the original document remained readable. Keep registration unavailable after the first failure. A one-shot fault missed repeated attempts that buried the cause in an aggregate on Bun, Node and Deno.

**Earlier bridge, local development library on macOS arm64 (2026-12-12).** Bracket the open with two known receipts in isolation, without sending a turn.

- **Bun 1.4.5, value path.** Cancelling inside an input getter or on an injected refusal previously admitted one call each. Both now admit zero. An injected empty receipt stops with unknown outcome. An explicit zero without cancellation admits one call through direct FFI, with one input read.
- **After acceptance.** Interrupt delivery on the same Bun path by cancelling after the read, throwing at wrapper registration or throwing after reply release. Each ran both releases once and a subsequent native read rejected the abandoned key as stale. Injecting a second error after reference release preserved both errors in order.
- **Direct FFI, Bun 1.4.5 and Node 26.15.0.** With fallback disabled, the registration interruption left a stale key, cancellation in the getter admitted zero calls and a subsequent session delivered measurements and closed.

The injected errors exercise cleanup paths. They do not establish that ordinary registration fails or that a native release which itself fails frees anything.

**Close and host death, same development setup.** On Bun, closing inside a preview getter still admitted the preview and a later read. With a lease, only open and shutdown reached submission. Holding a real read after native completion and before JS delivery let shutdown finish first. Repeated close joined the same promise and released the reference once, after delivery.

In two successive Bun workers a session remained readable from the parent after termination. With ownership on the native slot, the parent could read the key before termination and received a stale reference afterwards. Its own session stayed usable. This held across two worker lifetimes each on Bun 1.4.5 and Node 26.15.0 through both direct FFI and the value interface. This checks host thread exit with a retained session, not process recovery or termination inside a native callback.

**Last pending read.** On Bun, a worker with only a direct FFI measurement outstanding exited with code 13 before delivery. A referenced message port kept it alive. Releasing the loop reference when the last waiter resumed allowed natural exit. A native wait running alongside the read would mask this failure.
