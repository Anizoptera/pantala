import { Buffer } from "node:buffer";
import { isPromise, pendingWork, synchronous } from "./release";
import { openBinding, blocksBindingFallback, pinService, rollbackBinding } from "./open";
import { commandFfi, checkedSchema, checkedReceipt, completedStatus } from "./command-ffi";
import { acceptedFailure, attempt, canRelease, checkOwner } from "./command-attempt";
import { stopRetry } from "./retry";

type NativeFfiArgument = number | bigint | Uint8Array | null;
export type NativeFfiFunction = (...args: NativeFfiArgument[]) => unknown;
interface NativeFfiSignature {
  readonly args: readonly string[];
  readonly returns: string;
}
export type NativeFfiDefinitions = Readonly<Record<string, NativeFfiSignature>>;
export type NativeFfiWakeup = {
  readonly close: () => void;
} & (
  | {
      readonly kind: "threadsafe";
      readonly pointer: number;
      readonly loop: { ref(): void; unref(): void };
    }
  | { readonly kind: "event-loop"; readonly reference: bigint }
);
interface NativeFfiWakeupInput {
  readonly receive: (receipt: bigint) => void;
  readonly openNodeLoop: NativeFfiFunction;
}
export interface NativeFfiLibrary {
  readonly symbols: Readonly<Record<string, NativeFfiFunction>>;
  readonly createWakeup: (input: NativeFfiWakeupInput) => NativeFfiWakeup;
  // Stop native callers before releasing their code or callback pointers.
  readonly close: () => void;
}

export interface CommandHost {
  readonly schemaSymbol: string;
  readonly wakeup: "threadsafe" | "event-loop";
  open(definitions: NativeFfiDefinitions): NativeFfiLibrary;
  readonly failure?: Error | undefined;
  reportRecovery?(error: Error): void;
}

const directSymbols = [
  "invoke",
  "cancelCall",
  "cancelTurn",
  "releaseReference",
  "resultLength",
  "resultStatus",
  "resultCursorLength",
  "resultCopy",
  "resultRelease",
] as const;
interface CommandSymbol {
  name: string;
  arguments: readonly string[];
  result: string;
}
export interface CommandSchema<K extends string = never> {
  readonly tableId: string;
  readonly cursorBytes: number;
  readonly operations: Readonly<Record<K, number>>;
  readonly statuses: Readonly<
    Record<"value" | "absent" | "failed" | "pending" | "released", number>
  >;
  readonly symbols: Readonly<
    Record<(typeof directSymbols)[number] | "nodeLoopOpen", CommandSymbol>
  >;
}
interface Reply {
  status: number;
  bytes: Buffer;
  cursor: Buffer;
}
interface Carrier<K extends string, Word, Submission> {
  readonly schema: CommandSchema<K>;
  submit(
    reference: Word,
    operation: number,
    arg0: Word,
    arg1: Word,
    first: Buffer,
    second: Buffer,
  ): Submission;
  result(receipt: Word): Promise<Reply>;
  cancel(receipt: Word): void;
  release(receipt: Word): void;
  cancelTurn(reference: Word): void;
  releaseReference(reference: Word): void;
}
export type CommandCarrier<
  K extends string = never,
  Word extends bigint | string = bigint,
> = Carrier<K, Word, Word>;
type Dispatch<K extends string = never> = Carrier<K, bigint, unknown>;

function decimalReceipt(value: string) {
  // Rust emits a decimal u64. BigInt alone turns empty text into a refusal,
  // which would authorize replay without evidence that nothing ran.
  if (value === "0") return 0n;
  if (typeof value !== "string") synchronous(value);
  return checkedReceipt(
    typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value) ? BigInt(value) : undefined,
  );
}

// Keep the decimal ABI together so direct-only builds can drop it in full.
export function decimalCommands<K extends string>(
  values: CommandCarrier<K, string>,
): CommandCarrier<K> {
  return {
    schema: values.schema,
    submit(reference, operation, arg0, arg1, first, second) {
      return decimalReceipt(
        values.submit(
          reference.toString(),
          operation,
          arg0.toString(),
          arg1.toString(),
          first,
          second,
        ),
      );
    },
    result: (receipt) => values.result(receipt.toString()),
    cancel: (receipt) => values.cancel(receipt.toString()),
    release: (receipt) => values.release(receipt.toString()),
    cancelTurn: (reference) => values.cancelTurn(reference.toString()),
    releaseReference: (reference) => values.releaseReference(reference.toString()),
  };
}

