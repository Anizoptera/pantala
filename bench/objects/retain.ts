// Does a string kept from `slice` keep its whole parent text alive, and which copy detaches it? Keeps one 8-character
// result from each of 20 fresh 8M-character parents and reads allocator memory after 1, 10 and 20: growth of about one
// parent per kept string means retention. Read the growth, never the first level: a single before/after reading
// carries allocator warm-up and showed retention for whichever method ran first.
// Usage: bun retain.ts <plain|concatEmpty|toWellFormed|objectKey|encodeDecode|charAtTouch> [u]   (u = non-ASCII parent)
import { memoryUsage } from "bun:jsc";
const enc = new TextEncoder(), dec = new TextDecoder();
const ways: Record<string, (s: string) => string> = {
  plain: s => s, concatEmpty: s => s.concat(""), toWellFormed: s => s.toWellFormed(),
  objectKey: s => { const o: Record<string, number> = {}; o[s] = 1; return Object.keys(o)[0]!; },
  encodeDecode: s => dec.decode(enc.encode(s)), charAtTouch: s => { s.charCodeAt(0); return s; },
};
const name = Bun.argv[2]!, f = ways[name]!, nonAscii = Bun.argv[3] === "u";
const kept: string[] = [], mb: number[] = [];
for (let i = 0; i < 20; i++) {
  kept.push((() => { const all = dec.decode(enc.encode((nonAscii ? "é" : "y").repeat(8_000_000) + i)); return f(all.slice(3, 11)); })());
  Bun.gc(true); mb.push(memoryUsage().current / 1048576);
}
console.log(`${name}${nonAscii ? " (non-ASCII)" : ""}: MB after 1/10/20 kept: ${mb[0]!.toFixed(0)} ${mb[9]!.toFixed(0)} ${mb[19]!.toFixed(0)}; ok ${kept.every(s => s.length === 8)}`);
