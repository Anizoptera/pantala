import assert from "node:assert/strict";

export type ConsumerReads = {
  binary: string;
  observed: string[];
  recovery?: [string, string][];
  legacy?: boolean;
  refusedLegacy?: true;
  known?: object;
  unknown?: object;
  routes?: readonly object[];
  digest?: string;
  matrix?: Record<string, object>;
  details?: Record<string, object>;
};

export function requireMatchingReads(current: ConsumerReads, candidate: ConsumerReads) {
  // Independent of the exercises in the client. Dropping a call and its
  // assertion together must still fail, even if both installations agree.
  assert.deepEqual(current.observed, [
    "metadata",
    "matrix",
    "metadata",
    "catalog",
    "create",
    "update",
    "finish",
    "release",
  ]);
  assert.equal(typeof current.legacy, "boolean", "Missing installed table version evidence");
  assert(
    current.binary && candidate.binary === current.binary,
    "Native library changed between runs",
  );
  // The legacy control in service-client checks safe refusal. Here even a
  // correct refusal leaves the consumer without the answers it depends on.
  if (current.legacy || candidate.refusedLegacy) {
    assert(current.legacy && candidate.refusedLegacy, "Unexpected table compatibility result");
    assert.deepEqual(candidate.observed, [], "Legacy tables reached a service method");
    throw new Error(
      "Bun FFI substitution failed. Installed reads passed, but the packed runtime refused legacy tables before any read. Upgrade Rust and JS together, rebuild the library and regenerate the tables with cargo test.",
    );
  }
  for (const key of ["known", "matrix", "unknown", "routes", "details", "digest"] as const)
    assert(
      Object.hasOwn(current, key) && current[key] != null,
      "Missing installed answer for " + key,
    );
  // The client enumerates detail reads from the caller's roster. Comparing
  // runtimes alone lets both drop the same row or swap two members.
  assert.deepEqual(current.matrix, current.details, "Matrix differs from required detail reads");
  assert.deepEqual(candidate, current, "Packed service reads differ from the installed consumer");
}