const empty = Buffer.alloc(0);
const cancellations = new WeakMap<{ cancel(): void }, CommandCancellation>();

export class CommandCancellation {
  readonly #listeners = new Set<() => void>();
  #cancelled = false;
  constructor() {
    cancellations.set(this, this);
  }
  cancel(): void {
    if (this.#cancelled) return;
    this.#cancelled = true;
    // A failed native stop must not prevent delivery to independent waits.
    const failures: unknown[] = [];
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch (error) {
        failures.push(error);
      }
    }
    this.#listeners.clear();
    if (failures.length === 1) throw failures[0];
    if (failures.length) throw new AggregateError(failures, "Native cancellation failed");
  }
  check(): void {
    // Preparation and carrier setup can run JS before a receipt exists to cancel.
    if (this.#cancelled)
      throw stopRetry(new DOMException("Command operation cancelled", "AbortError"));
  }
  listen(listener: () => void): () => void {
    if (this.#cancelled) listener();
    else this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

// The value loader may itself use FFI or Node-API. A single path is exclusive.
// Only an explicit second path permits recovery, at most once.
type LoadValues<K extends string> = () => CommandCarrier<K>;
type Routes<K extends string> =
  | ["ffi" | LoadValues<K>]
  | ["ffi", LoadValues<K>]
  | [LoadValues<K>, "ffi"];
const accepting = Symbol("accepting binding");
// Keep only the owner and key with a live handle. Holding the whole result
// in the finalizer would pin the reply buffers until the next collection.
interface CommandKey {
  readonly receipt: bigint;
  readonly tableId: string;
}
export interface CommandReference extends CommandKey {
  readonly [accepting]: Dispatch;
}

// Only the command that reserved a lease can discharge it.
const reserve = Symbol("reserve");
const discharge = Symbol("discharge");
// Rust resolves keys on the worker, after submission. Keep this finalizer target
// reachable through settlement, even for detached methods and cursor arguments.
export class CommandLease {
  #active = 0;
  #drain?: ReturnType<typeof Promise.withResolvers<void>>;
  #closing?: Promise<void>;

  readonly owner: CommandReference;
  constructor(owner: CommandReference) {
    this.owner = owner;
  }

  check(): void {
    if (this.#closing) throw new Error("Command is closing or closed");
    checkOwner(this.owner);
  }

  [reserve](): this {
    this.check();
    this.#active++;
    return this;
  }

  [discharge](): void {
    if (--this.#active === 0) this.#drain?.resolve();
  }

  close(shutdown: () => Promise<Reply>, releaseOwner: () => void): Promise<void> {
    if (this.#closing) return this.#closing;
    // Publish before entering native code, which can reenter close. Start
    // shutdown immediately so a read waiting on shutdown can finish.
    const closed = Promise.withResolvers<void>();
    this.#closing = closed.promise;
    if (this.#active) this.#drain = Promise.withResolvers<void>();
    const drain = this.#drain?.promise;
    const { owner } = this;
    closed.resolve(finish());
    return closed.promise;

    async function finish() {
      try {
        await shutdown();
      } catch (error) {
        if (drain) await drain;
        return rollbackBinding(error, () => {
          checkOwner(owner);
          return releaseOwner();
        });
      }
      if (drain) await drain;
      checkOwner(owner);
      return releaseOwner();
    }
  }
}

function release(owner: CommandReference) {
  // Also runs from a finalizer, where throwing cannot notify the caller.
  if (canRelease(owner)) synchronous(owner[accepting].releaseReference(owner.receipt));
}

// Wrappers emitting declarations need a public name without exposing the
// private keys that keep release and dispatch on the accepting instance.
type CommandArguments<K extends string> = [
  reference: 0n | CommandLease | CommandKey,
  operation: K,
  first?: Buffer,
  second?: Buffer,
  arg0?: bigint | CommandLease,
  arg1?: bigint,
  cancellation?: { cancel(): void },
];
export interface CommandBinding<K extends string> {
  readonly schema: CommandSchema<K>;
  call(...args: CommandArguments<K>): Promise<Reply>;
  receive<T>(
    deliver: (owner: CommandReference, result: Reply) => T,
    ...args: CommandArguments<K>
  ): Promise<T>;
  release(owner: CommandReference): void;
  cancelTurn(owner: CommandReference): void;
}

export function bindCommands<Operation extends string>(
  host: CommandHost,
  ...routes: Routes<Operation>
): CommandBinding<Operation> {
  type Binding = Dispatch<Operation>;
  type Route = Routes<Operation>[number];
  const { readFfiSchema, loadFfi } = commandFfi<Operation>(host, directSymbols);
  // Keep the codes with the instance that accepts and settles a receipt.
  const selection: Selection<Operation> = {
    alternate() {
      const second = routes.length === 2 ? routes[1] : undefined;
      return !selection.refusal && second !== undefined ? carrierFor(second) : undefined;
    },
  };
  let values: (() => Binding) | undefined;
  let opening = false;

  // Both paths publish once. Keep the packed loader's rollback verdict even
  // if the first use happens much later than schema discovery.
  function valueBinding(
    load: LoadValues<Operation>,
    discovery?: CommandSchema<Operation>,
  ): Binding {
    values ??= pinService(() => {
      const value = load();
      if (isPromise(value)) pendingWork(value);
      checkedSchema(value.schema, discovery);
      return (selection.values = value);
    });
    return values();
  }
  // Value discovery already opens dispatch. FFI only supplies the signatures
  // needed to open it, so a successful schema read cannot retire a prior refusal.
  let preferred: Binding | undefined;
  function readSchema(route: Route): CommandSchema<Operation> {
    if (route === "ffi") return readFfiSchema();
    preferred = valueBinding(route);
    return preferred.schema;
  }
  const schema = prepare(readSchema);
  const ffi = pinService(() => loadFfi(schema));

  function prepare<T>(
    open: Parameters<typeof openBinding<Route, T>>[1],
    token?: CommandCancellation,
  ): T {
    // The value cache rethrows its original error without reopening. The
    // installed loader can then preserve both failures and their retry veto.
    const ready = openBinding<Route, T>(routes, open, (route) => {
      token?.check();
      return route === "ffi" ? host.failure : undefined;
    });
    if (!ready.ok) {
      if (!blocksBindingFallback(ready.error)) token?.check();
      throw ready.error;
    }
    if (!selection.refusal && ready.recoveredFrom) {
      selection.refusal = ready.recoveredFrom;
      // A reporter can call back before the recovered carrier is published.
      opening = true;
      try {
        synchronous(host.reportRecovery?.(selection.refusal));
      } catch {
        /* Reporting cannot undo recovery. */
      } finally {
        opening = false;
      }
    }
    return ready.value;
  }

  function carrierFor(route: Route) {
    opening = true;
    try {
      return route === "ffi" ? ffi() : valueBinding(route, schema);
    } finally {
      opening = false;
    }
  }

  return commandCalls<Operation>(
    schema,
    (token) => {
      if (opening) throw new Error("Command initialization is already in progress");
      return (preferred ??= prepare(carrierFor, token));
    },
    selection,
  );
}

// Keep runtime selection unreachable from a fixed import. A literal route
// alone prevents retries but still bundles every development adapter.
export function bindDirectCommands<K extends string>(
  host: Pick<CommandHost, "schemaSymbol" | "open" | "wakeup">,
): CommandBinding<K> {
  const { readFfiSchema, loadFfi } = commandFfi<K>(host, directSymbols);
  const schema = readFfiSchema();
  return commandCalls<K>(
    schema,
    pinService(() => loadFfi(schema)),
  );
}

interface Selection<K extends string> {
  alternate(): Dispatch<K> | undefined;
  refusal?: Error;
  values?: Dispatch<K>;
}

function commandCalls<Operation extends string>(
  schema: CommandSchema<Operation>,
  primary: (token?: CommandCancellation) => Dispatch<Operation>,
  selection?: Selection<Operation>,
): CommandBinding<Operation> {
  const attempts = selection ? [primary, selection.alternate] : [primary];
  function submit(
    token: CommandCancellation | undefined,
    key: CommandKey | undefined,
    resource: CommandLease | undefined,
    operation: Operation,
    first: Buffer,
    second: Buffer,
    arg0: bigint | CommandLease,
    arg1: bigint,
  ): CommandReference {
    // Retry only after clean setup refusal or an explicit zero. A setup error alone
    // cannot prove cleanup. A thrown invocation may already have transferred ownership.
    // Shutdown keeps the key and table without acquiring a closing lease.
    if (key && !key.tableId) throw new Error("Pass the native reference with its owning table");
    for (const open of attempts) {
      token?.check();
      const carrier = open(token);
      if (!carrier) break;
      token?.check();
      const { tableId, operations } = carrier.schema;
      if (key && key.tableId !== tableId) continue;
      const code = operations[operation];
      if (typeof code !== "number") continue;
      const receipt = attempt(carrier, token, key, resource, code, arg0, arg1, first, second);
      if (receipt !== 0n) return { receipt, tableId, [accepting]: carrier };
    }

    throw new Error("no native carrier accepted the command operation", {
      cause: selection?.refusal,
    });
  }

  async function receive<T>(
    deliver: (owner: CommandReference, result: Reply) => T,
    reference: 0n | CommandLease | CommandKey,
    operation: Operation,
    first: Buffer = empty,
    second: Buffer = empty,
    arg0: bigint | CommandLease = 0n,
    arg1 = 0n,
    cancellation?: { cancel(): void },
  ) {
    // Validate before dispatch. Once accepted only this binding can settle the call.
    const token = cancellation === undefined ? undefined : cancellations.get(cancellation);
    if (cancellation !== undefined && token === undefined)
      throw new Error("use the command binding cancellation handle");
    let resource: CommandLease | undefined;
    let previous: CommandLease | undefined;
    try {
      let key: CommandKey | undefined;
      if (reference !== 0n && "owner" in reference) {
        resource = reference[reserve]();
        key = resource.owner;
      } else if (reference !== 0n) key = reference;
      if (typeof arg0 !== "bigint") previous = arg0[reserve]();
      if (previous && previous.owner.tableId !== resource?.owner.tableId)
        throw new Error("Use a reference from the same native table");
      const owner = submit(token, key, resource, operation, first, second, arg0, arg1);
      const { receipt, [accepting]: carrier } = owner;
      let dispose: (() => void) | undefined;
      let result: Reply;
      try {
        dispose = token?.listen(() => carrier.cancel(receipt));
        result = await carrier.result(receipt);
        // FFI validates status before allocating. Values arrive as a complete reply.
        if (carrier === selection?.values) {
          const status = completedStatus(result.status, carrier.schema, schema);
          if (status !== result.status) result = { ...result, status };
        }
        if (result.status === schema.statuses.failed) {
          throw new Error(result.bytes.toString("utf8"));
        }
      } catch (error) {
        return rollbackBinding(acceptedFailure(error), releaseReply, () => release(owner));
      }
      // Drop temporary bytes before publishing a handle. If that fails there
      // must still be exactly one owner able to abandon the native resource.
      try {
        releaseReply();
        token?.check();
        // A rejected promise must still reach rollback before the leases drain.
        const delivered = deliver(owner, result);
        return isPromise(delivered) ? await delivered : delivered;
      } catch (error) {
        return rollbackBinding(acceptedFailure(error), () => release(owner));
      }

      function releaseReply() {
        dispose?.();
        synchronous(carrier.release(receipt));
      }
    } finally {
      previous?.[discharge]();
      resource?.[discharge]();
    }
  }
  return {
    schema,
    call: (receive<Reply>).bind(undefined, (_, result) => result),
    receive,
    release,
    cancelTurn({ receipt, [accepting]: carrier }: CommandReference) {
      carrier.cancelTurn(receipt);
    },
  };
}
