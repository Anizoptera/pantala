# Roadmap

## Maintainer requirements

Follow the [HLD](HLD.md). Define each operation once so projects can delete their copies of loading, retry and cleanup rules.

- **Rust crate.** Fully replace `ts-rs`. Generate standalone declarations without a runtime dependency. Reuse the same Rust types when callers also need bindings.
- **TypeScript package.** Share runtime support for typed calls in both directions, including foreign libraries without Rust source. Generate callable bindings independently of standalone declarations. Cover `ffi-rs` and each host's full FFI, starting with Bun, then Node.js, then other runtimes.

Apply [caller guarantees](HLD.md#what-callers-get) and [decision rights](HLD.md#who-decides) to every delivery. Only the maintainer can change caller-visible behavior, risk or cost, or authorize final names, publication and deployment. [Conditional work](#conditional-work) needs separate approval.

## First usable packages

Build the [operation facts](docs/compatibility.md#proposed-operation-model) each [installed call](docs/boundary.md#who-decides-what) needs. Apply [acceptance](#each-delivery) at first risk. Use independent clients outside the checkout. This plan grants no consumer edits.

Start [factory generation](#typescript-factories), [carrier values](#crate-packaging) and [Bun directory reads](#bun-directory-read) in parallel. [Exact writes](#rust--copy-a-complete-reply-or-write-nothing) and [standalone declarations](#rust--replace-ts-rs-without-changing-the-wire) need no JS loader. Share packaging per input set.

[Adoption](docs/boundary.md#what-to-share) requires an authorized switch and evidence from that caller. Hold only the switch when permission is absent. Public loader callbacks and full host parity gate none of these starts.

Derive [required calls](docs/boundary.md#verification) from callers, launchers and [upstream interfaces](docs/compatibility.md#proof-of-coverage) before generation. Removing a required host or export with its tests must expose the omission. Extend foreign coverage from Bun to Node.js, then other runtimes.

### TypeScript factories

Preserve both [existing exports](README.md#when-fallback-is-safe). Reproduce the [injected retry](docs/measurements.md#construction-and-generated-bindings) separately from real constructor failures. With the same error before and after a write require recovery only on proven refusal. Count effects through the outer caller and next use.

- [ ] **Open a synchronous service from the installed TS generator.** Generate a fixed Bun factory and a selectable development factory. Call the service after open. Reject reentrant acquisition, reuse the published result from a warning and close once. The fixed client must run without the selector.
- [ ] **Open an asynchronous bridge from the installed TS generator.** Invoke synchronous methods after preferred and recovered opens. Interrupt delivery during setup. Neither rejection nor pending release authorizes another open.

#### Shared factory build

Share the [factory build](docs/boundary.md#package-adoption) across both clients. Exercise each mode independently.

1. Link [constructors, dependencies, effects and releases](docs/boundary.md#opening-a-binding). Reject impossible paths and forbidden disclosures before emission. Distinguish broken discovery from absence. Revoke access during discovery and require zero forbidden entries even for fixed builds. Restore and check entry.
2. Own release before validation. Interrupt handoff. Require one transfer or safe release, no read of a throwing `then` and no retry on failed release. Publish before warnings. Throw from cause getters and reporters without losing results or ordered causes, including repeats.
3. Reuse route validation. Reach one refusal through two branches and require one entry. Exhaust eligible siblings on one host. Vary [shared waiters](docs/boundary.md#verification) in both arrival orders. Require authorized recovery, one late release and independent opens intact.
4. Pack fresh JS, types and private imports. Exclude removed modules and consumer inputs. Generate from an unrelated installation. Emit one private selector per selectable tree. Remove it from the package, then separately from output. Require generation failure without writes, then import failure before entry. Fixed factories still work. Restore and check inference and recovery.

Edits: generator, private selection and support, route validation in `src/open.ts`, `tsconfig.build.json`, `package.json`, `scripts/pack-local.ts`, release checks, builds and installed tests.

### Catalog submission

- [ ] **Submit a catalog read through the installed sync binding.** [Discover on A](docs/boundary.md#who-decides-what), refuse cleanly, accept on B and replace with C. Require B's command, decoder, cancellation and release. Only the next call may use C.

- **Admission.** Reserve the [pending call](docs/boundary.md#state-and-lifetime) before dispatch. Close before receipt without early release or replacement. Never retry cancellation, throws or invalid receipts. Cancel or close during conversion and require zero entries. Revoke after refusal and forbid rereads or dispatch through that owner.
- **Capacity.** Fill shared byte and item limits separately across producers. Skip known excess before conversion. Cancel while full. Recover capacity after interruption, refusal or last use. [Expire the original deadline](docs/boundary.md#verification) before and after acceptance. Require no start or cancellation with cleanup respectively.
- **Submission.** Recover in the same request after [clean refusal](docs/boundary.md#when-another-attempt-is-safe). Throw from warnings after discovery and after callback setup separately. Require one accepted submission per request and no repeated setup on next use.
- **Arguments.** Change the [argument representation](docs/boundary.md#what-survives-a-refusal) after refusal. Mutate the source during handoff. Require one source read and the promised value at the second callee. Without valid capture or ownership require zero second entries.
- **Cancellation.** Cancel before receipt. On acceptance [stop the pending read](docs/measurements.md#lifecycle-sources). A late stop must spare its replacement.
- **Shutdown.** Reenter close. Resolve shutdown and last use in both orders, including [shutdown failure](docs/boundary.md#closing-with-work-in-flight). Release once when safe. Isolate and report uncertainty.

Edits: operation generator, submission policy, call ownership and installed client.

### Crate packaging

Package with the first ready Rust call. Install from an isolated local registry outside the workspace. Expose implemented features through one dependency. Enable derive and export tools only where needed. Build the default `no_std` core without host, parser or macro dependencies. Edits: Rust workspace, manifests and packaging.

- [ ] **Decode a file carrier with the installed derive.** Generate ordered Rust values and TS membership from one enum. Serialize in Rust and accept exactly the output spellings in an independent TS client. Exercise aliases, renames and skipped variants. Edits: derive, value export and installed clients.

### Bun directory read

- [ ] **Read a directory through the installed [foreign binding](docs/compatibility.md#foreign-calls)** with one-shot and prepared calls, without a Rust producer or loader migration. Compare owned names and inodes after advancing and closing. Distinguish end from read error on identical null returns. Preserve a second close failure. Check borrow expiry, cancellation, early exit, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.

## TypeScript adoption

Migrate each installation independently after its [factory](#shared-factory-build) works. Automate connected import, callback and refusal test changes. Stop on uncertain rollback before writing. Regenerate embedded copies, rebuild and exercise staged clients before switching. Edits: migration tooling and builds.

### Sync installation

- [ ] **Read a catalog through the installed sync factory and [submission policy](#catalog-submission).** Switch the loader, service factories, schema reader and session together. Delete local retries, including inside constructors. Repeat the submission cases through the ordinary session call.

Check both builds independently before switching.

- **Production.** Generate, type-check and run fixed Bun FFI against the production binary without selector code, selector types or development loaders. Keep product decisions in Rust. Interrupt handoff and require one release and the correct parent decision.
- **Development.** Try Bun FFI then Node-API on Bun, Node-API then Node FFI on Node. Load alternates lazily. [Reserve the open](docs/boundary.md#execution-and-lifetime) before lookup. Reentry during lookup must open nothing. Reentry from a warning must reuse the published result.
- **Cleanup.** Reject visibly async cleanup. Pass a [widened callback](docs/measurements.md#loader-type-checks) and plain JS. Preserve late rejection without fallback or repeated release.
- **Metadata.** Reject promises. With a throwing reporter distinguish [known, unknown and unavailable](docs/measurements.md#runtime-permissions) without reopening. A stale common file blocks both loaders. Restore freshness and retry in a fresh process.
- **Services.** Preserve direct and selected calls. [Share the host](docs/measurements.md#shared-dependencies), never fresh owners. Try a sibling after clean refusal. After native publication and failed handoff forbid replacement and check next lookup.
- **Schema.** Replace the dependency callback with [observations](docs/boundary.md#opening-a-binding). Malformed checks stop. Clean bridge refusal keeps direct FFI. Runtime denial blocks both FFI paths. Fail cleanup after successful and failed reads and first use. Preserve causes and forbid alternate opens and submissions even on cache hits.
- **Dispatch.** Resolve by name on the [receiving instance](docs/compatibility.md#foreign-calls), including macro exports. Vary version, command and [reply codes](docs/measurements.md#construction-and-generated-bindings) separately on reopen and switch both ways. Check the command received. Block incompatible submissions. Distinguish failure from an empty catalog with identical bytes.
- **Handles.** Change only the previous entry's [owner](docs/boundary.md#handle-arguments). Check shared recovery and zero unrelated table access through shutdown.
- **Worker regression controls.** Preserve [delivery then natural exit](docs/measurements.md#session-handoff) with only a direct read pending. Terminate a separate worker. From a survivor check its key before death, expiry afterwards and continued sibling access.

Edits: selection, tests, consumer dependencies, loaders, factories, caches, schema producer and reader, dynamic binding, first-use setup, session adapter, handle creation and native table registration.

### Independent async installation

- [ ] **Open the bridge through the installed async factory.** Replace local retry and positional errors with route history. Keep conversion and batches synchronous.
  - Without overrides prefer FFI on Bun and Node-API on Node and Deno. Remove the preferred file. Require both calls on the eligible alternate. Remove both and keep both causes. Restore access in-process and require the [preferred route](docs/measurements.md#binding-identity) on fresh open.
  - Match both methods' [actual dispatch](docs/boundary.md#verification) to the label on preferred, recovered and forced opens. Force unavailable FFI without opening the addon. Require zero entries after close.
  - Fail ABI validation. While cleanup waits, block fallback. On rejection keep both causes under one route and stop. Require an eligible alternate only after explicit clean refusal in automatic mode.

  Edits: factory inputs, tests, package files, bridge dependency, loader and installed clients. Keep native dependencies out of the public client.

## Rust — derive file carrier values once

- [ ] **Replace catalog and payload membership checks with the installed carrier derive.** Decode every promised spelling in both clients. Reject invalid fields, unknowns and input-only aliases in output.
  - Emit membership outside the [existing union's output tree](docs/compatibility.md#rust-to-typescript). Check inclusion both ways. Omit a member from both TS outputs and require serialization to expose it.

  Edits: installed derive, enum, decoders, type checks and installed tests.

## Rust — copy a complete reply or write nothing

- [ ] **Write payload and cursor with one [installed exact copy](docs/boundary.md#validate-the-final-write).** Start with two outputs to expose partial writes. Reject either bad length before changing either destination. Retry successfully. Build allocation-free under `no_std` without default features. Preserve legacy prefix writes.

- [ ] Replace the receipt writer's local validation and copies with the installed crate. Verify atomic refusal, successful retry on the same receipt, empty success and separate release.
- [ ] Replace the batch writer's length check and copy with the installed crate. Refuse spare capacity without consuming the reply. Verify exact collection and discard from the issuing thread.
- [ ] Replace the exact-length check and copy in the ticket writer shared by text and logic with the installed crate. Refuse a stale ticket and a wrong length. Copy or discard the current reply without disturbing the other slot.

Edits: Rust crate, tests, each adopting writer and its manifest.

## Rust — replace `ts-rs` without changing the wire

- [ ] Generate command and frame declarations with the installed trait and derive. Exchange real messages in isolated and combined builds. Type-only imports must load no runtime code.
  - Share [directional wire mappings](docs/compatibility.md#rust-to-typescript) across manual and derived types. Share variant handling with carrier values whichever starts first. Keep overrides and dependencies. Enabling Serde in a sibling must leave output unchanged.
  - Export only requested roots. An unrelated inline cycle must pass. Request it and require its path before writes. Compile recursion, growing generic arguments, nested types and distinct concrete overrides.
  - Publish deterministic imports, shared files and ownership together. Compare clean and incremental builds after rename and successive removals. Check surviving imports, obsolete paths and unrelated files. Drop a required root from both outputs and require detection.
  - Reject conflicting writers. Edit an obsolete file under its original banner. Require the path and an unchanged tree.

  Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), export settings, protocol exports, migration tooling and freshness checks.
- [ ] Give published and source clients the remaining [trait, attribute and integration mappings](docs/compatibility.md#rust-to-typescript) through the installed crate without `ts-rs`. Check each client separately. Mix manual and derived types in both directions. Distinguish omitted, null, invalid and present fields. Check integers beyond JS precision against original bytes. Require exact recovery where promised. Edits: Rust traits, derives and feature integrations.
- [ ] Replace in-memory, manual and test-driven exports with the installed crate's [declaration graph](docs/compatibility.md#rust-to-typescript). Vary environment and programmatic overrides independently. Compare declarations, paths, imports, formatting and failures with the corresponding original client. Edits: Rust export API and compatibility clients.
- [ ] Replace each authorized client's `ts-rs` exports one connected set at a time, including commands and frames. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: dependencies, imports, generated files and build checks.

## Foreign calls and callbacks

- [ ] **Bind libraries and the current process** through the installed client from headers, compiled exports and runtime declarations. Call linked symbols, function pointers and runtime-compiled C on Bun. Check the actual callee and result. Edits: symbol resolution and host adapters.

With each target's first call, package and load the matching binary, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Exercise Node's executable-memory restrictions. Require promised recovery. Edits: package targets and loaders.

- [ ] [Convert typed values](docs/compatibility.md#foreign-calls) in the installed client for each target ABI. Reuse binding preparation across calls, with separate argument storage under reentry. Check exact integers, narrow returns, wide text and aggregate layout at the callee. Edits: layouts, signature preparation and marshalling.
- [ ] Bind the installed client's [memory operations](docs/compatibility.md#foreign-calls) to the allocation and its owner. Keep borrows live through worker and callback access. Check slice bounds, out parameters, copied values and live mutations separately. Verify allocator pairing and one release under reentry and close. Edits: memory owners and host adapters.
- [ ] Supply each remaining required host and `ffi-rs` operation without Rust source through the installed client. Include [callbacks](#callbacks) where required. Check callee effects and cleanup. Count only equivalent results toward parity. Report losses and refusals separately. Edits: foreign adapters and client calls.

## TypeScript — collect held replies

With the first receipt, ticket or batch needing collection, replace local cleanup decisions with the [installed private collector](docs/boundary.md#validate-the-final-write). Preserve the ABI. Edits: TS reply handling, generator support and adopting adapters.

- Interrupt allocation, copy and decoding. Check competing opens, both causes on cleanup failure and the next operation. A consuming copy leaves no discard even on decode failure. Refill the slot before decoding and keep the new reply intact. Release a receipt once even after copy or empty success. Unknown consumption forbids blind discard or reuse.
- Compare equivalent direct and retained writes on original storage before reuse. Compare fused and separate passes where conversion repeats. Reject partial writes on a bad final field or changes to result, ownership or cancellation.

### Session collection after sync submission

- [ ] Once submission identifies the accepting binding, replace the session adapter's receipt loop with the [installed collector](docs/boundary.md#validate-the-final-write). Interrupt copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Release the reply and any unclaimed handle once. Preserve both failures if cleanup fails. Use a delivered handle after reply release. Edits: TS collector, session adapter and handle registration.
  - Interrupt [wake registration](docs/boundary.md#verification) and deliver duplicate and stale completions across slot reuse. Check which call received each reply and count releases per receipt. Fail the status read and require cleanup without replay.
- [ ] Collect the producer's [acknowledged pull](docs/boundary.md#delivery-and-observation) through the installed adapter. Lose the first reply after release. Inspect history and reject a foreign cursor without advancing either reader. Require replay, then acknowledge and receive the next distinct event. Edits: session adapter, cursor mapping and installed tests.
  - Interrupt before and after acceptance of the first cursor. Recover the first event before acceptance. Afterwards lose the second reply, repeat the accepted cursor and require the second event again. Acknowledge it. Check retained end and failure separately. Count source reads. Edits: pull and cancellation tests.

## Stream delivery

Include progress and cancellation with the first streaming caller.

- [ ] **Stream progress through the installed binding.** Drain [bounded work](docs/boundary.md#closing-with-work-in-flight) on native wake. Deliver early results where promised. Publish ranges out of order. Never advance past a gap. Deliver every range on individual and burst wakes, even during disarm without a later event. Pause at capacity. Require cancellation, terminal status and [owner death cleanup](docs/boundary.md#who-cleans-up) while full. Edits: producer, wake and drain adapters.
- [ ] **Subscribe without a gap.** Have the installed subscription join the initial revision and updates in one producer operation. [Publish during registration](docs/boundary.md#verification) and verify ordered delivery. Stall one reader past retention. Deny snapshot recovery and require no silent resumption. With permission, restore current state for both readers while preserving the ordered reader's gap. Reject an old cursor after producer replacement at the same position. Edits: producer, subscription and cursor handling.
- [ ] **Share completion without consuming it.** Detach one waiter on the installed binding, deliver to the other and wait again. Require one execution and the same settled outcome. Where a handle is exclusive, use it after reply release through its sole recipient. Withdraw that recipient before transfer and require one release with no transfer. Edits: completion owner and installed client.

## Both packages — generate calls that return bytes

Generate the typed call, host tables and Rust checks through both installed packages from [one operation](docs/compatibility.md#proposed-operation-model). Delete local status, length and cleanup decisions on adoption. Conversion and batches each use the async bridge. Frame, selection and state calls can use existing writers independently.

- Use the target build. Limit the [offline parser](docs/boundary.md#generating-bindings) to explicit top-level C signatures. Toggle a feature replacing an export with a macro export. Check loaded symbols on both builds. Change width behind an unchanged name and require rejection before use. Edits: producer exports, Rust checks and generator input.
- Check [keys, sliced views and scalar sizes](docs/compatibility.md#foreign-calls) at the callee. Reject wrong counts or missing roles before dispatch. [Collect](#typescript--collect-held-replies) only held replies. Contrast consuming copy with receipt release on decode failure.

- [ ] **Convert one identifier.** Generate the installed bridge's [direct conversion](docs/boundary.md#synchronous-utf-8-replies) without a collector. Compare the returned string and invalid input behavior across transports. Reject an object without reading its length or coercing it. On an oversized reported write require failure with zero batch collection or discard. Edits: bridge conversion, generated binding and installed client.
- [ ] **Evaluate a batch through the installed bridge.** Share opening across selectable routes. Keep [one state owner across batches](docs/boundary.md#handle-arguments). Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). While the exact writer holds a reply, submit from a separately built client on the same thread and table, including legacy and alternate transports. Require busy without execution, copy or discard by the competitor. Preserve uncertainty on legacy failure. Deliver the original bytes once and check the next mutation.
- [ ] **Read and render frames through installed bindings.** Keep both calls direct. Compare a local read where the owner can prove [snapshot identity](docs/boundary.md#how-a-call-chooses-its-path). Resize before presentation. Read the previous cells and dimensions. Render once, change the view during overflow and collect the original bytes without repainting. After the next presentation require the new cells and dimensions.
- [ ] **Read selected text through the installed binding.** Share the text ticket collector with frame reads whichever ships first. Grow the unselected frame while keeping the selection fixed. Require no frame transfer or repaint. Replace the selection with equally long text during overflow. Return the original once, then the replacement. Distinguish empty text from a failed read even when the diagnostic fails.
- [ ] **Apply a state update through the installed binding.** Separate logic and text tickets. Preserve [references and caller fields](docs/boundary.md#verification). Merge equal writes through aliases. Reject conflicts, invalid bytes and blocked changes without partial writes. Exclude [unsafe setters](docs/boundary.md#synchronous-utf-8-replies) before dispatch. Check the next update advances once.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, TS reply handling, adapters, bindings and state writeback.

## Batch calls — adapt within the release limits

Per-call selection and reduced exposure can ship independently after the installed batch call. Neither needs frame generation.

- [ ] **Select on each delegated batch through the installed bridge.** Prepare [alternatives](docs/boundary.md#binding-and-execution) and prove [shared table access](docs/boundary.md#handle-arguments) during async open. Force one route without alternate setup. On second acquisition refusal keep a sufficient first route. On failure unwind both without publication.
  - Revoke and restore preferred access. Require synchronous dispatch on an eligible route without reopening. Reverse live priority separately where supported. Close and check releases.
  - [Rank only delegated choices](docs/boundary.md#verification). Switch where measured input or resource costs reverse the ranking. Keep a consistent winner. Test loss of a prerequisite separately.
  - With separate tables, require [one sequence across calls](docs/measurements.md#binding-identity) even without handle arguments. Stop if neither route reaches the original state.
  - Compare startup, retained memory, dispatch, recovery and [work through close](docs/measurements.md#avoidable-work) with forced calls. Omit unused routes from single-path builds.

  Edits: generator, delegated loader, binding adapters, installed client and close.
- [ ] Offer a narrower native interface for the same installed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on. Reject builds where another operation or fallback exposes a withheld detail. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Callbacks

Either a foreign library or a Rust producer can introduce callbacks. Forward calls need only their own dependencies. Only combined generation needs both declaration and binding outputs.

- [ ] Deliver [native calls to JS](docs/boundary.md#native-calls-to-js) through the first installed callback client. Exercise direct and worker calls. Under reentry, verify notification delivery and the answer consumed by native code separately. Reject a route that would block its own reply. Edits: callback registration, worker dispatch and completion.
  - Close from JS during registration and return. Fail registration after publication. Cancel with an invocation active. Require no unload until native entry has stopped, calls have returned and borrowed results are released. Check independent registrations still work.
  - Contrast a valid zero with a throw and an invalid return. Require the producer's failure response or refusal before dispatch if none exists. Preserve the cause. Never substitute success.

## Both packages — call JS from Rust

- [ ] Generate a typed call from Rust through the installed JS callback and consume its answer in Rust. Repeat with JS as caller. Use a field skipped only on serialization. Compare inferred types with [Rust reads and writes](docs/compatibility.md#proposed-operation-model). Notifications cannot prove return values. Edits: operation generator, callback adapters and installed client.
- [ ] Deliver concurrent Rust requests through the installed JS binding. Register [pending requests](docs/boundary.md#native-calls-to-js) before posting. At shared byte and item limits cancel one. Require cleanup without queue space, no early capacity reuse and delivery to the other. Stale replies must spare recycled slots. Check owner death. Edits: request ownership, dispatch and completion.
- [ ] Generate declarations and installed callback bindings from the same Rust type. Build each alone and both together. Rename the field skipped on serialization in Rust alone. Require the new name only where the field crosses the wire. Neither standalone build may require the other output. Edits: declaration references and generated signatures.

## Each delivery

Apply [caller verification](docs/boundary.md#verification) at first risk. Reuse evidence across tasks.

- **[Installation and migration](docs/boundary.md#package-adoption).** Disable shared behavior at use, even on successful fallback. Cross versions and old bundles. Reject incompatible pairs before effects. Race publication. Require one generation per build and the new one after publication. Interrupt after staging and between writes. Require exact recovery or preserve both versions on conflict. Retry and check imports and deletions.
- **Generation.** Reject incompatible targets, mixed build inputs, ambiguous outcomes and invalid ownership before emission. Include a wrong collector and a cycle with a bounded exit but another branch resetting its budget. Accept bounded progress. Unknown status stops replay.
- **Outputs.** Join paths owing the same release. Only one supplies a cursor. Reject an [unguarded read](docs/compatibility.md#which-values-can-be-read) before emission or runtime binding. With prior valid bytes present require the right cursor or its absence and one release either way.
- **[Types and wire](docs/compatibility.md#proof-of-coverage).** Cross old and new endpoints. Change one mapping. Check the callee and inferred results without casts, unchecked `any` or accidental [`never`](docs/measurements.md#foreign-declaration-checks). Try invalid combinations and expired owners in JS.
- **Selection.** Reject incompatible delivery before input consumption. Withdraw and restore C in the [three-way example](docs/boundary.md#binding-and-execution) and require B, A, B. Revoke permission before discovery and between attempts. Forbid further probes and submissions on that route. Finish cleanup. Cancel the call separately.
- **[Delivery](docs/boundary.md#what-callers-see).** Hide warnings. Check loss through first choice, copy and cleanup. Equivalent recovery adds none. Fail cleanup after success and failure. Require truthful value, effects, uncertainty, causes and remedy without replay. Close cannot change a delivered result.
- **[Execution](docs/boundary.md#execution-and-lifetime).** Split or offload blocking work. Charge conversion, queues, callbacks and recovery together. Cancel under load. Verify actual stop where promised and no capacity reuse before last access.
- **Containment.** Contain throws and unwinds both ways. Overwrite native errors during cleanup. Check cause, state, release and next use on direct and worker paths. For required [isolation](docs/boundary.md#when-another-attempt-is-safe) exclude local addresses and in-process routes. Kill the child after a write. Require survival without replay.
- **[Release](docs/boundary.md#release-exposure).** Keep fixed calls direct. Omit unused host code. Plant a forbidden detail in JS, native code and split across both. Detect it even in unused fallbacks and errors. Keep causes private and remedies actionable.
- **[Cost](docs/measurements.md#avoidable-work).** Try eliminating crossings and narrowing transfers before comparing borrowing, transfer, copy and fusion. Preserve order, effects, cancellation and ownership. Measure [first result, tail latency, loop stalls, exposure and retained memory](docs/boundary.md#verification) through cancellation and cleanup against the incumbent and equivalent smaller answers under bursts.

## Release candidates

- [ ] **Prepare each usable package under its approved name before publication.** Keep working names until selection. Check both registries before committing to names. Rebuild under the selected identities, including macro references and generated imports. Install the exact archives in isolation. Require the documented calls without workspace paths, old names or build tools at runtime. Limit claims to demonstrated features. Edits: manifests, imports, package guides, migration and packaging. Publication and deployment each require separate approval.

## Conditional work

Neither proposal blocks installed calls. Only an explicit maintainer ruling activates its work.

- **Handwritten loaders.** A public callback contract would extend safe fallback beyond generated calls. If approved, expose [distinct sync and async exports](docs/boundary.md#handwritten-loader-callbacks). Reject bare, duplicate and foreign outcomes. Compare decisions with generated factories. Check both versions and zero loader entries on missing exports. Edits: `src/open.ts`, declarations, installed clients and package guide.
- **Wasm.** Use [memory and import constraints](docs/compatibility.md#wasm-bindings) to challenge the design. If approved, generate both directions for the batch. Exercise native alone, Wasm alone and both. Observe the export calling its host import. Grow memory during reentry and verify bytes. Deny imports before instantiation and trap after a write separately. Require no replay, correct ownership and no Wasm code in native-only builds. Edits: generator, Wasm adapter and installed batch client.
