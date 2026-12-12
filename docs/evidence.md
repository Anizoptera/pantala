# Measured evidence

Each figure holds only for its scope: one arm64 macOS host under normal load, Bun 1.4.5, release Rust with LTO, fresh process per cell, run twice in reversed order. Re-measure before relying on a figure elsewhere; the bench sources move into `bench/` in ROADMAP task B1.

## Strings

- JS `slice` counts UTF-16 units. Rust must send unit offsets: one unit per UTF-8 lead byte, plus one more for a 4-byte lead. Byte offsets cut non-ASCII text wrong without any error.
- A slice keeps its whole parent text alive. Re-decoding the field, or using it as an object key, detaches it; `concat("")` and `toWellFormed()` do not.
- A sliced field costs about 16 B more live memory than a separately decoded string.

## Memory instruments

- `bun:jsc` `memoryUsage().current` misreads live objects. Use `heapStats().heapSize + extraMemorySize` after `Bun.gc(true)`, and read retention as growth over many kept items.

## Records (known shape)

- Typed columns read by a JS loop: about 3.9 ns per record.
- Generic tape on uniform records: 5.7–9.9x faster than a JSON round trip.

## Whole real documents (11 simdjson example files)

- Rust holds a tree: tape is 1.09–4.50x faster than serialising JSON and calling `JSON.parse`.
- Rust holds only text: hand the text over. Parsing in Rust then writing a tape is slower: serde_json 2.29–4.03x, sonic-rs 1.18–1.77x. Even a free tape writer gains at most 1.02–1.75x, on 7 of 11 documents.
- Rust holds both: tape is 1.10–1.92x faster, but up to 1.88x the live memory on string-heavy documents.
- Tape keys must be atomised one key at a time (`Object.keys({[k]:0})[0]`): one object holding all keys reorders integer-like keys and gives wrong values.

## Async completion

- A threadsafe doorbell with bulk completion costs 1.1–1.6 ns per job.

## Tape layout

- u32 ops. Tags: 0 f64, 1 string, 2 object (count, then key index and value per member), 3 array (count, values), 4 true, 5 false, 6 null. Key names travel in their own text once per call.
