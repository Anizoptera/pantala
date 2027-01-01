// Run mixed offers both without Node APIs and with a Worker's throwing permission stubs.
import { checkBloodModule } from "./blood-module-client.mts";
import { checkBridgeShapes } from "./bridge-shapes-client.mts";
import { checkEveryEnding } from "./every-ending.mts";
// @ts-ignore The import exists only there.
import { lifeCycles } from "./lifeCycles.ts";
// @ts-ignore The import exists only there.
import { wordTools } from "./wordTools.ts";
import { offerBuilds, statelessService, wasmCalls } from "@anizoptera/pantala/binding";
import type { WasmSource } from "@anizoptera/pantala/binding";

// A response still on its way is no module, and neither are bytes that lost their view.
// @ts-expect-error
export const early = (): WasmSource => fetch("/service.wasm");
// @ts-expect-error
export const unviewed: WasmSource = new ArrayBuffer(8);
export const either = (module: WebAssembly.Module, bytes: Uint8Array): WasmSource[] => [
  module,
  bytes,
];

export async function checkWithoutServer(service: WasmSource, blood: WasmSource) {
  await checkBridgeShapes(undefined, service);
  // The same bundle can run on a server. Absent loaders must leave Wasm reachable.
  await checkEveryEnding(
    offerBuilds(lifeCycles, {
      native: "/service.so",
      addon: { file: "/service.node", serve: "serve" },
      wasm: service,
    }),
    10,
  );
  // Rust built for `wasm32-wasip1` has a clock and random numbers here too.
  const machine = () => statelessService(wordTools, wasmCalls(service, wordTools)).machine();
  const [first, second] = [machine(), machine()];
  if (!first || !second || first[1] === second[1] || Math.abs(Date.now() - first[0]) > 60_000)
    throw new Error("Rust found no clock or random numbers: " + first + " and " + second);
  await checkBloodModule(blood, "/crash.so");
  return "passed";
}
