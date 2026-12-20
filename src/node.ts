import type * as NodeFfi from "node:ffi";
import type { ArgumentType, ReturnType as NativeReturnType } from "node:ffi";
import { nodeValues } from "./host-values";
import { stopRetry } from "./retry";
import type {
  CommandHost,
  NativeFfiDefinitions,
  NativeFfiFunction,
  NativeFfiLibrary,
} from "native-boundary/commands";
import { rollbackBinding as failTransfer } from "./open";

// Lookup initializes FFI even on an idle import. Both FFI routes share the
// runtime permission and module, but only host values need the bridge.
let builtin: typeof NodeFfi | undefined;
let nativeFfiFailure: Error | undefined;

function openLibrary(path: string) {
  if (nativeFfiFailure !== undefined) throw nativeFfiFailure;
  builtin ??= process.getBuiltinModule("node:ffi");
  if (builtin === undefined) {
    nativeFfiFailure = new Error(
      "Node FFI is unavailable. Use a development host with node:ffi enabled.",
    );
    throw nativeFfiFailure;
  }
  try {
    return { ffi: builtin, library: new builtin.DynamicLibrary(path) };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ERR_ACCESS_DENIED")
      nativeFfiFailure = error;
    throw error;
  }
}

export function commandHost(file: string, schemaSymbol: string): CommandHost {
  return {
    schemaSymbol,
    wakeup: "event-loop",
    open: openNativeFfi.bind(undefined, file),
    get failure() {
      return nativeFfiFailure;
    },
  };
}

export function openLinkedValues(
  file: string,
  bridge: { bridge: string; abi: string; register: string; name: string },
): unknown {
  // Both entry points must see the same registration and cleanup verdict.
  const mismatch = Symbol();
  const host = nodeValues(file, bridge, mismatch, openLibrary).acquire();
  if (!host) throw stopRetry(new Error("Native host registration is in progress"));
  if (host.exports === mismatch) {
    const error = new Error(
      `Node FFI host requires module ABI ${host.version}. Use a matching Node runtime (current ABI ${process.versions.modules}).`,
    );
    return failTransfer(error, () => host.release?.());
  }
  return host.exports;
}

function openNativeFfi(path: string, definitions: NativeFfiDefinitions): NativeFfiLibrary {
  const { ffi, library } = openLibrary(path);
  let closed = false;
  const symbols: Record<string, NativeFfiFunction> = {};
  try {
    for (const [name, signature] of Object.entries(definitions)) {
      const lengths: number[] = [];
      // The host parser validates ABI names; only Bun's view-length shorthand needs adapting.
      const call = library.getFunction(name, {
        arguments: signature.args.map((type, index) => {
          if (type !== "buffer_length") return type;
          lengths.push(index);
          return "u64";
        }) as ArgumentType[],
        return: (signature.returns === "cstring" ? "ptr" : signature.returns) as NativeReturnType,
      });
      symbols[name] = (...args) => {
        if (closed) throw new Error("the native library is closed");
        // The rest array belongs to this invocation. Scalar calls need no conversion.
        for (const index of lengths) {
          const value = args[index];
          if (!ArrayBuffer.isView(value))
            throw new Error("pass the same byte view for a native buffer and its length");
          args[index] = BigInt(value.byteLength);
        }
        const result = call(...args);
        // Node exposes pointer/string conversion separately; copy while the
        // library still owns the bootstrap allocation, as Bun's cstring does.
        return signature.returns === "cstring" && typeof result === "bigint"
          ? ffi.toString(result)
          : result;
      };
    }
  } catch (error) {
    return failTransfer(error, () => library.close());
  }
  return {
    symbols,
    createWakeup(input) {
      if (closed) throw new Error("the native library is closed");
      if (!("getCurrentEventLoop" in ffi) || typeof ffi.getCurrentEventLoop !== "function")
        throw new Error("Node FFI has no event loop");
      const eventLoop: unknown = ffi.getCurrentEventLoop();
      if (typeof eventLoop !== "bigint")
        throw new Error("Node FFI returned an invalid event-loop pointer");
      const system = new ffi.DynamicLibrary(process.platform === "win32" ? process.execPath : null);
      // A raw libuv callback does not give Promise continuations a Node checkpoint.
      // Post once through Node; Rust owns scheduling, state and native handle close.
      let pointer: bigint | undefined;
      try {
        const callback = library.registerCallback(
          { arguments: ["u64"], return: "void" },
          (receipt) => {
            setImmediate(input.receive, receipt);
          },
        );
        pointer = callback;
        library.refCallback(callback);
        const reference = input.openNodeLoop(
          eventLoop,
          callback,
          system.getSymbol("uv_handle_size"),
          system.getSymbol("uv_async_init"),
          system.getSymbol("uv_async_send"),
          system.getSymbol("uv_close"),
          system.getSymbol("uv_handle_get_data"),
          system.getSymbol("uv_handle_set_data"),
        );
        if (typeof reference !== "bigint" || reference === 0n)
          throw new Error("native Node event-loop registration failed");
        return {
          kind: "event-loop",
          reference,
          close() {
            library.unregisterCallback(callback);
            return system.close();
          },
        };
      } catch (error) {
        return failTransfer(
          error,
          () => {
            if (pointer !== undefined) library.unregisterCallback(pointer);
          },
          () => system.close(),
        );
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
