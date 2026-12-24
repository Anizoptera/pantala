import { dlopen } from "bun:ffi";
import { bunTable } from "./host-values";

export function openBunServices<T extends object>(
  file: string,
  shim: string,
  addresses: { readonly [K in keyof T]-?: string },
): <K extends keyof T & string>(key: K) => T[K] {
  // A compiled asset can be virtual. Use the exact path and keep both owners
  // with the process installation, including after a constructor throws.
  const bridge = { exports: {} };
  const table = bunTable(
    dlopen,
    file,
    () => {
      process.dlopen(bridge, shim);
      return bridge.exports;
    },
    addresses,
  );
  return (key) => table.create(key) as T[typeof key];
}
