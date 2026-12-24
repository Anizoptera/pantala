// Copied beside the files the Rust tests export, then compiled and run by check-exports.ts.
// @ts-ignore The import exists only there.
import { CarrierValues, isCarrier } from "./export/values/CarrierValues";
// @ts-ignore The import exists only there.
import type { Carrier } from "./export/values/carrier";

const inOrder: readonly Carrier[] = CarrierValues;
if (inOrder.join() !== 'plan-md,a "quoted" name,todo-json') throw Error(`Wrong list: ${inOrder}`);

const stored: unknown = "todo-json";
if (!isCarrier(stored)) throw Error("A value Rust writes was refused");
const known: Carrier = stored;

// Rust reads `old-name` but never writes it.
for (const foreign of ["old-name", "PlanMd", "", null, undefined, 0, ["plan-md"]])
  if (isCarrier(foreign)) throw Error(`${String(foreign)} passed as a Carrier`);

// A caller cannot widen the check for everyone else.
try {
  (CarrierValues as unknown as string[]).push("old-name");
  throw Error("unreachable");
} catch (error) {
  if (!(error instanceof TypeError)) throw Error("The value list can be changed", { cause: error });
}
export { known };
