# Binding compatibility

Test [replacement](../HLD.md) in a client using the installed package. The design below is proposed. See the [package guide](../README.md) for current support.

- **Feature coverage.** The replacement handles the job without calling the old library.
- **Adoption.** Follow the ordinary launcher to the resolved artifact and final reader. Withhold the specific library decision and observe the caller lose it. The local copy must be gone. A packed trial alone proves only availability. Other features may still use the old crate.
- **Full removal.** Report the package and features checked. Their resolved build and test dependencies must exclude `ts-rs` and its macros, even indirectly. Check each package separately. A shared lockfile cannot tell which caller reaches the legacy crate.

For inherited code, trace each output to a reader in the embedding application, including build tools and tests. Withhold generation while preserving the underlying values. If an application reader breaks, preserve its contract. If only upstream needs the output, exclude generation from the embedded build. Count that as removal alone. An untraced reader keeps the decision open.

## One owner per fact

| What the caller needs | Authoritative input | Derived output |
|---|---|---|
| Rust values in TypeScript | The compiled Rust type, its codec in each direction and explicit overrides | Input and output types, imports and any requested runtime values |
| A bound call | The target's import, export or foreign declaration, ABI and ownership contract | Typed arguments and result, host descriptors, layout checks and any required shim |
| Safe recovery | The producer's protocol for accepting work, interpreting results and releasing resources | Which calls may follow each outcome and which owner must make them |
| A usable binding | The operation's effects and permissions plus the actual loaded artifact | A [permitted path](boundary.md#how-a-call-chooses-its-path) pinned to its owner through release |

Link the wire type and native signature at the operation. A Rust string can cross as a JSON field, a byte span or a pointer to a terminated string. Its TypeScript type cannot supply a length, allocator or lifetime. For Rust producers, derive ABI versions, offsets, widths, alignment, symbols and statuses from the target build and its declarations.

### Proposed operation model

