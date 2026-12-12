// Usage: bun <flags> flags.ts <dir> — reports which native routes the process flags leave open.
import { dlopen, cc } from "bun:ffi";
const dir = Bun.argv[2]!, lib = `${dir}/target/release/libxfer2.dylib`;
const tryIt = (name: string, fn: () => unknown) => { try { fn(); return `${name} ok`; } catch (e) { return `${name} throws ${(e as any).code ?? ""} ${String(e).slice(0, 60)}`; } };
console.log([
  tryIt("dlopen", () => dlopen(lib, { nop: { args: [], returns: "void" } }).symbols.nop()),
  tryIt("cc", () => cc({ source: `${dir}/t.c`, symbols: { one: { args: [], returns: "i32" } } }).symbols.one()),
  tryIt("process.dlopen", () => process.dlopen({ exports: {} } as never, `${Bun.argv[3]}/target/release/libxfer.dylib`)),
].join(" | "));
