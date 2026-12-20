// Proposed private adapter for an already loaded, trusted addon with stable exports.
// Only method preparation happens here. A throw during invocation goes to the call
// owner because it cannot establish that the producer did nothing.
type ConversionExports = { plain?: (id: string) => string };
type BatchExports = ConversionExports & {
  BATCH_ABI?: number;
  evaluate?: (batch: string) => string;
};

function borrowAddon() {
  // All methods on this service share one lifetime. The host outlives it.
  let closed = false;
  return {
    checkOpen() {
      if (closed) throw new Error("Bridge closed");
    },
    close() {
      closed = true;
    },
  };
}

export function bindConversion(host: ConversionExports) {
  // This service needs no batch exports or protocol, even on a shared host.
  return prepareConversion(host, borrowAddon());
}

function prepareConversion(host: ConversionExports, access: ReturnType<typeof borrowAddon>) {
  const plain = host.plain;
  if (typeof plain !== "function") return { ok: false, error: "Missing plain" } as const;
  return {
    ok: true,
    value: {
      plain(id: string) {
        access.checkOpen();
        if (typeof id !== "string") throw new TypeError("Pass a string identifier");
        return plain.call(host, id);
      },
      close: access.close,
    },
  } as const;
}

export function bindBridge(host: BatchExports, requiredAbi: number) {
  // Export names alone cannot tell whether the batch producer respects held replies.
  if (host.BATCH_ABI !== requiredAbi)
    return { ok: false, error: "Incompatible batch ABI" } as const;
  const evaluate = host.evaluate;
  if (typeof evaluate !== "function") return { ok: false, error: "Missing evaluate" } as const;
  const access = borrowAddon();
  const conversion = prepareConversion(host, access);
  if (!conversion.ok) return conversion;
  return {
    ok: true,
    value: {
      ...conversion.value,
      evaluate(batch: string) {
        access.checkOpen();
        if (typeof batch !== "string") throw new TypeError("Pass a string batch");
        return evaluate.call(host, batch);
      },
    },
  } as const;
}
