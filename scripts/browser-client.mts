// Run mixed offers both without Node APIs and with a Worker's throwing permission stubs.
import { checkBloodModule } from "./blood-module-client.mts";
import { checkBridgeShapes } from "./bridge-shapes-client.mts";
import { checkEveryEnding } from "./every-ending.mts";
// @ts-ignore The import exists only there.
import { lifeCycles } from "./lifeCycles.ts";
import { offerBuilds } from "native-boundary/binding";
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
  // The same bundle can run on a server. Absent loaders must leave Wasm reachable.
  await checkEveryEnding(
    offerBuilds(lifeCycles, {
      native: "/service.so",
      addon: { file: "/service.node", serve: "serve" },
      wasm: service,
    }),
    10,
  );
  await checkBloodModule(blood, "/crash.so");
  return "passed";
}
