# Binding compatibility

Judge [replacement](../HLD.md) at the installed client. See [available exports](../README.md) for current support. The design below is proposed.

- **Feature coverage** requires the same job to succeed with the packed replacement alone. A wrapper importing the old implementation fails this check.
- **Adoption** requires an ordinary caller to use that implementation and remove its copy. A migrated client can still have an unrelated dependency on the old crate.
- **Full removal** requires the consumer's resolved build and test graphs to contain neither `ts-rs` nor its macros. Report the package and feature selection. A manifest edit cannot prove removal.

## One owner per fact

| What the caller needs | Authoritative input | Derived output |
|---|---|---|
| Rust values in TypeScript | The compiled Rust type, its codec in each direction and explicit overrides | Input and output types, imports and any requested runtime values |
| A native call | The exported signature or a foreign declaration, target ABI and ownership contract | Typed arguments and result, host descriptors, layout checks and any required shim |
| A usable binding | The operation's effects and permissions plus the actual loaded artifact | A [permitted path](boundary.md#how-a-call-chooses-its-path) pinned to its owner through release |

Link the wire type and native signature at the operation. One Rust string can become a JSON field, a byte span or a terminated pointer. A TS spelling cannot supply a length, allocator or lifetime. A foreign library may have no Rust source at all. For Rust producers derive ABI versions, offsets, widths, alignment, symbols and statuses from the target build and its declarations.

