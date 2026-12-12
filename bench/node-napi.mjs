// The napi per-kind cells under Node: same module, same calls, literal arguments; median of 5 rounds.
import { createRequire } from "node:module";
const lib = `${process.argv[2]}/target/release/libxfer.dylib`;
const mod = { exports: {} }; process.dlopen(mod, lib); const m = mod.exports;
const day = new Date(86400000), dense = []; for (let i = 0; i < 100; i++) dense.push(i);
const sparse = []; for (let i = 0; i < 100; i += 2) sparse[i] = i;
const bigs = BigInt64Array.from({ length: 100 }, (_, i) => BigInt(i));
const cells = [
  ["nop (call floor)", () => m.nop(7), r => r === 7],
  ["1 number arg", () => m.sum_args(1), r => r === 1],
  ["16 number args", () => m.sum_args(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16), r => r === 136],
  ["napi_typeof null", () => m.kind(null), r => r === 1],
  ["napi_get_null out", () => m.null_out(), r => r === null],
  ["bigint_int64 in 5n", () => m.big_in(5n), r => r === 5],
  ["bigint_int64 in 2^53", () => m.big_in(2n ** 53n), r => r === 2 ** 53],
  ["bigint_int64 out 5", () => m.big_out(5), r => r === 5n],
  ["bigint_words in 2^100+5", () => m.big_words_in(2n ** 100n + 5n), r => r === 5],
  ["bigint_words out 2^100+5", () => m.big_words_out(), r => r === 2n ** 100n + 5n],
  ["date in", () => m.date_in(day), r => r === 86400000],
  ["date out", () => m.date_out(86400000), r => r.getTime() === 86400000],
  ["array of 100, get_element each", () => m.arr_sum(dense), r => r === 4950],
  ["array of 100, has_element + get_element", () => m.arr_sum_has(dense), r => r === 4950],
  ["holey array of 100, get_element each", () => m.arr_sum(sparse), r => r === 2450],
  ["BigInt64Array of 100, typedarray_info", () => m.ta_kind(bigs), r => r === 9e6 + 4950],
];
const only = process.env.CELL;
if (only === "count") { console.log(cells.length); process.exit(0); }
const [name, run, ok] = cells[+only];
if (!ok(run())) { console.log(`${name} | WRONG`); process.exit(0); }
let n = 1; for (;;) { const a = performance.now(); for (let i = 0; i < n; i++) run(); if (performance.now() - a > 20) break; n *= 2; }
const t = []; for (let r = 0; r < 5; r++) { const a = performance.now(); for (let i = 0; i < n; i++) run(); t.push((performance.now() - a) * 1e6 / n); }
t.sort((a, b) => a - b); console.log(`${name} | ns: ${t.map(x => x.toFixed(1)).join(" ")}`);
