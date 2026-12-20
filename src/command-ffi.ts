import { Buffer } from "node:buffer";
import { isDeepStrictEqual } from "node:util";
import { closeBinding, rollbackBinding } from "./open";
import { synchronous } from "./release";
import type {
  CommandHost,
  CommandSchema,
  NativeFfiLibrary,
  NativeFfiFunction,
  NativeFfiWakeup,
} from "./commands";

export function checkedReceipt(receipt: unknown) {
  if (typeof receipt === "bigint" && BigInt.asUintN(64, receipt) === receipt) return receipt;
  synchronous(receipt);
  throw new Error("Invalid native receipt. Submission outcome unknown, do not retry.");
}
export function checkedSchema<K extends string>(actual: CommandSchema<K>, discovery = actual) {
  if (typeof actual.tableId !== "string" || !actual.tableId)
    throw new Error("Missing command table identity. Rebuild the native library.");
  // Cursors cross calls. Numeric codes stay local and must identify one meaning each.
  if (
    !Number.isSafeInteger(actual.cursorBytes) ||
    actual.cursorBytes <= 0 ||
    actual.cursorBytes !== discovery.cursorBytes
  )
    throw new Error("Incompatible command cursor layout");
  const { pending, value, absent, failed, released } = actual.statuses;
  for (const codes of [
    Object.values(actual.operations),
    [pending, value, absent, failed, released],
  ]) {
    if (
      new Set(codes).size !== codes.length ||
      codes.some(
        (code) =>
          typeof code !== "number" || !Number.isInteger(code) || code < 0 || code > 0xffff_ffff,
      )
    )
      throw new Error("Invalid or ambiguous command codes");
  }
  return actual;
}
export function completedStatus(status: unknown, actual: CommandSchema, schema: CommandSchema) {
  // Normalize only after interpreting the accepting instance's reply.
  const { value, absent, failed } = actual.statuses;
  if (status === value) return schema.statuses.value;
  if (status === absent) return schema.statuses.absent;
  if (status === failed) return schema.statuses.failed;
  throw new Error(
    "Invalid native completion status. Operation accepted, outcome unknown. Do not retry.",
  );
}
export function commandFfi<K extends string>(
  adapter: CommandHost,
  roles: readonly (keyof CommandSchema["symbols"])[],
) {
  type Schema = CommandSchema<K>;
  // Only this signature survives a library replacement between discovery and use.
  const bootstrapSignature = { [adapter.schemaSymbol]: { args: [], returns: "cstring" } };

  function readFfiSchema(): Schema {
    // This fixed C bootstrap precedes the generated symbol vocabulary. Loading
    // direct FFI must work even when the value bridge cannot open.
    const bootstrap = adapter.open(bootstrapSignature);
    let decoded: Schema;
    try {
      decoded = checkedSchema(ffiSchema(bootstrap));
    } catch (error) {
      return rollbackBinding(error, bootstrap.close);
    }
    closeBinding(bootstrap.close);
    return decoded;
  }

  function ffiSchema(library: NativeFfiLibrary): Schema {
    const encoded = library.symbols[adapter.schemaSymbol]?.();
    if (typeof encoded !== "string") throw new Error("native FFI schema is unavailable");
    return JSON.parse(encoded) as Schema;
  }

  // A direct call needs neither the value factories nor Node's wakeup on Bun.
  const required = adapter.wakeup === "threadsafe" ? roles : [...roles, "nodeLoopOpen" as const];

  function directSignatures({ symbols }: Schema) {
    return {
      ...Object.fromEntries(
        required.map((key) => {
          const { name, arguments: args, result: returns } = symbols[key];
          return [name, { args, returns }];
        }),
      ),
      ...bootstrapSignature,
    };
  }

  function dispatchSchema(library: NativeFfiLibrary, discovery: Schema) {
    const actual = ffiSchema(library);
    // The host compiled these stubs from discovery. Never call one with a different ABI.
    for (const key of required) {
      if (!isDeepStrictEqual(actual.symbols[key], discovery.symbols[key]))
        throw new Error(`Incompatible command FFI symbol: ${key}`);
    }
    return checkedSchema(actual, discovery);
  }
  function loadFfi(schema: Schema) {
    const library = adapter.open(directSignatures(schema));
    let callback: NativeFfiWakeup | undefined;
    try {
      const actual = dispatchSchema(library, schema);
      const resolve = (symbol: Schema["symbols"]["invoke"]): NativeFfiFunction => {
        const foreign = library.symbols[symbol.name];
        if (foreign === undefined) throw new Error(`missing native symbol: ${symbol.name}`);
        return foreign;
      };
      const readStatus = resolve(schema.symbols.resultStatus);
      const releaseReference = resolve(schema.symbols.releaseReference);
      const waiters = new Map<bigint, () => void>();
      callback = library.createWakeup({
        receive(receipt) {
          // A synchronous wake can precede invoke's return. Registration finishes
          // on this stack, so a single deferred lookup also drops stale wakes.
          const resume = waiters.get(receipt);
          if (resume) resume();
          else queueMicrotask(() => waiters.get(receipt)?.());
        },
        // Bun uses its threadsafe callback; only Node needs this optional native export.
        get openNodeLoop() {
          return resolve(schema.symbols.nodeLoopOpen);
        },
      });
      const loop = callback.kind === "threadsafe" ? callback.loop : undefined;
      const pointer = callback.kind === "threadsafe" ? callback.pointer : null;
      const host = callback.kind === "event-loop" ? callback.reference : 0n;
      const invoke = resolve(schema.symbols.invoke);
      const lengthOf = resolve(schema.symbols.resultLength);
      const cursorLengthOf = resolve(schema.symbols.resultCursorLength);
      const copy = resolve(schema.symbols.resultCopy);
      const cancelTurn = resolve(schema.symbols.cancelTurn);
      async function result(
        receipt: bigint,
      ): Promise<{ status: number; bytes: Buffer; cursor: Buffer }> {
        // Node already owns a referenced libuv handle per completion. Bun shares
        // one reference across overlapping calls until the last waiter resumes.
        if (waiters.size === 0) loop?.ref();
        await new Promise<void>((resume) => {
          waiters.set(receipt, resume);
        });
        waiters.delete(receipt);
        if (waiters.size === 0) loop?.unref();
        // A throwing native read must reject the owning call, never escape its wake callback.
        const status = completedStatus(readStatus(receipt), actual, schema);
        const length = Number(lengthOf(receipt));
        const cursorLength = Number(cursorLengthOf(receipt));
        if (
          !Number.isSafeInteger(length) ||
          length < 0 ||
          (cursorLength !== 0 && cursorLength !== schema.cursorBytes)
        )
          throw new Error("native result cannot fit a host byte view");
        const bytes = Buffer.allocUnsafe(length);
        const cursor = Buffer.allocUnsafe(cursorLength);
        if (copy(receipt, bytes, bytes, cursor, cursor) !== 1)
          throw new Error("native result copy failed");
        return { status, bytes, cursor };
      }

      // Pin the callback and library for the host lifetime: a delivered wake can precede
      // the foreign caller's return through its trampoline. Closing at wake is unsafe.
      return {
        schema: actual,
        library,
        callback,
        submit(
          reference: bigint,
          operation: number,
          arg0: bigint,
          arg1: bigint,
          first: Buffer,
          second: Buffer,
        ) {
          return invoke(
            reference,
            operation,
            arg0,
            arg1,
            first,
            first,
            second,
            second,
            pointer,
            host,
          );
        },
        result,
        release: resolve(schema.symbols.resultRelease),
        cancel: resolve(schema.symbols.cancelCall),
        cancelTurn(reference: bigint) {
          if (cancelTurn(reference) !== 1) throw new Error("native turn cancellation was refused");
        },
        releaseReference,
      };
    } catch (error) {
      return rollbackBinding(
        error,
        () => callback?.close(),
        () => {
          if (callback?.kind === "event-loop")
            library.symbols[schema.symbols.releaseReference.name]?.(callback.reference);
        },
        library.close,
      );
    }
  }
  return { readFfiSchema, loadFfi };
}
