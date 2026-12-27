// Runs the law of choosing a build on a host whose launch command forbids or lacks some routes.
import { checkEveryChoice } from "./every-choice.mts";

const [withheld, native, wasm, addon] = process.argv.slice(2);
if (!withheld || !native || !wasm)
  throw Error("Pass the withheld routes, the library, the module and perhaps the addon.");
await checkEveryChoice(native, wasm, addon, withheld.split(","));
