import { expect, test } from "bun:test";
import { serverImport } from "./check-serverless";

test("the browser must resolve every static import, including side effects and re-exports", () => {
  expect(serverImport('import "node:fs"')).toBe("node:fs");
  expect(serverImport("export * from /* host */ 'bun:ffi'")).toBe("bun:ffi");
  expect(serverImport('import { join } from "node:path"')).toBe("node:path");
  expect(serverImport("export const example = 'from \"node:fs\"'")).toBeUndefined();
  expect(serverImport('export const load = () => import("bun:ffi")')).toBeUndefined();
});
