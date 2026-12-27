// Runs in a browser page and in a Cloudflare Worker, neither of which has Node's modules.
import { checkBloodModule } from "./blood-module-client.mts";
import { checkBridgeShapes } from "./bridge-shapes-client.mts";
import { checkEveryEnding } from "./every-ending.mts";
// @ts-ignore The import exists only there.
import { lifeCycles } from "./lifeCycles.ts";
import { wasmCalls } from "native-boundary/binding";
import type { WasmSource } from "native-boundary/binding";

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
  await checkEveryEnding(wasmCalls(service, lifeCycles), 10);
  await checkBloodModule(blood);
  return "passed";
}
