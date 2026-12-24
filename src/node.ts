import { nodeValues } from "./host-values";
import { stopRetry } from "./retry";
import { rollbackBinding as failTransfer } from "./open";

export function openLinkedValues(
  file: string,
  bridge: { bridge: string; abi: string; register: string; name: string },
): unknown {
  const mismatch = Symbol();
  const host = nodeValues(file, bridge, mismatch).acquire();
  if (!host) throw stopRetry(new Error("Native host registration is in progress"));
  if (host.exports === mismatch) {
    const error = new Error(
      `Node FFI host requires module ABI ${host.version}. Use a matching Node runtime (current ABI ${process.versions.modules}).`,
    );
    return failTransfer(error, () => host.release?.());
  }
  return host.exports;
}
