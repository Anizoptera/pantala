// Runs every cell of a harness (bench.ts, matrix.ts) in its own fresh process, one after another,
// and prints each group's routes fastest first. One process per cell: cells sharing a process
// charge each other's garbage collection (a 1 KB copy timed 21 µs beside 1 MB cells, 0.1 µs alone).
// NOT isolated: each process still builds EVERY cell's inputs and runs every cell's answer check
// before timing its own cell, so process-wide engine state those set (JSC's per-built-in array
// allocation profile made an Array.from number input generic storage, 6x slower to copy) reaches
// the timed cell. Read an input's representation (bun:jsc describe) before quoting its figure.
// Usage: bun run.ts <harness.ts> <dir>
const [harness, dir] = [Bun.argv[2]!, Bun.argv[3]!];
const run = async (cell: string) => {
  const p = Bun.spawn(["bun", harness, dir], { env: { ...process.env, CELL: cell }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`cell ${cell} exited ${code}: ${err.slice(-400)}`);
  return out.trim().split("\n").at(-1)!;
};
const count = +(await run("count"));
type R = { group: string; row: string; route: string; med: number; lo: number; hi: number };
const rows: R[] = [];
for (let i = 0; i < count; i++) {
  const c = JSON.parse(await run(String(i))) as { group: string; row: string; route: string; t: number[] };
  const s = [...c.t].sort((a, b) => a - b);
  rows.push({ group: c.group, row: c.row, route: c.route, med: s[2]!, lo: s[0]!, hi: s[4]! });
}
const fmt = (ns: number) => ns < 1e3 ? `${ns.toFixed(0)} ns` : ns < 1e6 ? `${(ns / 1e3).toFixed(1)} µs` : `${(ns / 1e6).toFixed(2)} ms`;
const keys = [...new Set(rows.map(r => `${r.group} | ${r.row}`))];
for (const k of keys) {
  const g = rows.filter(r => `${r.group} | ${r.row}` === k).sort((a, b) => a.med - b.med);
  console.log(`\n## ${k}`);
  for (const r of g) console.log(`${r.route} | ${fmt(r.med)} | ${fmt(r.lo)}–${fmt(r.hi)} | ${(r.med / g[0]!.med).toFixed(2)}x`);
}
