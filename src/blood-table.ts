import { layout } from "./layout";
import type { Field, Scalar, Struct } from "./c";

// The names Blood's `abi` package writes. Anything else it can write is refused by name.
const scalars = new Map<string, Scalar>(
  Object.entries({
    bool: "bool",
    int8_t: "i8",
    uint8_t: "u8",
    int16_t: "i16",
    uint16_t: "u16",
    int32_t: "i32",
    uint32_t: "u32",
    int64_t: "i64",
    uint64_t: "u64",
    size_t: "usize",
    float: "f32",
    double: "f64",
  }),
);

/** What a C name stands for, and how the table spells it. */
type Named = { spelled: string; type: Scalar | Struct<object> };

const quoted = (type: string) => JSON.stringify(type);

/**
 * Write the TypeScript declarations for what `abi.c_header` says about a library. Every line it
 * writes is one declaration, one field or one check, so no C parser is needed.
 */
export function bloodDeclarations(text: string, symbol: string) {
  const types = new Map<string, Named>();
  for (const [name, type] of scalars) types.set(name, { spelled: quoted(type), type });
  const structs: string[] = [];
  const functions: string[] = [];

  function named(type: string, where: string) {
    const known = types.get(type.replace(/^struct /, ""));
    if (!known)
      throw new Error(`${where} uses the C type \`${type}\`, which has no declaration here.`);
    return known;
  }

  function addStruct(name: string, body: string, checks: string) {
    const fields: Record<string, Field> = {};
    const spelled: string[] = [];
    for (const line of body.trim().split("\n")) {
      const field = /^\s*(.*?)(\w+)((?:\[\d+\])*);$/.exec(line);
      const [, before = "", own = "", lengths = ""] = field ?? [];
      const where = `${name}.${own || line.trim()}`;
      const type = before.trimEnd();
      let value: Field;
      let written: string;
      if (type.endsWith("*")) {
        value = "pointer";
        written = quoted(value);
      } else ({ type: value, spelled: written } = named(type, where));
      // `float m[2][4]` holds two arrays of four.
      for (const [, length] of [...lengths.matchAll(/\[(\d+)\]/g)].toReversed()) {
        value = [value, Number(length)];
        written = `[${written}, ${length}]`;
      }
      fields[own] = value;
      spelled.push(`  ${own}: ${written},`);
    }
    const type = layout(fields);
    // Blood states the places it uses. A wider alignment of its own moves them.
    const places = new Map(
      [...checks.matchAll(/\((\w+)\(\w+(?:, (\w+))?\) == (\d+)/g)].map(
        ([, what, field, at]) => [field ?? what, Number(at)] as const,
      ),
    );
    if (
      places.get("sizeof") !== type.size ||
      Object.entries(type.offsets).some(([field, at]) => places.get(field) !== at)
    )
      throw new Error(`${name} has another layout in Blood than \`struct\` gives its fields.`);
    types.set(name, { spelled: name, type });
    structs.push(`export const ${name} = struct({\n${spelled.join("\n")}\n});\n`);
  }

  function argumentsOf(list: string, where: string) {
    const args: string[] = [];
    const given = list === "void" ? [] : split(list);
    for (let i = 0; i < given.length; i++) {
      const parameter = given[i]!;
      const callback = /^(.*?) ?\(\*\w+\)\((.*)\)$/.exec(parameter);
      if (callback) {
        args.push(callbackOf(callback[1]!, callback[2]!, where));
        continue;
      }
      const type = parameter.replace(/\w+$/, "").trimEnd();
      if (!type.endsWith("*")) args.push(named(type, where).spelled);
      else if (type === "const char *") args.push(quoted("cstring"));
      // A slice is an address and a number of elements. Only for bytes is that also its size.
      else if (type.endsWith("uint8_t *") && isLength(parameter, given[i + 1])) {
        args.push(quoted("bytes+usize"));
        i++;
      } else args.push(quoted("bytes"));
    }
    return args.join(", ");
  }

  function callbackOf(returns: string, list: string, where: string) {
    const takes = list === "void" ? [] : split(list);
    const args = takes.map((parameter) => {
      const type = parameter.replace(/\w+$/, "").trimEnd();
      if (type === "const char *") return quoted("cstring");
      return type.endsWith("*") ? quoted("pointer") : scalar(type, where);
    });
    const callback = `callback: [${args.join(", ")}]`;
    if (returns === "void") return `{ ${callback}, returns: "void" }`;
    const failure = returns === "bool" ? "false" : "0";
    return `{ ${callback}, returns: ${scalar(returns, where)}, failure: ${failure} }`;
  }

  /** A callback exchanges nothing else by value. */
  function scalar(type: string, where: string) {
    const known = named(type, where);
    if (typeof known.type !== "string")
      throw new Error(`${where} has a callback with the struct \`${type}\`. Pass its address.`);
    return known.spelled;
  }

  function addFunction(returns: string, name: string, list: string) {
    let answer: string;
    if (returns === "void") answer = quoted("void");
    else if (returns === "const char *") answer = quoted("cstring");
    else answer = returns.endsWith("*") ? quoted("pointer") : named(returns, name).spelled;
    functions.push(`  ${name}: { args: [${argumentsOf(list, name)}], returns: ${answer} },`);
  }

  // The types that start with `blood_` differ by target, so they stay unknown here.
  const declaration =
    /^typedef struct (\w+) \{\n((?: {4}.*\n)*)\} \1;\n((?:_Static_assert.*\n)*)|^typedef (\w+) (?!blood_)(\w+);$|^extern (.*?)(\w+)\((.*)\);$/gm;
  for (const found of text.matchAll(declaration)) {
    const [, struct, body = "", checks = "", target, alias, returns, name, list = ""] = found;
    if (struct) addStruct(struct, body, checks);
    else if (alias && target && types.has(target)) types.set(alias, types.get(target)!);
    else if (name) addFunction(returns!.trimEnd(), name, list);
  }
  if (!functions.length) throw new Error(`${symbol} names no function.`);
  return [
    `// bloodTable wrote this from ${symbol}. Generate it again when the library changes.`,
    ...(structs.length ? [`import { struct } from "@anizoptera/pantala/c";\n`, ...structs] : [""]),
    "export const declarations = {",
    ...functions,
    `  ${symbol}: {`,
    `    args: ["bytes+usize"],`,
    `    returns: "u64",`,
    `    signatures: ${JSON.stringify(text)},`,
    "  },",
    "} as const;",
    "",
  ].join("\n");
}

/** Blood names the two halves of a slice `x_ptr` and `x_len`, with a number where one is taken. */
function isLength(address: string, next = "") {
  const [, name] = /(\w+)_ptr(?:_\d+)?$/.exec(address) ?? [];
  return name !== undefined && next.replace(/_\d+$/, "") === `size_t ${name}_len`;
}

/** Split at the commas that are not inside a callback. */
function split(list: string) {
  const parts = [""];
  let depth = 0;
  for (const letter of list) {
    if (letter === "(") depth++;
    if (letter === ")") depth--;
    if (letter === "," && !depth) parts.push("");
    else parts[parts.length - 1] += letter;
  }
  return parts.map((part) => part.trim());
}
