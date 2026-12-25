import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blocksBindingFallback, borrowService } from "native-boundary/open";
import type { Binding } from "native-boundary/binding";
import {
  cachedBinding,
  nativeLibrary,
  openService,
  prefer,
  shareService,
  wasmBinding,
} from "native-boundary/binding";

const [file, moduleFile] = process.argv.slice(2);
assert(file && moduleFile);
const bytes = readFileSync(moduleFile);
const scalar = { parameters: ["i64"], result: "i64" } as const;
let calls = 0;
const multiplier = {
  parameters: [],
  result: "i64",
  failure: 0n,
  call: () => {
    calls++;
    return 3n;
  },
} as const;
const wasm = wasmBinding(bytes, { boundary_scale: scalar }, { env: { multiplier } });
const wrong = wasmBinding(
  bytes,
  { boundary_scale: scalar },
  { env: { multiplier: { ...multiplier, result: "i32", failure: 0, call: () => 3 } } },
);
const signature =
  "Bun" in globalThis
    ? { args: ["i64"], returns: "i64" }
    : "Deno" in globalThis
      ? { parameters: ["i64"], result: "i64" }
      : { arguments: ["i64"], return: "i64" };
const native = nativeLibrary(file, { boundary_scale: signature }, (raw) => {
  if (
    !raw ||
    typeof raw !== "object" ||
    !("boundary_scale" in raw) ||
    typeof raw.boundary_scale !== "function"
  )
    throw Error("Missing Rust scale operation.");
  const scale = raw.boundary_scale;
  return {
    boundary_scale(value: bigint) {
      const result: unknown = scale(value);
      if (typeof result !== "bigint") throw Error("Expected an exact integer.");
      return result;
    },
  };
});

// The result would round if any boundary passed through a JS Number.
const input = 9007199254740993n;
const output = 27021597764222980n;
// Method syntax permits narrower arguments even under strict TypeScript.
// Check the public composition, where a fallback would inherit that promise.
export function rejectNarrowFallback(
  oneInput: Binding<{ boundary_scale(value: typeof input): bigint }>,
) {
  // @ts-expect-error a route for one literal cannot replace a general operation
  prefer(native, oneInput);
}
const denied = await openService(wrong);
assert(!denied.ok && denied.error.kind === "refused");
// Losing the first answer after a real call must stop an older outer loader.
// The same signature mismatch before startup must still allow recovery.
const lost = cachedBinding(
  wasmBinding(bytes, { boundary_scale: scalar }, { env: { multiplier } }, (host) => {
    host.boundary_scale(1n);
    throw Error("Lost service");
  }),
);
const beforeLoss = calls;
for (const failure of [denied, lost(), lost()]) {
  if (failure.ok) throw Error("Expected failed open");
  assert.equal(blocksBindingFallback(failure.error), failure !== denied);
  let retries = 0;
  const recover = () =>
    borrowService(
      (): object => {
        throw failure.error;
      },
      () => ({ retries: ++retries }),
    );
  if (failure === denied) recover();
  else assert.throws(recover, (error) => error === failure.error);
  assert.equal(retries, failure === denied ? 1 : 0);
}
assert.equal(calls, beforeLoss + 1);
const read = cachedBinding(wasm);
const result = read();
if (!result.ok) throw result.error;
assert.equal(result.value.boundary_scale(input), output);
// A callback may fail after taking effect. Keep its failure terminal through
// the Wasm return value and the package's separate loader entry point.
const pendingMultiplier = {
  ...multiplier,
  call(): bigint {
    // @ts-expect-error JS bypasses the callback signature
    return Promise.resolve(multiplier.call());
  },
};
const pending = cachedBinding(
  wasmBinding(bytes, { boundary_scale: scalar }, { env: { multiplier: pendingMultiplier } }),
)();
if (!pending.ok) throw pending.error;
const beforePending = calls;
assert.throws(
  () => pending.value.boundary_scale(input),
  (error) => {
    assert.throws(
      () =>
        borrowService(
          (): object => {
            throw error;
          },
          () => ({ scaled: result.value.boundary_scale(input) }),
        ),
      (outer) => outer === error,
    );
    return blocksBindingFallback(error);
  },
);
assert.equal(calls, beforePending + 1);
// @ts-expect-error a borrowed service cannot unload the module
assert.equal(result.value.close, undefined);
// @ts-expect-error an i64 parameter cannot be passed as a JS Number
assert.throws(() => result.value.boundary_scale(1), TypeError);
for (const [plan, expected] of [
  [native, "FFI"],
  [wasm, "Wasm"],
  [prefer(wrong, native), "FFI"],
  [prefer(wasm, native), "Wasm"],
] as const) {
  const before = calls;
  const opened = await openService(plan);
  if (!opened.ok) throw opened.error;
  const { boundary_scale: scale, close } = opened.value;
  try {
    assert.equal(opened.route, expected);
    assert.equal(scale(input), output);
    assert.equal(calls - before, Number(expected === "Wasm"));
  } finally {
    close();
  }
  assert.throws(() => scale(input));
}
const borrow = shareService(wasm);
// JS can pass the controller by mistake. Neither joining a pending open
// nor borrowing a live instance may skip cancellation validation.
async function rejectController(open: typeof borrow) {
  // @ts-expect-error a controller cannot signal withdrawal directly
  const rejected = await open(new AbortController());
  assert(!rejected.ok && rejected.error.kind === "failed" && rejected.error.effect === "none");
  assert.equal(rejected.steps.length, 0);
}
await rejectController((signal) => openService(wasm, signal));
const [a, b] = await Promise.all([borrow(), borrow(), rejectController(borrow)]);
if (!a.ok) throw a.error;
if (!b.ok) throw b.error;
a.value.close();
await rejectController(borrow);
assert.equal(b.value.boundary_scale(input), output);
b.value.close();
