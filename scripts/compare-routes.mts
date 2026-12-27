// Copy beside `textSearch.ts` and the release builds of the `service` example as `s.dylib`, `s.node`
// and `s.wasm`, with the packed library in `node_modules`. scripts/check-installed.ts builds them.
import { readFileSync } from "node:fs";
import { addonCalls, nativeCalls, openService, wasmCalls } from "native-boundary/binding";
import { textSearch } from "./textSearch.ts";
const d = import.meta.dirname,
  deno = "Deno" in globalThis;
const routes: Record<string, any> = {
  ffi: nativeCalls(d + "/s.dylib", textSearch),
  wasm: wasmCalls(readFileSync(d + "/s.wasm"), textSearch),
};
if (!deno) routes.addon = addonCalls(d + "/s.node", "callTextSearch", textSearch);
const open: Record<string, any> = {};
for (const [k, b] of Object.entries(routes)) {
  const o: any = await openService(b);
  if (!o.ok) throw o.error;
  open[k] = o.value;
}
const b = (n: number) => new Uint8Array(n).fill(7),
  f = (n: number) => new Float64Array(n).fill(1.5);
const cases: [string, (s: any) => unknown][] = [
  ["number", (s) => s.powerOfTwo(5)],
  ...[10, 1000, 100_000].map((n) => {
    const t = "x".repeat(n);
    return ["text " + n, (s: any) => s.reverse(t)] as any;
  }),
  ...[100, 10_000, 1_000_000].map((n) => {
    const x = b(n);
    return ["bytes both ways " + n, (s: any) => s.mask(1, x)] as any;
  }),
  ...[100, 1_000_000].map((n) => {
    const x = b(n);
    return ["bytes in " + n, (s: any) => s.checksum(x)] as any;
  }),
  ...[100, 100_000].map((n) => {
    const x = f(n);
    return ["f64 both ways " + n, (s: any) => s.scale(x, 2)] as any;
  }),
  ...[10, 1000].map((n) => ["records out " + n, (s: any) => s.listRows(n, null)] as any),
];
const host = deno ? "deno" : typeof Bun !== "undefined" ? "bun" : "node";
for (const [label, call] of cases) {
  const names = Object.keys(open),
    samples: Record<string, number[]> = Object.fromEntries(names.map((n) => [n, []]));
  let reps = 1;
  for (;;) {
    const t = performance.now();
    for (let i = 0; i < reps; i++) call(open.ffi);
    if (performance.now() - t > 0.2) break;
    reps *= 2;
  }
  for (let round = 0; round < 1500; round++)
    for (let j = 0; j < names.length; j++) {
      const n = names[(j + round) % names.length],
        s = open[n],
        t = performance.now();
      for (let i = 0; i < reps; i++) call(s);
      if (round >= 5) samples[n].push(((performance.now() - t) * 1e6) / reps);
    }
  const med = (n: string) => samples[n].reduce((least, time) => Math.min(least, time));
  console.log(
    host.padEnd(5),
    label.padEnd(26),
    names.map((n) => n + " " + Math.round(med(n)) + " ns").join("  "),
  );
}
process.exit(0);