Start from the requested values, declarations or operations. Follow only their references. [Finite values](#finite-wire-values) can stand alone. Declarations alone need no loader. Existing typed binders [work directly](boundary.md#from-installation-to-the-ordinary-call) without generation. [Derive dependencies](boundary.md#package-adoption) from what each output uses.

**Join at the operation, before emitting host code.** The Rust exporter supplies the requested wire definitions and target declarations. The binding generator resolves references from each implementation to those definitions, the producer's result rules and the application's permitted constructors. Foreign declarations supply function signatures or data layouts directly. An open-only factory needs no wire definitions. A runtime descriptor supplies only facts unknown at generation and undergoes the same checks before binding.

**Within one generator**, share definitions directly. Only when separate tools exchange them, pass selected roots and referenced definitions with their format and required features. Include the target ABI and configuration where relevant. Keep this exchange private to the build. Reject unsupported requirements, mixed targets and dangling references before publication.

**Build only the graph reachable from the requested roots.** Resolve names once per target and configuration. Give types, signatures, steps and dependencies distinct local indices. Store ordered fields, arguments and alternatives in slices. Share definitions by reference. Across builds match by defining identity and compatible contract, never by index. Reject missing, ambiguous or incompatible links before publication.

**Avoid a circular build.** A [source scan](boundary.md#generating-bindings) can miss macro exports or include disabled symbols. Emit signature facts and compile checks from the same declaration in the producer's scope. For a cross-build, read target constants from the build output or a target-side export. Never substitute host layout. When facts exist only after loading, generate the fixed bootstrap alone and [finish binding on that instance](#foreign-calls). Verify the binary that actually runs.

For Rust values, calls and declarations using the same [wire projection](#which-codec-decides-the-shape) reference one definition. Choose direction by who writes the value. Keep the [public value and its transport](#shared-types-in-installed-calls) distinct.

| Stored once | Contents |
|---|---|
| Binding | One [export check](boundary.md#resolving-the-interface) per promised interface. For a service supplied as a whole, store the eligible adapters once. Only independently selectable members need separate choices. |
| Member | Key, presence and applicable roles. A constructor can also own static methods. Reference a public operation only for a mapped call or construction. Share readiness, transport, state and [ordering](boundary.md#ordered-operations) constraints across their users. |
| Public operation | Input and output projections, required conversions, promised effects, delivery, ownership and permitted losses. Specify which results survive [delivery or cleanup failure](boundary.md#what-callers-see). Name [shared state](boundary.md#handle-arguments) even without a key. Specify [when inputs are read and which methods must run in order](boundary.md#ordered-operations). |
| Implementation | Operation reference, constructor, entry step, required capabilities and allowed execution and delivery modes. Share prerequisite references across implementations. |
| Step | Action, dependencies, ordered mappings and result cases. A native call or data access references its target. A release names the acquisition it ends. |
| Native symbol | Lookup name and either a function signature or a [storage layout](#exported-data). The step determines when and how to access it. |
| Target signature | Calling convention, ordered ABI parameter types and result layout. |
| Callback parameter | Reference its signature and [reverse operation](boundary.md#native-calls-to-js). The producer specifies possible calling threads, when it needs an answer, failure response, argument validity, result retention and how to stop entry. |
| Argument or result mapping | Source or destination, conversion and lifetime. Reference the operation's [input conversion](#converting-once) when several routes consume its result. A [span](#buffer-arguments) binds pointer and count to the same storage. A [handle](boundary.md#handle-arguments) names its kind, issuing table and borrowed or transferred rights. Each result carrying a [service](boundary.md#matching-a-call) references its binding at the field that delivers it. |
| Producer result case | Observable status or range, valid [output group](boundary.md#validate-the-final-write), effects, losses, [claims created, transferred or consumed](boundary.md#when-another-attempt-is-safe) and permitted next steps, delivery or failure. |

For each [read](boundary.md#delivery-and-observation), identify the step that advances the producer and what can still be recovered if delivery fails. For cancellation, distinguish a request from producer acknowledgement. Neither the frame type nor a successful return from a stop function establishes these effects.

**Link offers to requirements, never derive requirements from offers.** An absent export would disappear from both sides. Group reachable implementations by operation. For each [shared choice](boundary.md#opening-a-binding), refer to the same constraint from its participating methods. Keep transport, state access, ordering and release rights distinct. Two methods can share a queue across transports while their acquisitions close independently.

Emit fixed calls as direct references. For variable choices retain just the alternatives and shared references that can still change the answer. At open, resolve instance references on the receiving binding. A method can point directly at its prepared calls. Only runtime lookup by name needs a name index. Local indices never cross an instance or generation boundary.

**Generate the decision with the call.** The producer defines what can follow each observation. The application may narrow those choices. Before emission reject any declared result without a handler and overlapping cases that demand different actions on the same observations. Require another producer signal or preserve uncertainty.

**Give each outcome one meaning across routes.** Link producer cases to the operation's [permitted results](boundary.md#what-callers-see). Two success codes can share a byte decoder and still owe different releases. Generate each branch with the fields it can deliver and actions still legal there. A receipt belongs inside the binding unless the caller must use it independently.

For example, the batch writer can reserve 1 for busy because its shortest success is `[]` (two bytes). Decode that refusal before comparing length with capacity. It grants no claim on the other call's bytes. The same value can be a valid length elsewhere. A legacy writer reports busy and failure alike, so it cannot certify a clean refusal from that code.

Derive argument checks, callable types and dispatch from the same mappings. A separate validator can admit a combination the callee cannot handle. Emit only reachable cases. A single fixed implementation needs no selector, but still needs any live permission and owner checks. Bind instance-specific codes and actions once on the [receiving binding](#foreign-calls). Only the [call owner](boundary.md#state-and-lifetime) can combine the decoded result with live cancellation, capacity and remaining time to authorize another attempt.

For work that can outlive a call, name who can confirm acceptance, stop, outcome and the end of each borrow. Link each fact to the observation that establishes it. A synchronous return can establish several at once. If [cancellation only stops delivery](measurements.md#task-records-and-host-work), retain the executor's [cleanup path](boundary.md#closing-with-work-in-flight). Exclude that route before dispatch when the operation requires an actual stop it cannot provide.

For [live results](boundary.md#delivery-and-observation), the producer defines cursor scope, acknowledgement and which events can be lost. The application decides which losses it accepts. The same bytes can identify a read-only position or acknowledge consumption. Reject a latest-value route for an operation that promises every event.

An identical ABI can carry a scalar size or a buffer length. Share the signature and keep the mappings separate. A direct value needs no receipt. A held reply needs the matching collector and discard rule. Require explicit mappings for facts absent from the source, including foreign protocols. Never infer them from a function name.

#### Which values can be read

The generator checks both **which values exist** and **who may use them** before emitting a call. A live destination can contain a previous call's answer. Two paths can owe the same release while only one supplies a cursor.

The reply view bounds every nested read, even when the backing buffer holds more. Reject truncated columns and side data, incomplete numeric elements and invalid UTF-8. Replacing bad bytes can silently change a field or key. Use the same effect classification for direct and queued delivery. A valid producer error is an answer. Failure to decode an executed call leaves its effects uncertain.

Validate a packed receipt as a nonnegative safe integer before separating length and outcome. A queued completion supplies its outcome separately. Reject unknown codes. Only the producer's refusal can establish no execution. A decoding exception with a property named `effect` carries no such authority.

1. Link each read to its argument or producing step and result field. A result case defines the fields and initialized ranges it guarantees. A new invocation invalidates prior outputs in storage it may overwrite. Keep any required input separately if it would alias those writes.
2. Select the case using only observations valid on entry to that decision. Capture return status and any required native error together. Read a conditional length only on the branch that supplies it. Check units, bounds and owner before accessing bytes. Reject circular rules such as reading an output flag to learn whether the flag was written.
3. At a join retain only facts true on every incoming path. Keep branches separate when a saved outcome selects different reads or obligations. Reject any other read without a producer. Report the operation, step, field and path missing the write. Apply the same rules to runtime declarations before binding.

Generate branches and local values for fixed cases. Check dynamic bounds and identities at use. The contract specifies what a producer guarantees. A plausible count or prefilled destination cannot prove that the producer honored it. Check [actual writes](boundary.md#validate-the-final-write) at the producer. Leave a valid cursor in reused storage on the no-cursor branch. Require no read there and release on both branches.

#### Ownership and progress

Each acquisition gives its owner specific rights and obligations, such as copying and releasing a receipt. Start with the caller's borrows. A collect, release or transfer requires the corresponding right on that path. A consuming copy ends the claim. A receipt copy leaves release due. Check every exit, including failure. Reject use after transfer, missing release and double discard. Unknown status stops replay and isolates uncertain claims.

Group incoming paths by the result cases still distinguishable at that step. For each group keep the fields available on every path and the outstanding rights and obligations. Intersect available fields as paths meet and revisit successors when the set shrinks. If obligations differ, require a distinguishing observation or settle the difference before joining. Otherwise an unconditional release can leak on one path or release twice on another.

Use finite field and acquisition indices, never concrete handles or cursor values. Aliases share one obligation. A loop retaining multiple acquisitions at one site needs a bounded owner that tracks each separately. Check identity at runtime when only the owner can tell. Compile the links into the call without shipping a second registry. Hold [signature and count](measurements.md#complete-replies) fixed, change only consumption and check which bytes remain owned.

**Bound recovery across nested choices.** Two fallback loops can each enter the other once and still repeat forever if reentry resets their history. Keep remaining alternatives with the call owner. Reject unconditional retry cycles before emission. Permit revisits only on [progress within budget](boundary.md#how-a-call-chooses-its-path), such as advancing an acknowledged cursor. Waiting for a wake need not spend another attempt.

Check all reachable steps, including returns to an outer choice. Set aside transitions that must spend a finite allowance or advance a bounded cursor. Count that progress only if no path can restore the allowance or rewind the cursor during the request. Reject any remaining cycle unless it has another proof of termination. Termination alone never grants replay. Waiting for new stream demand does not retry an old effect.

Apply [release exposure](boundary.md#release-exposure) to generated files too. A native call need not export its internal schema to JS. Bundle host support only where users of the same native state still share its owner. Keep generation and host dependencies out of the [allocation-free core](boundary.md#what-callers-see).

### Shared types in installed calls

The producer links each logical argument and reply to its Rust definition before lowering it to text, bytes or a host value. A string parameter cannot identify which command Rust reads. A generic host result cannot identify which frames it writes.

| Caller | Arguments | Successful reply |
|---|---|---|
| JS calls Rust | Rust input shape | Rust output shape |
| Rust calls JS | Rust output shape | Rust input shape |

The operation references the definition and any [required conversion](#converting-once). Each [implementation mapping](#proposed-operation-model) supplies only the remaining conversion to or from its host. Reuse an existing checked value directly. Without a mapping for an opaque codec, expose only the established representation where the caller permits it. Reject a request for a stronger type.

**Example mapping.** The client calls `await session.send(command)`. The producer describes one operation with the following links. The generator supplies the public method, conversion and result handling. The application supplies no command number, converter or retry policy.

| Decision | Authoritative input | What reaches this call |
|---|---|---|
| Argument | Rust reads `Command` | Typed command. Capture at the declared read point. For a session that reads at dispatch, stringify once inside its turn. |
| Entry | The session's host method accepts JSON text and returns a promise of host values | Call the bound receiver with the encoded string. A second implementation accepting bytes can reuse that text by encoding it. Never repeat a getter to change carriers. |
| Result | Rust writes a sequence of `Frame` | Validate the returned host values directly. A valid rejection frame is part of the sequence. A broken response fails delivery. Neither permits resubmission. |
| Ordering | Send, ordered cancellation and polling use one session | All enter the same [queue](boundary.md#ordered-operations). Conversion failure releases the turn. An unresolved mutation keeps it. Independent sessions can proceed. |

For the reverse call, Rust supplies the request type it writes and the reply type it reads. The generated TS registration infers both callback arguments and return type. The [registration](boundary.md#native-calls-to-js) owns the callable. Only the matching pending Rust request can consume its reply. A notification has no reply slot.

**Select the outputs independently.** Declarations alone require no callable client. Bindings alone carry the reachable types they need. When both are requested together, refer to the same emitted definitions by type-only imports or local references. Keep private types private. Removing one output must preserve definitions still reachable from the other.

In an installed client, use a field accepted on input and skipped on serialization. Change only its input name in a test producer. Check the declaration and inferred call on both sides of the table against actual Rust reads and writes. Send a nondefault value. A stale mapping can silently substitute the default even when both generated types agree. Keep the original protocol unchanged for [compatibility checks](#proof-of-coverage).

#### Converting once

A call that promises whole-command JSON reads the command in its turn, including nested getters and `toJSON` in their original context. Never walk the object first to validate, estimate size or rank routes. [Both a precheck and encoding a child separately can change the answer](measurements.md#command-conversion).

Use the converted argument directly. Keep it with the call only while another permitted step could need it. A byte route can encode that text. A direct host route qualifies if it preserves what the receiver sees, including omissions, extra fields, number handling and rejection. A direct operation with no JSON promise needs no JSON intermediate.

On conversion failure stop before dispatch. After conversion recheck cancellation and handle validity. If the receiver must decide, forward the converted request once. In particular, stripping an unknown field can turn a mandatory rejection into a mutation.

### Who rejects a call

A TS pair of numbers cannot establish that a [range is ordered](measurements.md#ordered-commands). A custom Rust reader can enforce that relation. The binding must preserve the reader's answer without copying its rules into JS.

| First deciding observation | Required behavior |
|---|---|
| Invalid invocation, expired local borrow or failed conversion | Stop before the affected entry. Preserve the cause. Release any acquired inputs. |
| The request can cross safely and only the receiver can judge it | Submit once. Preserve a valid rejection in the promised return type, including an error frame in a successful exchange. Never treat it as permission to try another route. |
| The receiver accepted work but the reply fails validation | Fail delivery. Retain the effect status and settle outstanding releases. Never resend to repair the reply. |

Use the same distinction when Rust calls JS. Check what must hold for safe entry at the sender. Keep domain checks with their owner. Validate the received value against the selected result case before interpreting it. A host exception supplies no proof of refusal.

## Rust to TypeScript

Use the published [trait and configuration](https://docs.rs/ts-rs/12.0.1/ts_rs/), [derive parser](https://github.com/Aleph-Alpha/ts-rs/tree/7182ad8/macros/src/attr), [feature mappings](https://github.com/Aleph-Alpha/ts-rs/blob/7182ad8/ts-rs/Cargo.toml) and [integration clients](https://github.com/Aleph-Alpha/ts-rs/tree/7182ad8/ts-rs/tests/integration) as the compatibility baseline. Include [source changes through f4b8636](https://github.com/Aleph-Alpha/ts-rs/compare/7182ad8...f4b8636) separately. The same manifest version hides additions including Astrolabe, Either, NonEmpty and heapless strings (read 2026-12-19).

| Client | Required behavior |
|---|---|
| Derive or implement `TS` | Preserve manual implementations, associated types, visitors, generic and concrete declarations, inline and flattened forms, names, docs, dependencies and output paths. Support renamed crates, bounds, lifetimes, recursive and unsized types. |
| Describe the wire | Cover all container, variant and field attributes, Serde compatibility and explicit overrides. Preserve tuple positions, tag modes, discriminants, enum values, casing, skips, flattening, optionality, nullability and custom types. Include standard types and every optional integration. |
| Export | Preserve in-memory, manual and test-driven export, single and recursive roots, shared files, formatting, errors, environment and programmatic settings including import extensions, integer mapping, tuple limits and legacy map behavior. |

### Rust author interfaces

Use one Rust dependency with optional derives and export support. None of these requires a native loader. The [README](../README.md#generate-typescript-from-rust) describes all three as shipped.

| What the author needs | Input and resulting use | Dependency boundary |
|---|---|---|
| An ordered vocabulary | Derive `WireValues` on a finite enum. Iterate `Carrier::ALL` in Rust. Call `Carrier::export_values(&config)?` for TS membership in Rust output. | The derive can coexist with the old `TS` derive. Values need no traversal of the old type graph. |
| Existing type export | Derive or implement `TS`. Keep calls such as `Command::decl(&config)`, `Command::export_to_string(&config)?` and `Command::export_all(&config)?`. | Use the compatibility projection. A manual implementation need not describe an executable codec. |
| Directional types | Call `Command::export_all(&config.with_direction(Direction::IntoRust))?` for what Rust reads and `Direction::FromRust` for what it writes. Names stay the same, so each direction has its own folder. | Only selected roots and dependencies enter the export. An operation requests those references directly even without standalone files. |

The export owns configuration and a table of definitions. Root requests register references in it. Rendering resolves the reachable set in memory. Publication consumes that result. A single legacy export call owns only its selected roots. Independent calls cannot authorize removal of each other's files.

**Keep the compatibility projection distinct.** A legacy declaration can require a nullable field that Rust omits. Keep its existing meaning for a compatibility import. The output projection must instead reflect omission. Share a printed type only when the shapes agree. If the names must differ, keep the old public name and give the directional type a private name inside the client. Two incompatible public declarations need explicit destinations.

**Pin the legacy interpretation to the export.** [Cargo combines features](https://doc.rust-lang.org/cargo/reference/features.html#feature-unification) (read 2026-12-19). A [sibling can change a declaration](measurements.md#rust-wire-values) while the wire stays identical. Preserve the defining item's names and directional overrides. Resolve the legacy choice of Rust or Serde rules from the original client contract and include it in the projection key. Features can enable support. Missing requested support must fail at the affected export. Never let a feature switch another export's rules or infer a custom codec.

Check actual serialization and deserialization independently. A [skipped field](https://github.com/Aleph-Alpha/ts-rs/blob/f4b8636/ts-rs/tests/integration/serde_skip_serializing.rs) can be absent while the declaration requires a nullable value. Test missing, null, present and invalid values, unknown keys and integers beyond exact JS precision. A type override cannot restore bits lost when parsing a number. Preserve wire bytes and supply [automated migration](boundary.md#package-adoption) for changed client syntax.

### Which codec decides the shape

Resolve the reader or writer at the **use of a type**. A field codec can override the type's usual representation. A custom reader for the enclosing record can bypass the field annotations entirely.

A derive sees the annotated item. It cannot inspect a separate trait implementation. Use the codec's own description or the producer's declared mapping at the root or field. If neither establishes the requested shape, report the path and direction. Keep independent compatibility exports usable.

| What the producer supplies | What the exporter can use |
|---|---|
| Standard derived representation | Follow the enabled rules for this direction and format. Resolve each field in its enclosing record. |
| Different wire type, such as a conversion through a helper record | Reference that type for the affected direction. Keep validation after decoding with the receiver. |
| Opaque custom reader or writer | Accept a producer-supplied shape for that use. Share a named shape where it repeats. A TS override alone supports declaration rendering. Require a checked mapping for executable conversion. |

For example, a range reader can default a missing end and require an integer when present. Its input field is `endLine?: number`. An ordinary `Option<u32>` field can instead accept `endLine?: number | null`. Reuse the integer definition. Keep presence and nullability on each use. The reader still decides whether the end precedes the start and returns the [protocol response](measurements.md#command-conversion).

### Building definitions

The derive reads local attributes and emits references to the field types' trait implementations. Rust resolves aliases and enabled implementations. A type's spelling cannot identify its codec.

Keep existing manual implementations valid. The trait's optional structured description defaults to absent. Only then does the exporter request the legacy rendering and dependency visits for the selected form. Derived implementations supply a description directly and render legacy forms from it. Calling the renderer from the default would risk recursion.

Keep optional implementations for third-party types with the trait. A consuming crate cannot implement that foreign trait directly on another crate's type. For a different wire representation, let the local owner supply a field override or a local wrapper. An override that supplies only TS text cannot authorize runtime conversion.

**Index definitions by defining type, relevant specialization, projection and resolved wire shape within an export.** Use a reference to the selected shape declaration, so the key is known before descending into recursive fields. A local override changes that reference only at its use. Reserve the index before following children. Keep ordered fields on records, ordered elements on tuples and the tag rule and payloads on variants. A reference holds a definition index and its arguments. Project declarations, callable types and requested values from those same definitions.

Keep presence separate from the value. For each direction a field can be absent from the shape, required or omittable. A present field has its own type, which may include null. Keep accepted aliases with the input field. A default for an omitted field does not imply acceptance of null. A reader that rejects unknown fields still owns that check. TS structural typing cannot enforce it for every argument.

**Keep type arguments on references.** A visited set stops repeated keys, but following `Nest<T>` into `Nest<Vec<T>>` produces a fresh concrete key at every depth. Emit one generic definition with a reference to itself applied to `T[]` when the codec maps vectors to arrays. Preserve distinct concrete overrides. For a required inline expansion that cannot close through a named reference, report the reference path before writing. Never truncate a type or silently widen it.

**Resolve references before printing.** Derives supply structured declarations with references to those indices. Resolve each destination from its declared base. Within a module reserve public names for their definitions first. If two distinct projections need the same public name, identify both origins and require separate names or destinations before writing.

Bind each imported definition by module and exported name. [Indexing by short name alone](https://github.com/Aleph-Alpha/ts-rs/blob/7182ad8/ts-rs/src/export.rs) can drop one of two imports named `Event`. Assign stable local aliases to colliding imports in resolved order, independent of root traversal. Preserve explicit package imports across package boundaries. A relative path into another package's sources can compile locally and break after packing.

Keep manual TS fragments and overrides intact with their declared dependencies. Reserve their fixed local names before assigning aliases. Reject incompatible fixed bindings at their origins. A manual trait implementation can supply only text and dependency visits. Preserve that path for type export. Never infer a validator, runtime values or imports by scanning rendered text.

Keep one publisher per output tree. A process-local list of written names cannot coordinate concurrent exporters. An old root can still export a migrated child recursively. Leave its declarations intact when adding [values](#finite-wire-values). Neither Rust trait should have to traverse the other's dependencies.

**Separate the export base from permission to write.** Resolve configured paths against the base before staging. Preserve absolute destinations and [sibling directories](measurements.md#rust-wire-values) within the caller's authorized outputs. Compute imports from final destinations. Detect aliases and conflicts there, including through existing links. A blanket ban on `..` breaks valid exports and a string prefix cannot contain a write. Anchor publication to the authorized directories, refuse escapes and abort on a replaced parent before writing.

Build incremental output from all surviving roots. Dropping one root must keep a shared definition until its last reference disappears. Compare paths and contents with a clean export after each change. [Publish the set together](boundary.md#package-adoption). For mixed trees the writer needs the paths and prior contents of its own outputs or evidence equivalent to them. A banner alone cannot distinguish a local edit. On uncertain ownership or changed contents report the conflicting path before writing. Preserve unrelated files and the previous working output on failure.

Compare clean and shipped trees and compile independently required imports. Identical incomplete trees can both omit a public root.

### When declarations feed another generator

**Separate what must compile together from what can be changed once.** Follow Rust references in both directions across crates, including derives outside the export roots. An ordinary field needs its type's implementation. An `as` projection needs the substitute's. [Inlining and flattening](measurements.md#declaration-consumers) hide dependencies from imports. A skipped field or literal TS override alone adds none. Include explicit bounds and manual visits.

Compile both mixed directions before promising independent upgrades. [Two copies of the same trait](measurements.md#declaration-consumers) can be incompatible. Switch dependent derives together where required. Batch compatible roots using the same [Cargo key](boundary.md#package-adoption) to avoid temporary imports. Keep package imports across the split when both clients agree.

**Keep the consumer's parser contract until it migrates.** Where a decoder generator reads record aliases from matching files, retain those aliases and filenames in compatibility output. Keep package references qualified. Type equivalence alone cannot establish that the next generator reads the same definition. Do not make the library depend on a client's schema framework.

The client owns its field rules. Bind each override to the declaring type, field, expected wire type, presence and nullability before substituting a codec. Resolve imported types by module and export through local aliases. Stop generation on a missing or incompatible target. Otherwise a default for optional fields can silently drop a required value or an override can hide a type change.

In clean staging, finish each dependent generator's declarations and producer-owned value lists before running it. Resolve local imports against that generation alone. [Publish](boundary.md#package-adoption) the results together only after the actual reader preserves the expected values and rejects invalid input. A failed second generator must leave the previous working set intact.

### Finite wire values

Only `WireValues` supplies `ALL: [Self; N]` in declaration order for a fieldless enum. Keep by-value Rust iteration. Take each spelling by running the type's own `Serialize` on every variant. Reading the attributes a second time would miss a custom writer.

The library's `TS` and `WireValues` derives share attribute parsing and projection rules. Keep Rust identity, optional emitted spelling and accepted names together per variant. TS membership includes only spellings for its direction. Skipping one direction leaves the other intact.

**Distinguish a closed field from a list of known values.** Use strict membership for the [file carrier](measurements.md#rust-wire-values), including values still read from old archives. Keep the existing reader for an extensible field. There the list identifies recognized values only. Preserve the reader's unknown branch, raw value and retained fields through re-encoding. An unknown value, absent field and explicit undefined are separate cases. Never generate a second vocabulary from a rendered union.

For example, if Rust writes `"text"` and also reads `"txt"`, a TS validator of Rust output rejects `"txt"`. A client encoding Rust input may use it. Keep the membership values private or freeze an exported string tuple. TypeScript's `readonly` cannot stop JS from changing validation. Derive the union from those values when one writer owns both. Type-only export needs no runtime module.

**Add values to the existing export when it can stage both files.** Keep a separate module beside the old union. The [same publisher](measurements.md#rust-wire-values) can check both without another directory or update command. Use a separate destination only for independent writers. Rust selectors use `ALL`. TS decoders use generated membership. While the union has an independent definition, check agreement in both directions for the same vocabulary. Drop that comparison when the union derives from the values. A read alias alone cannot expand output membership.

Membership can merge equal spellings. Recovering a variant requires a unique answer. Resolve names after renames, skips and aliases in each direction. Where identity is promised, check each encoded variant against the actual reader. If two meanings remain possible, name both variants and the spelling and reject that projection before writing. Preserve valid aliases for one variant and independent output-only uses.

An enum alone does not establish a finite list of strings. A payload or custom serializer can change the shape. Require evidence for the mapping or reject that projection without blocking unrelated declarations. Check actual writes and reads from variants chosen independently of the generated list. Iterating that list misses a variant omitted by the derive itself. Check Rust order separately.

## Foreign calls

Check each supported runtime's FFI against its own interface. Use [ffi-rs 1.3.7](https://registry.npmjs.org/ffi-rs/1.3.7), its [public signatures](https://github.com/zhangyuang/node-ffi-rs/blob/d93e174/scripts/types.d.ts) and [native examples](https://github.com/zhangyuang/node-ffi-rs/tree/d93e174/tests) as additional coverage cases (read 2026-12-19). Compare what callers can do. A reference library's packaging and choice of inputs do not define the product.

| Caller job | Coverage cases |
|---|---|
| Bind a library or the current process | Accept generated, header-derived and runtime signatures. Support one-shot calls and reusable symbol groups. Resolve platform binaries by target and ABI. Keep the library alive across workers, pending calls, callbacks and borrowed storage. |
| Pass and return values | Check scalar widths, signedness, floats, booleans, void, exact large integers, narrow and wide text, buffers and slices. Cover fixed and dynamic arrays, nested structs, arrays of structs, inline storage, by-value and indirect layouts. Check offsets, padding and alignment against the target. |
| Manage memory | Support opaque objects through C entry points, null, allocation, address and dereference, out parameters, readback, copies, shared views and release. Bind bounds, mutability, allocator and destructor to the owner. Never silently copy a promised live view. |
| Execute and call back | Support synchronous and off-thread calls, [notification and returning callbacks](boundary.md#native-calls-to-js), reentry, error capture and cleanup. Capture native error state on the calling thread before conversion or release. Describe callback retention, return ownership and failure behavior independently of the ABI. Drain before unload. |

Classify each compiled export, foreign declaration or validated runtime descriptor before binding. For a function build one ordered signature. Preserve calling convention, target layout, direction and pointer ownership. Keep the Rust identifier, exported symbol and JS property distinct. Check collisions after mapping, emit own data properties and reject unsupported names before writing. [Source spelling can break generated syntax](measurements.md#construction-and-generated-bindings).

### Exported data

**Bind storage to its live owner.** A variable holding a function pointer is still data. Resolve the slot on the selected instance. Load the pointer under the producer's access rules before using its own signature and code owner. Keep lookup failure separate from a present zero or null value. Require a missing mandatory binding to fail. For optional lookup report only [what the host establishes](measurements.md#foreign-declaration-checks).

For a snapshot copy the promised value at the specified point. For a live read load it on each call. A stored pointer confers no rights to its target. Apply [borrow rules](#buffer-arguments) separately to the slot and any referenced storage. A copied address cannot extend either lifetime.

Use direct access only with a trusted layout, valid lifetime, allowed access and the required synchronization. Resolve thread-local storage on the accessing thread. Use a producer accessor or permitted shim when the host cannot meet those conditions, otherwise refuse. Never substitute an opening snapshot for a live read or expose a writable view for a read. Count a host's eager read as access during open.

### Typed and dynamic calls

**Keep the declaration beside the producer.** For a known entry the binding author selects a symbol and attaches only missing semantics. For example, an input pointer and byte count become one borrowed byte view when the producer declares that relation. The client calls the bound method with the view. With an independent count the client must supply it. Neither the pointer nor an adjacent integer decides the relationship.

| Source | How it reaches a callable |
|---|---|
| Compiled Rust export | Resolve the target function type and check the exported symbol. Link its operation mapping directly. |
| Header | Use the target C frontend with the producer's include paths, defines and ABI. Resolve typedefs, calling conventions and layouts there. For a macro or inline body without a symbol, compile a wrapper against that header where permitted. |
| Runtime declaration | Bind the checked signature on the live instance. Target facts come from that instance or a trusted contract. Freeze the interpretation before entry. |

The host adapter chooses a direct call, a compiled shim or runtime preparation per signature and permission. A pointer to a function needs its signature and a live code owner, even when obtained from another call. A one-shot call that returns a borrow must transfer the owner with it or refuse that form. Implicit close would invalidate the answer.

The same signature must govern argument checks, native entry and the returned value. A one-shot call prepares it for one use. A group keeps it with the binding. Resolve a runtime declaration into owned facts once. Never reread a mutable descriptor to decide how to call an already prepared function.

- **Known declaration.** Infer one parameter tuple and result per function. A pointer and its derived byte count take one view at the call site. A separate scalar size stays explicit. For a union of possible functions keep the name and tuple together. Independent unions admit a valid name with another function's arguments.
- **Discovered declaration.** Check against a known operation before giving it that type. Otherwise validate arguments at runtime and return a value narrowed by its checked kind. A caller-supplied result generic cannot certify the return layout. An unknown layout needs a trusted declaration before entry.

Check a two-argument sum beside a unary function. Swap the tuples without changing either signature. Require rejection by the compiler for known calls and before native entry in JS. Change the original descriptor after preparation. The established call must keep its original meaning. [A successful numeric assignment alone can hide an unusable result](measurements.md#foreign-declaration-checks).

### Buffer arguments

Read the element kind, buffer, offset and extent through the typed array prototype getters. A view can shadow all four. Pairing its real address with a larger claimed length can take a native read outside the allocation. In installed clients shadow the length with a **smaller** value to detect the mismatch safely. Reject a DataView where a numeric list is required because it has no element type.

Bind a span to its allocation, offset, extent, access and lifetime. The signature gives the count's width. The operation supplies its unit, source and rule for zero. Derive the TS argument, native pointer or [Wasm offset](#wasm-bindings), count and checks together. Keep an independent scalar size explicit.

| What the callee needs | Source of the count |
|---|---|
| Whole view | The live view's extent, excluding surrounding storage |
| Encoded input | The encoder's written prefix. Unused capacity can contain the previous input. |
| Initial output | Space available for this write. Read only the initialized result. |
| Held reply | The owner's announced size for each output. Validate all destinations before copying. |
| Explicit discard | Only the producer's discard convention. An empty successful receipt still needs release. |

Never infer the relation from `usize`, parameter order or a host type name. Check unit conversion and target width before narrowing. Bound each range by subtraction after validating its start. Validate the [live storage](boundary.md#preserve-the-answer) after the last operation that can move it.

**Lower one span into both arguments.** For a whole view with a 64-bit unsigned byte count, Bun `dlopen`, `linkSymbols` and `CFunction` can pass the same captured view as `buffer` and [`buffer_length`](measurements.md#passing-a-view). Different views can silently overrun the allocation. For Bun `cc`, an encoded prefix, a different unit or width, or a host without automatic length, pass the checked count explicitly. Reuse an existing exact subview where it already supplies the required length.

Compare ranges on the same allocation where the contract requires disjoint storage. Adjacent slices can share an allocation. Distinct views can overlap. Use allocation identity and half-open byte ranges while pinned. If identity or exclusion cannot be established, use separate owned storage where copying preserves semantics or refuse before entry.

### Binding identity

Import the generated module and inspect each factory's returned table. Check own keys for raw Rust identifiers and `__proto__`. Register pointer arguments and results independently on each host, including Deno. Reject unsupported results before writing files. A valid module can still omit a symbol or fail registration.

Check required roles and protocol version before preparing calls. Finding a symbol proves nothing about its signature. For ABI facts the library cannot verify, require a trusted declaration or an explicit unsafe contract with the caller.

**Bind a runtime schema to its instance.** Keep the operation name until route selection. Read the protocol through a fixed interface on the instance that will run it. A [reopened path can keep every symbol and change the answer](measurements.md#construction-and-generated-bindings).

For fixed signatures, open the bootstrap and required symbols together. For runtime declarations, resolve symbols on the same handle. If the host requires a second open, check the final instance through its bootstrap before using discovered signatures, including callback setup. Reject the route if it cannot establish that match. A discovery-only read need not load the operation.

Prepare each **implementation** on its receiving instance. One public method can have several implementations. Two operations can also use the same native entry with different command numbers. Share ABI preparation for the same entry and signature on that instance. Keep the command, argument mapping, decoder, cancellation and release actions together per implementation. A receipt holds that exact reference. Looking it up again by operation, symbol or path can select a new decoder for an old reply.

Interpret the status and validate the cursor width there. Pass the caller a typed outcome, never a number it must decode again against discovery. Scope an opaque cursor to the issuing stream and generation. Equal width cannot establish authority to acknowledge another stream. An empty payload can accompany a new handle or mark the end of a read. Only the operation's result case decides which resource exists.

Compare the protocol version and fields the call needs, including status codes and reply layout. Reject incompatible contracts before dispatch. An unused optional symbol can differ. Accept renumbering only where the protocol permits remapping by name.

On reopen and after refusal in either direction, hold the path and symbols fixed where possible. Change the version, command number and value versus failure codes one at a time. Use [the same valid payload for both outcomes](measurements.md#construction-and-generated-bindings). Require zero submissions on incompatibility. Otherwise check the command received, the outcome delivered and one release per reply by the accepting binding.

Only the binding owner can publish a prepared call. [`define`](https://github.com/zhangyuang/node-ffi-rs/blob/d93e174/scripts/type.js) forwards to [`load`](https://github.com/zhangyuang/node-ffi-rs/blob/d93e174/src/lib.rs) which caches symbols but prepares the call again. Reuse preparation within a binding generation for the same symbol and signature. Keep argument storage per invocation. Check preparation status and [size and align result storage](https://www.chiark.greenend.org.uk/doc/libffi-dev/html/The-Basics.html) for the actual ABI, including widened narrow returns (read 2026-12-19).

Use direct host calls where sufficient. A generated C shim can adapt a fixed signature. A permitted dynamic engine can prepare runtime signatures. An addon can supply host values or callbacks. An isolated process can contain a fault but cannot transparently carry a process-local address. Apply [recovery rules](boundary.md#when-another-attempt-is-safe) across combinations. Reject an unsupported promise before dispatch.

**Directory reads on Bun.** Give one worker exclusive access to the stream from open through close. Resolve the same target signature for a single call or a prepared loop. Reject missing symbols, bad arguments and expired borrows before entry. Reject a short destination separately from any OS error, including `ERANGE`. Only a short destination guarantees the same entry on retry. In the target shim clear `errno` before each `readdir`. On null capture it immediately. Zero means end.

**Size for bytes before advancing.** On [Darwin with 64-bit inodes](measurements.md#foreign-declaration-checks), reserve the inode width plus `MAXPATHLEN - 1` name bytes. Check capacity before reading. Write the inode without assuming alignment and return the actual name length. Neither a filesystem name limit nor a C array declaration proves a portable byte bound. Without a proven bound, hold the current record under the exclusive borrow until copied or abandoned. A [short copy](measurements.md#foreign-declaration-checks) retries that record alone. A lost record after advancement is a gap.

Copy the name and inode before advancing or closing. Yield owned entries. Keep bytes when identity depends on them. A [lossy conversion](measurements.md#foreign-declaration-checks) can merge distinct names. On end, failure, cancellation or early exit, block new reads and close once after the active read and borrow end. Retire the stream even if close fails. Preserve read and close errors together.

### Wasm bindings

**[Support both directions](../HLD.md).** Bind JS calls to WebAssembly (Wasm) exports and Wasm calls to declared JS imports. Either direction can stand alone. An [operation](#proposed-operation-model) can have a native implementation, a Wasm implementation or both. A native symbol alone gives Wasm no implementation.

Share selection, recovery and release rules. Generate only selected bindings and their argument mappings. Keep direct calls direct. Never force a common byte format or copy. Native-only builds omit Wasm. Wasm-only builds need no native loader and no server: shared code asks for a Node module only when it runs, never by a static import. A scalar export can work without linear memory.

**Resolve storage and state independently.** A compiled module supplies code. Its instance supplies bound functions. Resolve each byte range against the declared memory and each handle against its [owning table](boundary.md#handle-arguments). Two instances can [share bytes and still issue conflicting keys](measurements.md#wasm-ownership-and-initialization). Never pass a process address as an offset.

An ABI fingerprint can identify a protocol. [Even identical serialized handles](measurements.md#task-records-and-host-work) can belong to independent instances. Keep the issuing table with the wrapper. When an import starts host work, tie that work to its host owner before returning. Closing the Wasm record alone cannot end a host borrow.

Use the target's integer widths and signedness. Offset zero can hold data. Treat it as null only when the protocol says so. Check units, overflow, alignment and bounds against both the live allocation and the current buffer before access.

After possible growth, including reentry, recreate views from the current buffer. [Growth can detach a view or leave it with stale bounds](measurements.md#wasm-ownership-and-initialization). A fresh view cannot restore a freed allocation. Copy before expiry for independent values. Reject a route that cannot keep a promised live view valid.

**Check signatures before instantiation.** [Names and kinds can match when only a callback's return width changed](measurements.md#wasm-ownership-and-initialization). Resolve function indices through the module's imports, definitions and type section. Check each required export and every import, including limits, sharing and mutability where relevant. Check fixed artifacts at build time and bind the result to those exact bytes. For replaceable inputs validate the same stable bytes used to compile, or require equivalent evidence from their trusted producer. A path or an unverified declaration cannot identify the compiled module.

Build the import object from captured, permitted bindings. Include storage access in that decision. Keep imports alive before startup can call them. [Contain callback failures](boundary.md#native-calls-to-js) and validate the JS reply before Wasm coerces it. A promise cannot supply an immediate integer. Observe any late rejection without delivering a second answer. Check protocol compatibility before dispatch. Apply [open failure rules](boundary.md#opening-a-binding) even when no instance returns.

For a batch with both implementations, generate both bindings from one operation in an installed test client. Run the [create sequence](measurements.md#binding-identity) through each. Require an actual Wasm export to notify a host import. Check [ownership, growth, recovery](boundary.md#verification) and the next ID. This proves generation. Adoption requires a permitted caller to remove local code or gain a previously unavailable call.

**Precompiled callbacks.** When a host forbids compiling new code, [wasmshake reserves table slots by signature](https://github.com/sudo-kw/wasmshake/blob/4941b31/guide.md#L211-L214). Each calls an import with its slot number. A host-supplied table must [include the extra slots](https://github.com/sudo-kw/wasmshake/blob/4941b31/benchmarks/big-name-targets.md). Capacity is finite. A late call carrying only the old slot number cannot distinguish its replacement. Reuse requires confirmed withdrawal or a discriminator carried by the caller.

**Split modules.** [Shared memory, globals and a table](https://github.com/sudo-kw/wasmshake/blob/4941b31/research/09_wasm_splitting_lazy_loading.md) can tie two files to one lifetime. A synchronous main-thread entry needs its code ready before entry unless the calling convention supports suspension. A second load failure cannot undo earlier effects. Close shared resources once after both parts finish.

## Other bridges

**Experimental Blood binding.** Pair each native result with the crash record on its executing thread before any nested call can overwrite it. A zero result alone cannot distinguish success from a crash. A native recovery and a [trapped Wasm instance](../README.md#call-a-blood-library-experimental) have different lifetimes. Keep this optional runtime isolated. The [producer](https://github.com/anomalyco/blood) warns its ownership checker still accepts some unsafe programs (read 2026-12-23).

Start with what the caller must still be able to do. Identify the largest avoidable cost in the reference, including decisions left to the caller. Compare removing that work with improving its implementation. For example, when a caller needs only a prefix and owns the producer, compare stopping early with collecting the whole result. Preserve ordering, cancellation, errors and ownership through release. [Measure the same job](measurements.md#avoidable-work) before claiming a gain.

Read each row as a comparison. Count a substitute only for callers whose observations it preserves. A passing example establishes the named call on the routes that ran. It cannot establish that the substitute covers the reference interface.

[`bridge_shapes.rs`](../rust/crates/native-boundary/examples/service/bridge_shapes.rs) ports selected examples from napi-rs `04bac5f9`, wasm-bindgen `8b1d0ff`, UniFFI `3c41e07` and Neon `bb9d461` (read 2026-12-25). Their own indexes supplied the remaining rows: the generated declarations of the napi-rs `a0fe27d` example, the guide of wasm-bindgen, the manual of UniFFI the test titles of Neon and the manual of [Koffi](https://koffi.dev/load) (read 2026-12-27). Specta comparisons use its guide. Application source comparisons exclude browser-specific interfaces. Neither source reading nor running [our client](../scripts/bridge-shapes-client.mts) runs the original bridges or compares their speed. The last column identifies the local example. Count only the [installed routes](../README.md#local-use) that exercised that observation.

| They offer | Here | Why | Run |
|---|---|---|---|
| Returned streams and async iterators (napi-rs) | `calls::Stream` polls on demand and can batch ready items | JS drains the batch before requesting another. A producer on its own thread needs a bounded channel. It then stops with its reader, and closing the service ends it. | `allFibonacci`, `make_numbers` |
| A stream that rejects (napi-rs) | `failingChunks` yields an `Err` item after the preceding bytes | An error item does not reject the iterator or force the source to stop. Consumers must handle the item. | `failingChunks` |
| A generator steered by `next(value)` (napi-rs) | An object with a method | A method alone does not supply the iterator protocol. A caller that wants it wraps the object in a generator whose `finally` closes it. | `Fibonacci.next`, `steer` |
| A function JavaScript passes once and Rust calls for years (napi-rs, Neon) | An `async fn` that awaits the function for each event, or a `Stream` | The pending call owns the function. Aborting it withdraws the function even during delivery. It keeps the process running and takes one place under a `limit`. | `watch`, `allFibonacci` |
| A `ReadableStream` as an argument (napi-rs) | Rust asks a callback for one chunk at a time | The source makes a chunk only when Rust wants it, and an abort ends a stalled read. The caller cancels its own source. | `takeBytes` |
| `BigInt` for 64-bit integers (napi-rs, wasm-bindgen, Koffi) | `calls::BigInt<u64>` at any depth, also for 128 bits. A plain `u64` is a number up to 2^53, or an error that names `BigInt` | Most integers are counts, and a `bigint` cannot be mixed with a number in arithmetic. | `sameId`, `pay`, `addExactly` |
| `Set` (napi-rs, UniFFI, Neon) | What serde writes: a list. A `Set` as an argument is refused | One owner decides the shape. | `sameSet`, `sameMap` |
| `Date` (napi-rs, UniFFI, Neon) | Text with every digit and the time zone | A `Date` keeps neither nanoseconds nor the zone. | `later` |
| A tagged enum around a tuple or a list (napi-rs, UniFFI) | Name its content with `serde(tag, content)` | Serde has no place for it otherwise. | `samePlaces` |
| Functions in a record, or a function as the answer (napi-rs) | An argument of its own, or an object with a method | Its lifetime is visible in the signature. | `catch`, `Fibonacci.next` |
| Objects that `using` closes (napi-rs) | Every object, borrow and service | One prototype carries `Symbol.dispose`, so an object costs no more. A stream ends with its `for await`. | `hatch` |
| State of one JavaScript thread (Neon, napi-rs) | An object the caller holds | A thread that ends drops its objects. A Rust static belongs to the process. | [worker client](../scripts/worker-client.mts) |
| `Display`, `Debug`, `Eq`, `Hash` and `Ord` as methods (UniFFI) | A method that the author writes | Exporting a trait would add names nobody asked for. | `name`, `sameBird` |
| Rust memory lent to JavaScript without a copy (napi-rs, Neon) | A copy that the caller owns | A lent buffer stays alive until a collection nobody can time, and Rust must not touch it meanwhile. | `scale` |
| The same JavaScript object for the same Rust object (napi-rs) | A new handle per answer. Compare in Rust | Closing one handle cannot break another. | `nationalBird`, `sameBird` |
| An error class of the exporter (napi-rs, UniFFI, Neon) | `{ ok: false, error }` with fields, a cause or an object | A discriminant represents a domain failure. Thrown transport errors and class identity are separate. | `refuse`, `hatchNamed` |
| A failing callback as an error value (UniFFI) | Rust observes failure. Check the original thrown value at the JS caller. | Preserving the JS cause does not give Rust the same object. | `catch` |
| Constructors, getters and setters (napi-rs, wasm-bindgen) | A `pub fn` that returns the object, and methods | One way to make an object, which can also fail or wait. | `hatchNamed`, `hatchLater` |
| Several objects in one answer, or in one argument (UniFFI) | `calls::Held` at any depth | Check release of each handle after partial delivery and reuse of its siblings. | `buildAviary`, `visit` |
| One object that implements a Rust trait (UniFFI) | One `Callback` argument per function | Check shared receiver state, retention past return and destruction before claiming object equivalence. | `introduce` proves separate calls |
| Any function of the page or of Node from Rust (wasm-bindgen, Neon) | The generated callback interface exposes functions the caller passes | This restricts that interface. Native code still has process access. | No general host access test |
| Waiting for a promise inside an ordinary Wasm function (wasm-bindgen, experimental) | `request(..).await` in an `async fn` | Safari and Node 24 still lack the engine feature by default. | `introduceLater` |
| Writing into a buffer of the caller (napi-rs, wasm-bindgen, Koffi) | A new array per answer. [C libraries](../README.md#call-a-c-library) can write in place | Rust would hold memory that JavaScript can detach. A view is measured when it is passed, so resizable, shared and Wasm memory work. A buffer that was transferred away is refused, never read as empty. | `smallNumbers`, [`fill`](../scripts/c-client.mts) |
| A loader that picks the file for the platform (napi-rs) | The caller names the file, as the [README](../README.md#call-rust-from-javascript) shows | The names and places of the files belong to the package that ships them, and so do building and publishing. | nothing to run |
| Unions and arrays behind a struct (Koffi) | One `struct` per member over the same bytes. The array is the rest of the buffer | The caller already knows which member holds. By value a union needs a Rust function. | [`halve`, `append`](../scripts/c-client.mts) |
| Text the caller frees (Koffi disposable types) | Declare the result as `pointer`, read it with `copyMemory`, then call its `free` | Only the library knows which function frees it. A returned `cstring` is never freed. | [`strdup`](../scripts/c-client.mts) |
| Prototype text, load flags and x86 calling conventions (Koffi) | Typed declarations. The runtime opens the library its own way | TypeScript derives each method from the declaration. The conventions differ only on 32-bit x86, which none of the three hosts offers. | nothing to run |
| UTF-16 text (Koffi `str16`) | For a little-endian terminated input use `bytes` with `Buffer.from(text + "\0", "utf16le")` | Counts are in units. C stops at the first zero. `copyMemory` reads returned text and its owner frees it. Windows is untested. | nothing to run |
| Variadic C functions (Koffi) | One declaration per list of extra arguments, `"..."` before them. For floats export a Rust function around the call | On x64 C wants the number of floats in a register, and no runtime promises to set it. The Rust compiler does. | [`gather`](../scripts/c-client.mts), `printNumbers` |
| `errno` beside the answer (Koffi, node-ffi-rs) | A Rust function around the call that returns both | A second call read a wrong one 6 times in 400,000 on Bun 1.5.0, and never on Node 26.15.1 or Deno 2.9.9 (macOS arm64). Only capture on the calling thread before intervening work preserves the pair. | `accessError` |
| Bindings for other languages and schema formats (UniFFI, Specta) | TypeScript only | Outside the [HLD](../HLD.md). | nothing to run |
| Symbols, `this`, property descriptors, evaluating code (napi-rs, Neon) | Refused | They name things of one JavaScript engine. A value crosses, never the engine. | nothing to run |

## Proof of coverage

**Derive each expected outcome independently of the implementation.** A case comes from a caller contract, pinned reference or host interface. Keep reference comparisons distinct from [requirements](../HLD.md). A refusal can satisfy a negative control while failing the caller’s job.

**Define the scope before counting results.** Start from the consumer's ordinary entry points, each pinned reference's public capabilities and the supported hosts' interfaces. Follow declarations through downstream generators as well as runtime calls. Keep the source of each requirement. A shared operation can serve several sources. A reference technique alone creates no requirement. Explain which observable need a substitute preserves or what evidence rules that need out. An unresolved comparison cannot count as covered.

**Keep expectations separate from observations.** Key each case by operation, direction and the conditions that change the promise, including installation, target, build, permissions and forced or automatic selection. Attach the required answer or refusal, effects, ownership and recovery once. An unexamined source leaves the scope unknown even if every listed case passes.

An outside client supplies observations under that key from the resolved package and binary. Only the comparison can award coverage. Start from expectations so missing observations survive. Reject duplicates, unexpected results and a wrong answer of the right type. Preserve skipped hosts, refusals, different contracts and missing cases as distinct outcomes. Removing a required call and its test together must still fail the claim. A consumer adopts a decision only when [withholding that use](boundary.md#what-to-share) changes the ordinary path.

**Wire compatibility.** For each existing protocol, feed the new reader messages from the unchanged writer and the old reader messages from the new writer. Cover requests, replies and callbacks where supported. Compare decoded fields, effects and promised bytes with independent examples. Two updated endpoints can agree on a renamed field while an old reader silently uses a default. Use a distinct nondefault value to expose that loss. [Package upgrade checks](boundary.md#package-adoption) alone can rebuild both endpoints together.

Check every generated module's type fingerprint before loading any offered build. Older tables lack it. Sending the fingerprint request to discover that omission risks calling an operation in an older protocol. Reject the declaration and name the upgrade steps. A valid fingerprint still needs comparison with the loaded module.

Cross the foreign calls above with the host's public interfaces. Include [Bun](https://bun.com/docs/runtime/ffi) function pointers, linked symbols, view lengths and runtime C compilation, [Node](https://nodejs.org/api/ffi.html) callback liveness, memory access and executable-memory restrictions, and [Deno](https://docs.deno.com/runtime/fundamentals/ffi/) structs, callbacks and permissions (read 2026-12-19). Track runtime, execution target, OS, architecture, ABI and permitted dependencies separately.

Report [feature coverage, adoption and removal](#binding-compatibility) separately. Include the upstream client, each supported host version, prerequisites and expected outcome. Keep unmatched cases visible. Distinguish a demonstrated mismatch from a missing observation. Neither closes a requirement.

Count direct or recovered results only when equivalent to the required result. Report [permitted losses](boundary.md#how-a-call-chooses-its-path) separately. A refusal proves a limit, even when required for safety.

Compile positive and negative clients from the installed artifacts. Reject wrong arity, argument types and [unusable inferred results](measurements.md#foreign-declaration-checks) such as accidental `never`. Repeat invalid ABI arguments and known owner mismatches from JS. Require zero native entries. For [receiver decisions](#who-rejects-a-call), count entries and effects separately. Expire a valid key inside its issuing table without changing the wrapper. Only that owner can detect expiry. Require rejection before resource use and verify a live sibling still works.

Check valid arguments, returned bytes, mutations, effects and releases at an independent callee. Verify [selection and cost](boundary.md#verification) on each claimed host and target, including denied routes. Measure generation, clean and incremental build cost separately from startup and repeated calls.
