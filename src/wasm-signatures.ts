// The engine already validated these exact bytes. Its JS reflection omits
// function signatures. Read only the four index sections needed to compare
// the declared ABI before any data segment, start function or callback runs.
import type { WasmSignature } from "./binding";

// In binary tag order starting at 0x7c.
export const scalarTypes = ["f64", "f32", "i64", "i32"] as const;

// Both reflection and the byte reader can reject a wrong kind before
// instantiation, while another build can still answer.
export function isFunctionImport(
  field: WasmSignature | WebAssembly.Memory,
): field is WasmSignature {
  return "parameters" in field;
}

// JS reflection hides a memory's maximum. Link just its validated type
// against the caller's memory. This module has no code or data segments,
// so even a successful link cannot run startup or change caller bytes.
function acceptsMemory(type: Uint8Array, memory: WebAssembly.Memory) {
  // One import with two empty names and kind 2. A memory32 descriptor
  // fits in three u32 encodings, so the section length takes one byte.
  const contract = new WebAssembly.Module(
    new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 2, 4 + type.length, 1, 0, 0, 2, ...type]),
  );
  return () => {
    try {
      void new WebAssembly.Instance(contract, { "": { "": memory } });
      return true;
    } catch (error) {
      if (error instanceof WebAssembly.LinkError) return false;
      throw error;
    }
  };
}

export function verifySignatures(
  bytes: Uint8Array,
  exports: ReadonlyMap<string, WasmSignature>,
  imports: Record<string, Record<string, WasmSignature | WebAssembly.Memory>>,
  needsMemory: boolean,
  memoryChecks: (() => boolean)[],
): string | undefined {
  let offset = 8;
  function byte() {
    const value = bytes[offset++];
    if (value === undefined) throw new RangeError("Incomplete Wasm declaration.");
    return value;
  }
  function index() {
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      const part = byte();
      value |= (part & 127) << shift;
      if (part < 128) return value >>> 0;
    }
    throw new RangeError("Invalid Wasm index.");
  }
  // The byte-order mark is legal in an export name.
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  function name() {
    const size = index();
    const start = offset;
    offset += size;
    return decoder.decode(bytes.subarray(start, offset));
  }
  const signatures: number[] = [];
  const functions: number[] = [];
  function matches(type: number | undefined, expected: WasmSignature) {
    const start = type === undefined ? undefined : signatures[type];
    if (start === undefined) return false;
    const saved = offset;
    offset = start;
    try {
      if (index() !== expected.parameters.length) return false;
      for (const param of expected.parameters)
        if (scalarTypes[byte() - 0x7c] !== param) return false;
      if (expected.result === "void") return index() === 0;
      return index() === 1 && scalarTypes[byte() - 0x7c] === expected.result;
    } finally {
      offset = saved;
    }
  }
  while (offset < bytes.length) {
    const id = byte();
    const size = index();
    const end = offset + size;
    if (id === 1) {
      for (let n = index(); n > 0; n--) {
        if (byte() !== 0x60) return "unsupported Wasm type group";
        signatures.push(offset);
        // Numeric, vector and shorthand reference types occupy one byte.
        for (let list = 0; list < 2; list++)
          for (let count = index(); count > 0; count--) {
            const value = byte();
            if (value === 0x63 || value === 0x64) return "unsupported typed Wasm reference";
          }
      }
    } else if (id === 2) {
      for (let n = index(); n > 0; n--) {
        const mod = name(),
          field = name();
        const expected = imports[mod]?.[field];
        if (!expected) return "missing Wasm import";
        switch (byte()) {
          case 0: {
            const type = index();
            if (!isFunctionImport(expected) || !matches(type, expected))
              return "incompatible Wasm import";
            functions.push(type);
            break;
          }
          case 2: {
            if (isFunctionImport(expected)) return "expected imported memory";
            const start = offset;
            const flags = index();
            if (flags > 3) return "unsupported memory layout";
            index();
            if (flags & 1) index();
            memoryChecks.push(acceptsMemory(bytes.subarray(start, offset), expected));
            break;
          }
          default:
            return "unsupported Wasm import kind";
        }
      }
    } else if (id === 3) {
      for (let n = index(); n > 0; n--) functions.push(index());
    } else if (id === 7) {
      // Validation guarantees unique export names. Count matches without
      // copying or consuming the signatures needed for every instance.
      let missing = exports.size + Number(needsMemory);
      for (let n = index(); n > 0; n--) {
        const key = name(),
          kind = byte(),
          ref = index();
        const expected = exports.get(key);
        if (expected) {
          if (kind !== 0 || !matches(functions[ref], expected)) return "incompatible Wasm export";
        } else if (!needsMemory || key !== "memory" || kind !== 2) continue;
        if (!--missing) return;
      }
      break;
    }
    offset = end;
  }
  return "missing Wasm export";
}
