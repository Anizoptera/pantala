// Real documents out: which route hands JS a whole real-world JSON document (deep, wide, many keys, number- or
// string-heavy) as plain JS values fastest, and what the result holds live? Every cell (route:doc) runs in a fresh
// process; the matrix runs twice, run 2 reversed. Each cell compares JSON.stringify of its result with that of
// JSON.parse of the file and prints ok=false on any difference; cell "plant" drops one value and must print ok=false.
// Routes: json_tree = Rust serialises its tree per call (cstring) + JSON.parse; json_text = Rust hands over JSON text
// it already holds (cstring) + JSON.parse; parse_only = JSON.parse of the text already in JS (no boundary: the floor
// of any JSON route); napi = napi builds the value (lib.rs `build`); tape / tape_atom = generic tape walked by JS, with
// key names cut by `slice` (substrings) or turned into property-key strings once per call (`Object.keys` of an object
// holding them), since every property store with a substring key may look its atom up again.
// Usage: bun trees.ts <crate dir> <dir of .json files>   (crate built: cargo rustc --release --lib -- -C link-arg=-undefined -C link-arg=dynamic_lookup)
import { dlopen, ptr } from "bun:ffi";
import { heapStats } from "bun:jsc";
const [dir, docs] = Bun.argv.slice(2) as [string, string];
const lib = `${dir}/target/release/libtreex.dylib`, cell = process.env.CELL;
const names = ["twitter", "citm_catalog", "canada", "github_events", "gsoc-2018", "marine_ik", "mesh", "instruments", "random", "update-center", "numbers"];
// tape_text: the producer holds only text, so Rust parses it to a tree, then writes the tape (atomised keys). rs_parse /
// rs_scan time Rust's parse alone, to a tree or allocating nothing (lib.rs), to split that cost. tape_sonic / rs_sonic:
// the same with sonic-rs (SIMD parse, arena tree) instead of serde_json. ROUTES=a,b limits a run.
const routes = process.env.ROUTES?.split(",") ?? ["json_tree", "json_text", "parse_only", "napi", "tape", "tape_atom", "tape_text", "tape_sonic", "walk_only", "rs_parse", "rs_sonic", "rs_scan"];
if (!cell) {
  const cells = names.flatMap(d => routes.map(r => `${r}:${d}`)).concat("plant:twitter");
  const t0 = performance.now();
  for (const run of [1, 2]) for (const c of run === 1 ? cells : [...cells].reverse()) {
    const p = Bun.spawnSync(["bun", import.meta.path, dir, docs], { env: { ...process.env, CELL: c } });
    console.log(`run${run} ` + (p.exitCode === 0 ? p.stdout.toString().trim() : `${c} | FAILED exit ${p.exitCode}: ${p.stderr.toString().trim().slice(-300)}`));
  }
  console.log(`study wall time ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(0);
}
const [route, name] = cell.split(":") as [string, string];
const path = `${docs}/${name}.json`, text = await Bun.file(path).text();
const f = dlopen(lib, {
  load: { args: ["cstring"], returns: "u32" },
  json_tree: { args: [], returns: "cstring" },
  json_text: { args: [], returns: "cstring" },
  tape_out: { args: ["ptr", "ptr", "ptr", "ptr", "ptr", "ptr", "ptr"], returns: "void" },
  tape_text: { args: ["ptr", "ptr", "ptr", "ptr", "ptr", "ptr", "ptr"], returns: "void" },
  rs_parse: { args: [], returns: "u32" },
  rs_scan: { args: [], returns: "u32" },
  tape_sonic: { args: ["ptr", "ptr", "ptr", "ptr", "ptr", "ptr", "ptr"], returns: "void" },
  rs_sonic: { args: [], returns: "u32" },
}).symbols;
const len = f.load(path);
const m = { exports: {} as { tree(): unknown } }; process.dlopen(m, lib);
// Upper bounds from the text length: every value takes at least one byte of text, a number or string at least two
// with its separator, and an object member at most three ops.
const ops = new Uint32Array(len * 3 + 16), fl = new Float64Array(len / 2 + 16), vb = new Uint8Array(len + 16), vo = new Uint32Array(len / 2 + 16);
const kb = new Uint8Array(len + 16), ko = new Uint32Array(len / 2 + 16), meta = new Uint32Array(4), dec = new TextDecoder();
const walk = (atom: boolean, fill = f.tape_out) => () => {
  fill(ptr(ops), ptr(fl), ptr(vb), ptr(vo), ptr(kb), ptr(ko), ptr(meta));
  const nk = meta[0]!, kt = dec.decode(kb.subarray(0, meta[1])), vt = dec.decode(vb.subarray(0, meta[2]));
  let keys = new Array<string>(nk), start = 0;
  for (let i = 0; i < nk; i++) { const e = ko[i]!; keys[i] = kt.slice(start, e); start = e; }
  // One object per key: `Object.keys` of a single object holding all keys lists integer-like keys ("138586341")
  // first in numeric order, which misnumbers the table (citm_catalog and gsoc-2018 came out wrong that way).
  if (atom) for (let i = 0; i < nk; i++) keys[i] = Object.keys({ [keys[i]!]: 0 })[0]!;
  let oi = 0, fi = 0, si = 0; start = 0;
  const val = (): unknown => {
    switch (ops[oi++]) {
      case 0: return fl[fi++];
      case 1: { const e = vo[si++]!, s = vt.slice(start, e); start = e; return s; }
      case 2: { const c = ops[oi++]!, o: Record<string, unknown> = {}; for (let k = 0; k < c; k++) { const key = keys[ops[oi++]!]!; o[key] = val(); } return o; }
      case 3: { const c = ops[oi++]!, a = new Array<unknown>(c); for (let k = 0; k < c; k++) a[k] = val(); return a; }
      case 4: return true; case 5: return false; default: return null;
    }
  };
  return val();
};
const run: () => unknown = {
  json_tree: () => JSON.parse(f.json_tree() as unknown as string),
  json_text: () => JSON.parse(f.json_text() as unknown as string),
  plant: () => { const v = JSON.parse(f.json_text() as unknown as string) as unknown[] | Record<string, unknown>; delete (v as Record<string, unknown>)[Object.keys(v)[0]!]; return v; },
  parse_only: () => JSON.parse(text),
  napi: () => m.exports.tree(),
  tape: walk(false),
  tape_atom: walk(true),
  tape_text: walk(true, f.tape_text),
  tape_sonic: walk(true, f.tape_sonic),
  rs_sonic: () => f.rs_sonic(),
  // The JS walk alone over a tape filled once in setup: with rs_scan it bounds a parser that writes the tape directly.
  walk_only: (() => { f.tape_out(ptr(ops), ptr(fl), ptr(vb), ptr(vo), ptr(kb), ptr(ko), ptr(meta)); return walk(true, () => {}); })(),
  rs_parse: () => f.rs_parse(),
  rs_scan: () => f.rs_scan(),
}[route]!;
// rs_* cells return no value, only a size: rs_parse the root container's length, rs_scan 1 for a clean parse.
const root = JSON.parse(text) as unknown[] | Record<string, unknown>;
const want = route === "rs_parse" || route === "rs_sonic" ? JSON.stringify(Array.isArray(root) ? root.length : Object.keys(root).length) : route === "rs_scan" ? "1" : JSON.stringify(root);
let ok = JSON.stringify(run()) === want;
const times: number[] = []; const budget = performance.now() + 300;
while (times.length < 5 || (performance.now() < budget && times.length < 500)) { const a = performance.now(); run(); times.push(performance.now() - a); }
const mean = times.reduce((x, y) => x + y, 0) / times.length; times.sort((x, y) => x - y);
// Live result size: JSC live heap + reported extra memory after a full collection (see objects/objects.ts).
const live = () => { Bun.gc(true); const h = heapStats(); return h.heapSize + h.extraMemorySize; };
const m0 = live(); const held = run(); const m1 = live(); ok &&= JSON.stringify(held) === want;
console.log(`${cell} | ${(times[times.length >> 1]! * 1e3).toFixed(0)} µs median | mean ${(mean * 1e3).toFixed(0)} | ${(len / 1024).toFixed(0)} KB text | live ${((m1 - m0) / 1024).toFixed(0)} KB | rounds ${times.length} | ok ${ok}`);
process.exit(0);
