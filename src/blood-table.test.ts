import { expect, test } from "bun:test";
import { bloodDeclarations } from "./blood-table";

// Written by `abi.c_header` of Blood 0.0.28.
const text = `#ifndef RICH
#define RICH
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct Inner {
    uint8_t id;
    int64_t wide;
} Inner;
_Static_assert(sizeof(Inner) == 16, "Inner: size");
_Static_assert(_Alignof(Inner) == 8, "Inner: align");
_Static_assert(offsetof(Inner, id) == 0, "Inner.id: offset");
_Static_assert(offsetof(Inner, wide) == 8, "Inner.wide: offset");

typedef struct Outer {
    float grid[2][4];
    Inner inner;
    bool on;
} Outer;
_Static_assert(sizeof(Outer) == 56, "Outer: size");
_Static_assert(_Alignof(Outer) == 8, "Outer: align");
_Static_assert(offsetof(Outer, grid) == 0, "Outer.grid: offset");
_Static_assert(offsetof(Outer, inner) == 32, "Outer.inner: offset");
_Static_assert(offsetof(Outer, on) == 48, "Outer.on: offset");

extern uint64_t rich_sum(const double *values_ptr, size_t values_len, uint8_t *out_ptr, size_t out_len);

extern Inner rich_outer(const struct Outer *given);

extern void rich_each(bool (*tell)(uint64_t a0, int32_t a1), void (*end)(float a0), const char *name);

#endif
`;

test("a Blood table keeps the places of every field and argument", () => {
  const written = bloodDeclarations(text, "rich_signatures");
  // Two rows of four floats, never four rows of two.
  expect(written).toContain(`grid: [["f32", 4], 2],\n  inner: Inner,\n  on: "bool",`);
  // A length counts elements. Only for bytes does it say how many bytes to lend.
  expect(written).toContain(
    `rich_sum: { args: ["bytes", "usize", "bytes+usize"], returns: "u64" }`,
  );
  expect(written).toContain(`rich_outer: { args: ["bytes"], returns: Inner }`);
  expect(written).toContain(
    `args: [{ callback: ["u64", "i32"], returns: "bool", failure: false }, { callback: ["f32"], returns: "void" }, "cstring"]`,
  );
  expect(written).toContain(`signatures: ${JSON.stringify(text)}`);
});

test("a Blood table refuses what it cannot place", () => {
  const unknown = text.replace("float a0", "blood_f16 a0");
  expect(() => bloodDeclarations(unknown, "s")).toThrow(/rich_each.*blood_f16/);
  const moved = text.replace("wide) == 8", "wide) == 16");
  expect(() => bloodDeclarations(moved, "s")).toThrow(/Inner has another layout/);
});
