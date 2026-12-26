import { expect, test } from "bun:test";
import { requireMatchingReads } from "./consumer-reads";

// A caller can lose the same operation on both installs. Equality alone
// would then certify a broken upgrade, even with no private checkout in CI.
test("runtime substitution requires the same binary and all four answers", () => {
  const reads = {
    binary: "service",
    observed: ["metadata", "matrix", "metadata", "catalog"],
    legacy: false,
    known: {},
    matrix: {},
    unknown: {},
    routes: [],
  };
  requireMatchingReads(reads, structuredClone(reads));
  expect(() => requireMatchingReads(reads, { ...reads, binary: "other" })).toThrow(/library/);
  const incomplete = { ...reads, observed: reads.observed.slice(0, -1) };
  expect(() => requireMatchingReads(incomplete, incomplete)).toThrow();
  const { routes, ...missing } = reads;
  expect(() => requireMatchingReads(missing, missing)).toThrow(/routes/);
  expect(() => requireMatchingReads(reads, missing)).toThrow(/differ/);
  expect(() =>
    requireMatchingReads(
      { ...reads, legacy: true },
      { binary: reads.binary, observed: [], refusedLegacy: true },
    ),
  ).toThrow(/refused legacy tables/);
});
