// Copied beside the generated service, then compiled and run on each host by check-installed.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nativeCalls, openService, prefer, wasmCalls } from "native-boundary/binding";
// @ts-ignore The import exists only there.
import { textSearch } from "./textSearch.ts";
// @ts-ignore The import exists only there.
import type { TextSearch } from "./textSearch.ts";

const [file, moduleFile] = process.argv.slice(2);
assert(file && moduleFile);
const native = nativeCalls(file, textSearch);
const wasm = wasmCalls(readFileSync(moduleFile), textSearch);

function check(service: TextSearch, route: string) {
  // A renamed input reaches Rust and comes back under the name Rust writes.
  const found = service.findLines({ searchFor: "a" }, "ab\ncd\nea");
  assert.deepEqual(found, {
    ok: true,
    value: { lines: ["ab", "ea"], query: { text: "a", limit: null } },
  });
  const empty = service.findLines({ searchFor: "" }, "");
  assert(!empty.ok && empty.error.kind === "emptyQuery");
  const many = service.findLines({ searchFor: "a", limit: 1000 }, "");
  assert(!many.ok && many.error.kind === "tooMany" && many.error.limit === 1000);

  // Text and bytes cross exactly, including what a decoder likes to drop.
  for (const text of ["", "\uFEFFab\0", "ünï😀", "x".repeat(50_000)])
    assert.equal(service.reverse(service.reverse(text)), text);
  assert.throws(() => service.reverse("\uD800"), TypeError);
  for (const size of [0, 3, 50_000]) {
    const bytes = new Uint8Array(size).fill(7).subarray(size ? 1 : 0);
    const masked = service.mask(255, bytes);
    assert.equal(masked.length, bytes.length);
    assert(masked.every((byte: number) => byte === 248) && bytes.every((byte) => byte === 7));
    // The answer belongs to the caller, so a later call must not change it.
    service.reverse("zzzzzz");
    assert(masked.every((byte: number) => byte === 248));
    assert.equal(service.checksum(bytes), 7 * bytes.length);
  }

  // An answer larger than any buffer is collected, never computed again.
  service.resetRuns();
  for (const [run, length] of [1, 16_384, 16_385, 200_000, 5].entries())
    assert.equal(service.countRuns(length), String(run + 1).padStart(length, "0"));

  assert.equal(service.lastWord([]), null);
  assert.equal(service.lastWord([], "f"), "f");
  assert.equal(service.lastWord(["a", "b"] as const), "b");
  assert.equal(service.powerOfTwo(53 - 1), 2 ** 52);

  // A refused call says that nothing ran. A lost answer says that something may have.
  service.resetRuns();
  // @ts-expect-error a string is no length
  assert.throws(() => service.countRuns("1"), { effect: "none", message: /did not run/ });
  // @ts-expect-error the argument is required
  assert.throws(() => service.countRuns(), { effect: "none" });
  // @ts-expect-error there is one argument
  assert.throws(() => service.countRuns(1, 2), TypeError);
  assert.equal(service.countRuns(0), "1");
  assert.throws(() => service.powerOfTwo(60), { effect: "uncertain", message: /too large/ });
  assert.equal(service.reverse("ok"), "ko", route);
}

for (const [binding, route] of [
  [native, "FFI"],
  [wasm, "Wasm"],
  [prefer(wasm, native), "Wasm"],
] as const) {
  const opened = await openService(binding);
  if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
  assert.equal(opened.route, route);
  check(opened.value, route);
  // A panic stays inside Rust natively. WebAssembly cannot recover, so its instance is finished.
  assert.throws(
    () => opened.value.powerOfTwo(64),
    route === "FFI" ? { effect: "uncertain" } : Error,
  );
  if (route === "FFI") assert.equal(opened.value.reverse("ab"), "ba");
  else assert.throws(() => opened.value.reverse("ab"), { effect: "none", message: /new service/ });
  opened.value.close();
}

// A library built from other source fails to open instead of misreading a call.
for (const binding of [
  nativeCalls(file, { ...textSearch, symbol: "nb_text_search_old" }),
  wasmCalls(readFileSync(moduleFile), { ...textSearch, symbol: "nb_text_search_old" }),
]) {
  const stale = await openService(binding);
  assert(!stale.ok);
}
