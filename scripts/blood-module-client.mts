// A real Blood module, on every host with WebAssembly. scripts/blood-0.0.23.wasm is scripts/crash.blood
// built by Blood 0.0.23 with `--emit cdylib --target wasm32-unknown-unknown`.
// Set the memory section maximum to 48 pages after compilation. Keep the
// minimum and code unchanged. Without this cap the reuse check loses teeth.
import { strict as assert } from "node:assert";
import { openService, prefer } from "native-boundary/binding";
import type { WasmSource } from "native-boundary/binding";
import { bloodLibrary, bloodModule } from "native-boundary/blood";
import type { BloodCrash } from "native-boundary/blood";

/** The same for both builds, the native one included. */
export const declarations = {
  crash_divide: { args: ["i32", "i32"], returns: "i32" },
  crash_half: { args: ["f64"], returns: "f64" },
  half: { symbol: "crash_half", args: ["f64"], returns: "f64" },
  crash_fill: { args: ["bytes+usize", "u8", "u64"], returns: "void" },
  crash_heap: { args: ["u64"], returns: "u64" },
} as const;

export function crashed(run: () => unknown): BloodCrash {
  try {
    run();
  } catch (error) {
    return error as BloodCrash;
  }
  throw new Error("The crash came back as an answer.");
}

export async function checkBloodModule(source: WasmSource, native?: string) {
  const mutable = { args: [...declarations.crash_half.args], returns: "f64" as "f64" | "void" };
  const forms = { ...declarations, crash_half: mutable };
  const wasm = bloodModule(source, forms);
  const binding = native ? prefer(bloodLibrary(native, forms), wasm) : wasm;
  // Neither opening nor calling may reinterpret a signature already supplied.
  mutable.returns = "void";
  mutable.args.length = 0;
  Reflect.deleteProperty(forms, "crash_heap");
  async function open() {
    const opened = await openService(binding);
    if (!opened.ok) throw new AggregateError(opened.error.causes, opened.error.message);
    assert.equal(opened.route, "Wasm");
    return opened.value;
  }
  const first = await open();
  const second = await open();
  assert.equal(first.crash_divide(-7, 2), -3);
  assert.equal(first.crash_half(5), 2.5);
  assert.equal(first.half(5), 2.5);
  assert.equal(first.crash_heap(100n), 100n);
  const bytes = new Uint8Array(8).subarray(2, 6);
  Object.defineProperty(bytes, "length", { value: 1 });
  // Four unreturned loans exceed the entire 3 MB module even without its stack.
  const large = new Uint8Array(1 << 20);
  for (let round = 0; round < 4; round++) first.crash_fill(large, 1, 2n ** 40n);
  assert(large.every((byte) => byte === 1));
  first.crash_fill(bytes, 255, 99);
  first.crash_fill(new Uint8Array(), 1, 99);
  assert.deepEqual([...new Uint8Array(bytes.buffer)], [0, 0, 255, 255, 255, 255, 0, 0]);
  const refused = { name: "TypeError", effect: "none" };
  assert.throws(() => first.crash_fill(bytes, 256, 99), refused);
  assert.throws(() => first.crash_divide(2 ** 31, 1), refused);
  // @ts-expect-error there are two arguments
  assert.throws(() => first.crash_divide(1), refused);

  // The number of the crash is the one the native build reports, and so is what it changed.
  const byZero = crashed(() => first.crash_divide(1, 0));
  assert.deepEqual([byZero.effect, byZero.code], ["uncertain", 2]);
  assert.throws(() => first.crash_divide(4, 2), { effect: "none", message: /Open it again/ });
  const filling = crashed(() => second.crash_fill(bytes, 7, 2));
  assert.deepEqual([filling.effect, filling.code], ["uncertain", 9]);
  assert.deepEqual([...bytes], [7, 7, 255, 255]);
  first.close();
  second.close();
  const third = await open();
  assert.equal(third.crash_divide(4, 2), 2);
  third.close();
}
