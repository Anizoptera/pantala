import { expect, test } from "bun:test";
import { requireMatchingReads } from "./consumer-reads";

// A caller can lose the same operation on both installs. Equality alone
// would then certify a broken upgrade, even with no private checkout in CI.
test("runtime substitution requires the same binary, answers and object release", () => {
  const reads = {
    binary: "service",
    observed: [
      "metadata",
      "matrix",
      "metadata",
      "catalog",
      "create",
      "update",
      "finish",
      "release",
    ],
    digest: "result",
    legacy: false,
    known: {},
    matrix: { first: { level: 1 }, second: { level: 2 } },
    details: { first: { level: 1 }, second: { level: 2 } },
    unknown: {},
    routes: [],
  };
  requireMatchingReads(reads, structuredClone(reads));
  // Both runtimes can share the same broken aggregate producer.
  for (const matrix of [
    { first: reads.matrix.first },
    { ...reads.matrix, second: reads.matrix.first },
  ]) {
    const shared = { ...reads, matrix };
    expect(() => requireMatchingReads(shared, shared)).toThrow(/detail/);
  }
  expect(() => requireMatchingReads(reads, { ...reads, binary: "other" })).toThrow(/library/);
  for (const missing of ["catalog", "release"]) {
    const incomplete = { ...reads, observed: reads.observed.filter((call) => call !== missing) };
    expect(() => requireMatchingReads(incomplete, incomplete)).toThrow();
  }
  for (const key of ["known", "matrix", "unknown", "routes", "details", "digest"] as const) {
    const missing = { ...reads };
    Reflect.deleteProperty(missing, key);
    expect(() => requireMatchingReads(missing, missing)).toThrow(
      "Missing installed answer for " + key,
    );
    expect(() => requireMatchingReads(reads, missing)).toThrow(/differ/);
  }
  expect(() =>
    requireMatchingReads(
      { ...reads, legacy: true },
      { binary: reads.binary, observed: [], refusedLegacy: true },
    ),
  ).toThrow(/refused legacy tables/);
});