Generate standalone declarations for type-only clients. For a public vocabulary needed at runtime, emit the values once and derive the union from them. Apply [release exposure](boundary.md#release-exposure) to generated files too. A native call need not export its internal schema to JS. Import shared host support only where needed. Bundle it only where users of the same native state still share its owner. Keep generation and host dependencies out of the [allocation-free core](boundary.md#what-callers-see).

## Rust to TypeScript

Use the published [trait and configuration](https://docs.rs/ts-rs/12.0.1/ts_rs/), [derive parser](https://github.com/Aleph-Alpha/ts-rs/tree/7182ad8/macros/src/attr), [feature mappings](https://github.com/Aleph-Alpha/ts-rs/blob/7182ad8/ts-rs/Cargo.toml) and [integration clients](https://github.com/Aleph-Alpha/ts-rs/tree/7182ad8/ts-rs/tests/integration) as the compatibility baseline. Include [source changes through f4b8636](https://github.com/Aleph-Alpha/ts-rs/compare/7182ad8...f4b8636) separately. The same manifest version hides additions including Astrolabe, Either, NonEmpty and heapless strings (read 2026-12-19).

| Client | Required behavior |
|---|---|
| Derive or implement `TS` | Preserve manual implementations, associated types, visitors, generic and concrete declarations, inline and flattened forms, names, docs, dependencies and output paths. Support renamed crates, bounds, lifetimes, recursive and unsized types. |
| Describe the wire | Cover all container, variant and field attributes, Serde compatibility and explicit overrides. Preserve tuple positions, tag modes, discriminants, enum values, casing, skips, flattening, optionality, nullability and custom types. Include standard types and every optional integration. |
| Export | Preserve in-memory, manual and test-driven export, single and recursive roots, shared files, formatting, errors, environment and programmatic settings including import extensions, integer mapping, tuple limits and legacy map behavior. |

Expose the trait and derive through one Rust dependency. Keep the macro implementation and export tools out of the default core. For one export configuration, start from required public roots. Give each declaration a local index keyed by defining type, specialization and wire direction. Reserve the index before visiting dependencies so recursion terminates. Reuse identical projections.

Derives supply structured declarations with references to those indices. Preserve explicit TypeScript fragments from manual implementations and overrides with their declared dependencies. Never reconstruct imports by parsing rendered text. Resolve names, package imports and destinations from their declared bases. Reject conflicting definitions before writing. A [process-local list of written names](https://github.com/Aleph-Alpha/ts-rs/blob/7182ad8/ts-rs/src/export.rs) cannot coordinate writers across processes.

Migrate one connected set of declarations at a time. Keep a single writer per output tree. If another generator still owns dependent types, import the migrated type at the package boundary. Never ask two different Rust traits to traverse each other's dependencies implicitly. Compare the clean tree with the shipped tree and compile independently required imports. Identical incomplete trees can both omit a public root.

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

Build one ordered signature from a compiled export, foreign declaration or validated runtime descriptor. Preserve calling convention, target layout, direction and pointer ownership. Keep the Rust identifier, exported symbol and JS property distinct. Check collisions after mapping, emit own data properties and reject unsupported names before writing. [Source spelling can break generated syntax](measurements.md#construction-and-generated-bindings).

Check required roles and protocol version before preparing calls. Read the schema from the bound instance or revalidate it against the instance actually used. Swapping the artifact at the same path between those steps must never dispatch with stale descriptors. A symbol lookup cannot attest a foreign ABI. Require trusted declarations or explicit unsafe caller responsibility for unverifiable facts.

Distinguish a scalar size from a count tied to a particular pointer. Record the argument it measures and the unit. Derive a byte count from the [actual view](measurements.md#construction-and-generated-bindings), including its offset and bounds. Check explicit prefix lengths separately. Never infer these relationships from `usize`, parameter order or a host's type names. Derive the TS tuple, result, host tables and signature checks from this same description.

Only the binding owner can publish a prepared call. [`define`](https://github.com/zhangyuang/node-ffi-rs/blob/d93e174/scripts/type.js) forwards to [`load`](https://github.com/zhangyuang/node-ffi-rs/blob/d93e174/src/lib.rs) which caches symbols but prepares the call again. Reuse preparation within a binding generation for the same symbol and signature. Keep argument storage per invocation. Check preparation status and [size and align result storage](https://www.chiark.greenend.org.uk/doc/libffi-dev/html/The-Basics.html) for the actual ABI, including widened narrow returns (read 2026-12-19).

Use direct host calls where sufficient. A generated C shim can adapt a fixed signature. A permitted dynamic engine can prepare runtime signatures. An addon can supply host values or callbacks. An isolated process can contain a fault but cannot transparently carry a process-local address. Apply [recovery rules](boundary.md#when-another-attempt-is-safe) across combinations. Reject an unsupported promise before dispatch.

For a foreign directory reader, the open result owns the directory, each read borrows an entry until the next read or close, and names needed later must survive that invalidation. End, error and cancellation all owe close. This exercises a caller with no Rust producer and a lifetime shorter than the binding.

## Proof of coverage

Cross the foreign calls above with the host's public interfaces. Include [Bun](https://bun.com/docs/runtime/ffi) function pointers, linked symbols, view lengths and runtime C compilation, [Node](https://nodejs.org/api/ffi.html) callback liveness, memory access and executable-memory restrictions, and [Deno](https://docs.deno.com/runtime/fundamentals/ffi/) structs, callbacks and permissions (read 2026-12-19). Track runtime, OS, architecture, ABI and permitted dependencies separately. Wasm needs an explicit import or export for the operation.

Take expected cases from the pinned interfaces, upstream clients and each supported host version. Include a consuming call, target, prerequisites and expected result. Derive the report from those cases. A missing result stays visible even when the implementation advertises nothing. Only direct success and equivalent fallback count. A refusal proves a limit, even when required for safety.

Compile positive and negative clients from the installed artifacts. Reject wrong arity, argument types and [unusable inferred results](measurements.md#foreign-declaration-checks) such as accidental `never`. Repeat invalid calls from JavaScript and require zero native entries. Check valid arguments, returned bytes, mutations, effects and releases at an independent callee. Verify [selection and cost](boundary.md#verification) on each claimed host and target, including denied routes. Measure generation, clean and incremental build cost separately from startup and repeated calls.
