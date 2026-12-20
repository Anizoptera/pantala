import type { FFIFunction } from "bun:ffi";
import { dlopen, FFIType, JSCallback } from "bun:ffi";
import { MessageChannel } from "node:worker_threads";
import { bunTable } from "./host-values";
import type {
  CommandHost,
  NativeFfiDefinitions,
  NativeFfiFunction,
  NativeFfiLibrary,
} from "native-boundary/commands";
import { rollbackBinding as failTransfer } from "./open";

export function commandHost(file: string, schemaSymbol: string): CommandHost {
  return { schemaSymbol, wakeup: "threadsafe", open: openNativeFfi.bind(undefined, file) };
}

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

type AbiName = Extract<keyof typeof FFIType, NonNullable<FFIFunction["args"]>[number]>;
function abiType(name: string): AbiName {
  const key = name as AbiName;
  if (typeof FFIType[key] !== "number") throw new Error(`unsupported native ABI type: ${name}`);
  // Bun 1.4.4 rejects numeric buffer/buffer_length enums while accepting their names.
  return key;
}

function openNativeFfi(path: string, definitions: NativeFfiDefinitions): NativeFfiLibrary {
  const library = dlopen(
    path,
    Object.fromEntries(
      Object.entries(definitions).map(([name, signature]) => [
        name,
        {
          args: signature.args.map(abiType),
          returns: abiType(signature.returns),
        },
      ]),
    ),
  );
  let closed = false;
  // dlopen resolves every requested symbol or fails. Keep Bun's generated call stubs
  // direct; the private owner stops native callers before releasing this library.
  const symbols = library.symbols as Readonly<Record<string, NativeFfiFunction>>;
  return {
    symbols,
    createWakeup(input) {
      if (closed) throw new Error("the native library is closed");
      const callback = new JSCallback(input.receive, {
        args: ["u64"],
        returns: "void",
        threadsafe: true,
      });
      const pointer = callback.ptr;
      if (pointer === null) {
        return failTransfer(new Error("native callback creation failed"), () => callback.close());
      }
      // A threadsafe callback alone lets Bun exit during the last pending read.
      // One idle channel per wakeup gives us a ref without timers or polling.
      try {
        const { port1, port2 } = new MessageChannel();
        return {
          kind: "threadsafe",
          pointer,
          loop: port1,
          close() {
            port1.close();
            port2.close();
            return callback.close();
          },
        };
      } catch (error) {
        return failTransfer(error, () => callback.close());
      }
    },
    close() {
      if (!closed) {
        closed = true;
        return library.close();
      }
    },
  };
}
