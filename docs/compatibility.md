# Binding compatibility

Full replacement means installed clients can do the same work without depending on the old generator, even indirectly. See [available exports](../README.md) for current support. The design below proposes how to meet the [product goals](../HLD.md).

## One owner per fact

| What the caller needs | Authoritative input | Derived output |
|---|---|---|
| Rust values in TypeScript | The compiled Rust type, its codec in each direction and explicit overrides | Input and output types, imports and any requested runtime values |
| A native call | The exported signature or a foreign declaration, target ABI and ownership contract | Typed arguments and result, host descriptors, layout checks and any required shim |
| A usable binding | The operation's effects and permissions plus the actual loaded artifact | A [permitted path](boundary.md#how-a-call-chooses-its-path) pinned to its owner through release |

Link the wire type and native signature at the operation. One Rust string can become a JSON field, a byte span or a terminated pointer. A TS spelling cannot supply a length, allocator or lifetime. A foreign library may have no Rust source at all. For Rust producers derive ABI versions, offsets, widths, alignment, symbols and statuses from the target build and its declarations.

Generate standalone declarations for type-only clients. For a closed vocabulary used at runtime, emit the values once and derive the union from them. Keep loading, recovery and disposal in importable TS modules. Bundle them only where all users of the same native state still share its owner. Keep generation and host dependencies out of the [allocation-free core](boundary.md#what-callers-see).

## Rust to TypeScript

Use the published [trait and configuration](https://docs.rs/ts-rs/12.0.1/ts_rs/), [derive parser](https://github.com/Aleph-Alpha/ts-rs/tree/7182ad8/macros/src/attr), [feature mappings](https://github.com/Aleph-Alpha/ts-rs/blob/7182ad8/ts-rs/Cargo.toml) and [integration clients](https://github.com/Aleph-Alpha/ts-rs/tree/7182ad8/ts-rs/tests/integration) as the compatibility baseline. Include [source changes through f4b8636](https://github.com/Aleph-Alpha/ts-rs/compare/7182ad8...f4b8636) separately. The same manifest version hides additions including Astrolabe, Either, NonEmpty and heapless strings (read 2026-12-19).

| Client | Required behavior |
|---|---|
| Derive or implement `TS` | Preserve manual implementations, associated types, visitors, generic and concrete declarations, inline and flattened forms, names, docs, dependencies and output paths. Support renamed crates, bounds, lifetimes, recursive and unsized types. |
| Describe the wire | Cover all container, variant and field attributes, Serde compatibility and explicit overrides. Preserve tuple positions, tag modes, discriminants, enum values, casing, skips, flattening, optionality, nullability and custom types. Include standard types and every optional integration. |
| Export | Preserve in-memory, manual and test-driven export, single and recursive roots, shared files, formatting, errors, environment and programmatic settings including import extensions, integer mapping, tuple limits and legacy map behavior. |

Expose the trait and derive through one Rust dependency. Keep the procedural macro behind that public crate. Derives and manual implementations supply one graph per export. Key declarations by defining type, specialization and wire direction. Share identical projections. Resolve cycles, names and package imports before rendering each file once. Resolve paths from their declared base. Reject conflicting definitions at one destination. Give each output tree one writer and compare a clean generation with the entire tree. A [process-local list of written names](https://github.com/Aleph-Alpha/ts-rs/blob/7182ad8/ts-rs/src/export.rs) can miss conflicts and stale files.

Make wire policy explicit per declaration or export. [Cargo can combine features](https://doc.rust-lang.org/cargo/reference/features.html#feature-unification) (read 2026-12-19). An unrelated crate enabling Serde support must never change a sibling's contract. Keep compatibility settings available without silently inferring custom codecs. Require a mapping where inference cannot establish the shape.

Check actual serialization and deserialization independently. A [skipped field](https://github.com/Aleph-Alpha/ts-rs/blob/f4b8636/ts-rs/tests/integration/serde_skip_serializing.rs) can be absent while the declaration requires a nullable value. Test missing, null, present and invalid values, unknown keys and integers beyond exact JS precision. A type override cannot restore bits lost when parsing a number. Preserve wire bytes and supply [automated migration](boundary.md#package-adoption) for changed client syntax.

## Foreign calls

Cover the operations in [ffi-rs 1.3.7](https://registry.npmjs.org/ffi-rs/1.3.7), including its [public signatures](https://github.com/zhangyuang/node-ffi-rs/blob/d93e174/scripts/types.d.ts) and [native examples](https://github.com/zhangyuang/node-ffi-rs/tree/d93e174/tests) (read 2026-12-19). This is a minimum. Include each supported host's additional capabilities.

| Caller | Required behavior |
|---|---|
| Bind a library or the current process | Accept generated, header-derived and runtime signatures. Support one-shot calls and reusable symbol groups. Resolve platform binaries by target and ABI. Keep the library alive across workers, pending calls, callbacks and borrowed storage. |
| Pass and return values | Check scalar widths, signedness, floats, booleans, void, exact large integers, narrow and wide text, buffers and slices. Cover fixed and dynamic arrays, nested structs, arrays of structs, inline storage, by-value and indirect layouts. Check offsets, padding and alignment against the target. |
| Manage memory | Support opaque objects through C entry points, null, allocation, address and dereference, out parameters, readback, copies, shared views and release. Bind bounds, mutability, allocator and destructor to the owner. Never silently copy a promised live view. |
| Execute and call back | Support synchronous and off-thread calls, notification and returning callbacks, reentry, error capture and cleanup. Capture native error state on the calling thread before conversion or release. A callback needing an answer requires a live return path without blocking its own event loop. Drain before unload. |

Derive the TS argument tuple, result and host tables from one ordered signature with a calling convention, target layout and per-pointer bounds and ownership. Only the binding owner can publish a prepared call. A symbol lookup cannot validate a foreign declaration. Require trusted ABI evidence or explicit unsafe caller responsibility for facts the binary cannot attest.

Prepare invariant signatures once per compatible binding. [`define`](https://github.com/zhangyuang/node-ffi-rs/blob/d93e174/scripts/type.js) forwards to [`load`](https://github.com/zhangyuang/node-ffi-rs/blob/d93e174/src/lib.rs) which caches symbols but prepares the call again. Key prepared calls by binding generation, symbol and full signature. Keep argument storage per invocation. Check preparation status and [size and align result storage](https://www.chiark.greenend.org.uk/doc/libffi-dev/html/The-Basics.html) for the actual ABI, including widened narrow returns (read 2026-12-19).

Use a direct host binding where it satisfies the contract. A generated C shim can lower a known signature. A permitted dynamic engine can serve signatures first known at runtime. A compatible addon can supply host values or callbacks. An isolated process can contain a native fault but cannot transparently carry a process-local address. Apply [recovery rules](boundary.md#when-another-attempt-is-safe) across combinations. Reject an unsupported promise before dispatch.

## Proof of coverage

Cross the foreign calls above with the host's public interfaces. Include [Bun](https://bun.com/docs/runtime/ffi) function pointers, linked symbols, view lengths and runtime C compilation, [Node](https://nodejs.org/api/ffi.html) callback liveness, memory access and executable-memory restrictions, and [Deno](https://docs.deno.com/runtime/fundamentals/ffi/) structs, callbacks and permissions (read 2026-12-19). Track runtime, OS, architecture, ABI and permitted dependencies separately. Wasm needs an explicit import or export for the operation.

Derive cases from the pinned public surfaces, upstream clients and host APIs independently of the implementation. For each feature identify a consuming call, target, prerequisites and expected result. Fail coverage on an omitted case. Record direct success, equivalent fallback, refusal and untested combinations separately. Only the first two deliver the capability.

Compile positive and negative clients from the installed artifacts. Reject wrong arity, argument types and [unusable inferred results](measurements.md#foreign-declaration-checks) such as accidental `never`. Repeat invalid calls from JavaScript and require zero native entries. Check valid arguments, returned bytes, mutations, effects and releases at an independent callee. Verify [selection and cost](boundary.md#verification) on each claimed host and target, including denied routes. Measure generation, clean and incremental build cost separately from startup and repeated calls.
