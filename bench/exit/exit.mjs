// One process per ending (Bun or Node): arm every native cleanup hook, then end the way argv[3] names.
// Usage: <bun|node> exit.mjs <lib path> <ending>. Markers go to fd 2 with writeSync: Node's stderr is asynchronous
// on macOS pipes, so a buffered marker could be lost at exit and read as "did not run".
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { writeSync } from "node:fs";
const [lib, ending] = isMainThread ? [process.argv[2], process.argv[3]] : workerData;
const w = (s) => writeSync(2, `MARK ${s}\n`);
const m = { exports: {} }; process.dlopen(m, lib); const x = m.exports;
globalThis.keep = [x.armAll(isMainThread ? 0 : 1, () => {})];
if (typeof Bun !== "undefined") { const { toArrayBuffer } = await import("bun:ffi"); globalThis.keep.push(toArrayBuffer(x.staticPtr(), 0, 8, x.staticPtr(), x.deallocAddr()) /* a ctx of 0 throws ERR_INVALID_ARG_TYPE */); }
process.on("exit", () => w(isMainThread ? "js-exit" : "js-exit-worker"));
if (!isMainThread) { parentPort.postMessage("armed"); setInterval(() => {}, 1000); }
else {
  const jsSig = { "sigterm-js": "SIGTERM", "sigint-js": "SIGINT", "sighup-js": "SIGHUP", "sigusr1-js": "SIGUSR1" }[ending];
  if (jsSig) process.on(jsSig, () => { x.shutdown(); process.exit(0); });
  if (ending === "throw-handled") process.on("uncaughtException", (e) => { w("uncaught-handler"); x.shutdown(); process.exit(1); });
  if (ending === "sigterm-async") process.on("SIGTERM", async () => { w("async-start"); await new Promise(r => setTimeout(r, 100)); w("async-after-100ms"); x.shutdown(); process.exit(0); });
  if (ending === "rejection-handled") process.on("unhandledRejection", () => { w("rejection-handler"); x.shutdown(); process.exit(1); });
  if (ending === "exit-calls-shutdown") process.on("exit", () => x.shutdown());
  if (ending === "sigterm-native") { process.on("SIGTERM", () => { w("js-sigterm"); process.exit(0); }); x.armNativeSigterm(); }
  if (ending === "worker-terminate") { const wk = new Worker(new URL(import.meta.url), { workerData: [lib, ending] }); await new Promise(r => wk.once("message", r)); await wk.terminate(); w("main-after-terminate"); }
  w("ready");
  switch (ending) {
    case "natural": case "worker-terminate": break;
    case "exit": process.exit(0);
    case "throw": throw new Error("boom");
    case "unhandled-rejection": Promise.reject(new Error("boom")); break;
    case "abort": process.abort();
    case "rejection-handled": Promise.reject(new Error("boom")); break;
    case "throw-handled": throw new Error("boom");
    case "rust-panic-js-thread": x.panicHere(); break;
    case "rust-panic-worker-thread": x.panicThread(); setTimeout(() => w("js-alive-after-panic"), 300); break;
    case "js-throw-in-tsfn": x.throwFromThread(() => { throw new Error("boom"); }); setTimeout(() => w("js-alive-after-throw"), 300); break;
    case "js-throw-in-jscallback": {
      if (typeof Bun === "undefined") { w("skip-node"); break; }
      const { dlopen, JSCallback } = await import("bun:ffi");
      const f = dlopen(lib, { call_from_thread: { args: ["function"], returns: "void" } }).symbols;
      globalThis.keep.push(new JSCallback(() => { throw new Error("boom"); }, { args: [], returns: "void", threadsafe: true }));
      f.call_from_thread(globalThis.keep.at(-1)); setTimeout(() => w("js-alive-after-throw"), 300); break;
    }
    case "exit-calls-shutdown": process.exit(0);
    case "rust-segv": x.segv(); break;
    case "rust-thread-exit": x.threadExit(); setInterval(() => {}, 1000); break;
    case "sigpipe": w(`write=${x.sigpipe()}`); break;
    default: setInterval(() => {}, 1000); // a signal ending: wait for the driver's signal
  }
}
