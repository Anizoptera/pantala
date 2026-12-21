import { isNativeError } from "node:util/types";
import type {
  CommandCancellation,
  CommandCarrier,
  CommandLease,
  CommandReference,
} from "./commands";
import { checkedReceipt } from "./command-ffi";
import { retryStopped, stopRetry } from "./retry";

// A finalizer holds the owner, not the lease. Neither it nor explicit close
// can prove last access after the worker's receipt was lost. Keep the veto
// with that owner without retaining its buffers or unrelated calls.
type Key = Pick<CommandReference, "receipt" | "tableId">;
const uncertain = new WeakMap<Key, Error>();

export function canRelease(owner: CommandReference) {
  return !uncertain.has(owner);
}

export function checkOwner(owner: Key) {
  const failure = uncertain.get(owner);
  if (failure) throw failure;
}

export function acceptedFailure(cause: unknown) {
  if (retryStopped(cause)) return cause;
  return stopRetry(
    isNativeError(cause) ? cause : new Error("Command accepted. Do not retry.", { cause }),
  );
}

type Submit = (...args: Parameters<CommandCarrier["submit"]>) => unknown;

export function attempt(
  carrier: { submit: Submit },
  token: CommandCancellation | undefined,
  key: Key | undefined,
  resource: CommandLease | undefined,
  code: number,
  arg0: bigint | CommandLease,
  arg1: bigint,
  first: Buffer,
  second: Buffer,
) {
  // Getters can withdraw either input or cancel the whole call. Resolve
  // everything before the final checks, preserving the method receiver.
  const reference = key?.receipt ?? 0n;
  const argument = typeof arg0 === "bigint" ? arg0 : arg0.owner.receipt;
  const submit = carrier.submit;
  resource?.check();
  if (key && !resource) checkOwner(key);
  if (typeof arg0 !== "bigint") arg0.check();
  token?.check();
  try {
    return checkedReceipt(submit.call(carrier, reference, code, argument, arg1, first, second));
  } catch (cause) {
    const failure = stopRetry(
      new Error("Command submission outcome unknown. Do not retry.", { cause }),
    );
    if (key) uncertain.set(key, failure);
    if (typeof arg0 !== "bigint") uncertain.set(arg0.owner, failure);
    throw failure;
  }
}
