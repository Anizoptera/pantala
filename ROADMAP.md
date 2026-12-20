# Roadmap

## Maintainer requirements

Follow the [HLD](HLD.md). Define each operation once so projects can delete their copies of loading, retry and cleanup rules.

- **Rust crate.** Fully replace `ts-rs`. Generate standalone declarations without a runtime dependency. Reuse the same Rust types when callers also need bindings.
- **TypeScript package.** Share runtime support for typed calls in both directions, including foreign libraries without Rust source. Generate callable bindings independently of standalone declarations. Cover `ffi-rs` and each host's full FFI, starting with Bun, then Node.js, then other runtimes.

Apply [caller guarantees](HLD.md#what-callers-get) and [decision rights](HLD.md#who-decides) to every delivery. Only the maintainer can change caller-visible behavior, risk or cost, or authorize final names, publication and deployment. [Conditional work](#conditional-work) needs separate approval.

## Derived work and dependencies

Build each [handoff](docs/boundary.md#who-decides-what) with the first installed call that needs it. Start from the caller's loss. Build only its part of the [operation model](docs/compatibility.md#proposed-operation-model). No separate framework phase.

### Independent starts

Run independent work in parallel. Apply [acceptance](#each-delivery) at first use. Build shared behavior once. Verify adoption and removal of local decisions per caller.

- **TypeScript.** Stop [unsafe retries](README.md#when-fallback-is-safe) first. Share generation across the [sync](#sync-installation) and [async](#independent-async-installation) callers. Neither installation blocks the other.
- **Rust.** Lead with [carrier values](#rust--derive-file-carrier-values-once). Exact copy and standalone declarations can start independently of each other and JS loaders. Whichever starts first includes [crate packaging](#crate-packaging). Either derive can introduce the optional macro dependency.
- **Foreign calls.** Start with a [directory read](#foreign-calls-and-callbacks) on Bun. Establish [required calls](#host-coverage) before generation. No Rust source or loader migration required.

### What depends on what

Session collection needs the accepting binding from sync submission. Either a receipt or a held byte reply can introduce [shared collection](#typescript--collect-held-replies). Deliver progress and cancellation with the first streaming caller.

Conversion and batch calls use the async bridge. Generate either independently. Only batch overflow needs collection there. Frame, selection and state updates can use existing writers independently.

Either a foreign library or a Rust producer can introduce [callbacks](#callbacks). Forward calls without callbacks can ship independently. Only the combined type check needs both declaration and binding generators.

### Host coverage

Before replacing a call, take its hosts, builds and modes from the [installed caller and launcher](docs/boundary.md#package-adoption). For new bindings start with the required calls from [upstream and host interfaces](docs/compatibility.md#proof-of-coverage), independently of generation. Drop a required host or export and its tests. The missing call must still surface. Full host parity never gates a loader repair.

## TypeScript — stop unsafe fallback in both installations

Replace local retry with [installed factories](#factory-migration). Preserve both existing exports. An alternate may recover a clean refusal. A startup write or failed cleanup must stop every enclosing retry.

### Factory migration

Apply the relevant steps inside each delivery. Fixed builds skip selection. Shared opens alone need waiter handling.

- **Generate the [factory](docs/boundary.md#opening-a-binding) for the failing call.** Reproduce the [installed retry](docs/measurements.md#construction-and-generated-bindings) with injected loaders. Link permitted constructors to prerequisites, outcomes and releases. Reject impossible paths and [forbidden disclosures](docs/boundary.md#release-exposure) before emission. Emit fixed choices directly. Edits: generator, factory inputs and caller tests.
- Compare old and new [outer retries](docs/boundary.md#verification) through next use. Inject the same error before acquisition and after a startup write. Count writes, attempts and original causes even on success. Vary refusal, absence and restoration. In real clients use two legacy routes only when every first-route failure permits retry.
- **Recheck admission after discovery.** On fixed and selectable builds revoke access during file resolution. Require zero forbidden constructors. Restore access and require the expected constructor. With a working alternate distinguish malformed discovery from verified absence of a route-specific file. Only the latter permits recovery. Edits: generated adapters and installed tests.
- **Own [handoff](docs/boundary.md#opening-a-binding) through promise resolution.** Pair each acquisition with its release before validation. Wrap the binding. Interrupt before and after ready. Require one transfer or safe release, no read of a throwing `then` and no fallback on cleanup failure. Publish before reporting. A throwing cause getter or reporter must preserve the binding and history. Edits: adapters, ownership and diagnostics.
- **Selectable factories.** Reuse route validation. Match one typed outcome to each [acquisition](docs/boundary.md#opening-a-binding). Reject bare, duplicate and foreign outcomes before transfer. Return ready, refused or failed with ordered causes, including repeats. Reach one refusal through two branches. Require one entry, then exhaust distinct alternatives including another factory on the same host. Edits: `src/open.ts`, private selector and installed tests.
- **Shared opens.** Separate [waiter choices](docs/boundary.md#execution-and-lifetime) from the pending acquisition. Run [withdrawal and replacement](docs/boundary.md#verification) in both arrival orders. Require no unauthorized fallback, one late release and unaffected independent opens. Edits: shared open and waiter tests.
- Publish [factories and support together](docs/boundary.md#package-adoption). Start replacement during a read. Whether the writer waits or switches directories, require the reader to finish on one generation and the next build after publication to use the replacement. Edits: factory writer and build integration.
- **Pack the [generator and private dependencies](docs/boundary.md#package-adoption) together.** Include fresh JS and declarations. Exclude removed modules and consumer inputs. Resolve every public subpath from an [unrelated installation](docs/measurements.md#construction-and-generated-bindings). Edits: generator, `tsconfig.build.json`, `package.json`, `scripts/pack-local.ts`.
- **Fixed sync production.** Without selector code or types installed, generate and type-check Bun FFI factories. Exercise each on the [production binary](docs/boundary.md#package-adoption) with alternatives absent. Interrupt handoff after acquisition. Require one safe release and preserve the failure decision for the parent. Omit development loaders. Keep product decisions in Rust. Start independently of selectable builds. Edits: production factory inputs, build and client.
- **Selectable builds.** Share one private selector per output tree. Remove it from the installation and require generation to fail without changing output. Restore it and check inference and recovery. Remove it from output and require dependent imports to fail before loader entry while fixed calls work. Edits: package, consumer build, factory inputs and installed client.
- Check [installed exposure](docs/boundary.md#release-exposure) including unused fallbacks. Detect a planted detail in JS, native and split across both. Preserve causes privately. Generate public errors and warnings from permitted labels and remedies. Require safe next actions on forced failure, exhaustion and recovery. Edits: release checks and diagnostics.
- **Stage each migration.** Automate import, callback and refusal test changes together. Stop before writing where rollback is uncertain. Regenerate and rebuild embedded clients. Repeat the original calls and all applicable recovery cases through the staged installation before switching. Old clients must still work with the new package. Edits: migration tool and affected clients.

### Sync installation

- [ ] **Development recovery.** Try Bun FFI then Node-API on Bun, Node-API then Node FFI on Node. Leave the alternate unloaded until needed. Mark the [shared open](docs/boundary.md#execution-and-lifetime) pending before dependency lookup. Reenter with a working alternate. Require zero nested opens. Reenter from a warning after publication and require reuse.
- [ ] **Sync cleanup.** Accept synchronous cleanup and reject visibly async callbacks. Bypass the type with [a widened callback](docs/measurements.md#loader-type-checks) and plain JS. Preserve a late rejection without fallback or a second release.
- [ ] **Metadata.** Reject promises. With a throwing reporter, keep [known and unknown keys](docs/measurements.md#runtime-permissions) distinct from unavailable metadata without another open. A stale common file must block both loaders. Restore freshness in a new process and require the expected answers.
- [ ] **Service factories.** Keep direct and selected calls working. Reuse the [shared host](docs/measurements.md#shared-dependencies) without sharing fresh owners. Refuse one factory cleanly and use another. Fail after native publication but before handoff. Require zero replacement constructors and check the next lookup.
- [ ] **Schema.** Replace the dependency callback with [shared observations](docs/boundary.md#opening-a-binding). Stop on malformed checks. Keep direct FFI after clean bridge refusal. Block both FFI paths after runtime denial. Fail cleanup after successful and failed reads and on first use. Preserve every cause. Require zero alternate opens or submissions after failed cleanup, even on cache hits.
- [ ] Keep [every handle owner](docs/boundary.md#handle-arguments) through shutdown. With identical schemas and keys, change only the owner of a stream's previous entry. Require recovery on shared state after refusal and zero submissions to unrelated tables.
- [ ] **Prepare by name on the [dispatch binding](docs/compatibility.md#foreign-calls).** Read the schema through that instance's bootstrap and resolve its actual exports, including target-specific macro exports. On reopen and fallback both ways, vary version, command and [reply codes](docs/measurements.md#construction-and-generated-bindings) separately. Require zero incompatible submissions. Verify the command received and distinguish failure from an empty catalog with identical bytes.
- [ ] **Admission.** Reserve the [pending call](docs/boundary.md#state-and-lifetime) before dispatch. Close before receipt. Require [no early release](docs/boundary.md#closing-with-work-in-flight) or replacement. Never retry cancellation, thrown invocation or invalid receipt.
  - Cancel or close a handle during conversion. Require zero operation entries. Revoke an owner after refusal. Require no reread or dispatch through that owner.
  - Fill shared byte and item limits separately across producers that fit alone. Skip known excess before conversion. Cancel while full. Recover capacity after interrupted conversion, refusal or last use.
  - [Expire one deadline](docs/boundary.md#verification) during admission or after acceptance. Require no start or cancellation with cleanup respectively. Retries keep the deadline.
- [ ] **Submission.** Replace the session retry loop with [installed policy](docs/boundary.md#when-another-attempt-is-safe). Trace the first catalog request. Recover in that call after clean refusal with an eligible alternate.
  - [ ] With clean rollback, throw from the warning after discovery and after callback setup separately. Require one [submission per request](docs/measurements.md#construction-and-generated-bindings) and no repeated setup on the next call.
- [ ] **Cancellation.** Retain cancellation across submission and forward it on acceptance to the original executor. Cancel before the receipt arrives. Require the [stop to reach the original work](docs/measurements.md#lifecycle-sources) while the read is still pending. Deliver a late stop after replacement and verify the replacement still works.
- [ ] **Settlement.** Replace the binding mid-call. Decode, cancel and release on the accepting owner. Reenter close and finish shutdown and the last use in both orders. After failed shutdown, require one release once the last access ends. If access remains uncertain, [isolate the resource](docs/boundary.md#closing-with-work-in-flight) and report it.
- [ ] **Worker lifetime.** Leave a [direct read](docs/measurements.md#session-handoff) as the worker's only work. Require delivery then natural exit. Separately terminate a worker holding a session. From a survivor verify the key works before death, expires afterwards and leaves its sibling usable.
- [ ] **Switch the loader, service factories, schema reader and submission loop together.** Run [one catalog read](docs/boundary.md#who-decides-what) across discovery on A, clean refusal, acceptance on B with different commands and reply codes, then replacement by C. Require B's command, answer or failure and release. C must receive no part of B's work. Verify the next call on C. Remove local fallback even inside constructors.

Edits: selection, tests, consumer dependencies, loaders, factories, caches, schema producer and reader, dynamic binding, first-use setup, session adapter, handle creation and native table registration.

### Independent async installation

- [ ] Replace the bridge's local retry and positional errors with the generated async factory and route history. Keep conversion and batches synchronous.
  - Without overrides prefer FFI on Bun and Node-API on Node and Deno. Remove the preferred file. Require both calls on the eligible alternate. Remove both and keep both causes. Restore access in-process and require the [preferred route](docs/measurements.md#binding-identity) on fresh open.
  - Match both methods' [actual dispatch](docs/boundary.md#verification) to the label on preferred, recovered and forced opens. Force unavailable FFI without opening the addon. Require zero entries after close.
  - Fail ABI validation. While cleanup waits, block fallback. On rejection keep both causes under one route and stop. Require an eligible alternate only after explicit clean refusal in automatic mode.

  Edits: factory inputs, tests, package files, bridge dependency, loader and installed clients. Keep native dependencies out of the public client.

## Crate packaging

- [ ] **Package with the first ready Rust caller** (carrier values, exact copy or declarations). Install the archives from an isolated local registry outside the workspace. Expose implemented features through one dependency. Add opt-in derive and export tools with their first uses. Require the default `no_std` core to build without host, parser or macro dependencies. Edits: Rust workspace, manifests and packaging.

## Rust — derive file carrier values once

- [ ] Derive ordered Rust values and TypeScript membership from the file carrier enum. Keep runtime values outside the [existing union's output tree](docs/compatibility.md#rust-to-typescript) while the old exporter owns it. Check type inclusion both ways. Omit a member from both TS outputs in a test and require detection against serialization. Check declaration order, renames, skipped variants and input-only aliases separately. Edits: installed derive, enum and type checks.
- [ ] Replace catalog and payload membership checks with the generated values. Decode each promised spelling through both callers. Reject unknowns, invalid fields and input-only aliases in producer output. Edits: both decoders and installed tests.

## Rust — copy a complete reply or write nothing

- [ ] Install [allocation-free exact copy](docs/boundary.md#validate-the-final-write) with the first ready writer. Prefer receipts because they exercise two outputs. Test without default features and build under `no_std`. Preserve legacy prefix writes.

- [ ] Replace the receipt writer's local validation and copies with one installed crate call for payload and cursor. Reject either bad length without changing either buffer. Copy the same receipt successfully. Verify empty success and separate release.
- [ ] Replace the batch writer's length check and copy with the installed crate. Refuse spare capacity without consuming the reply. Verify exact collection and discard from the issuing thread.
- [ ] Replace the exact-length check and copy in the ticket writer shared by text and logic with the installed crate. Refuse a stale ticket and a wrong length. Copy or discard the current reply without disturbing the other slot.

Edits: Rust crate, tests, each adopting writer and its manifest.

## Rust — replace `ts-rs` without changing the wire

- [ ] Replace `ts-rs` for commands and frames with the installed trait and derive. Exchange real messages in isolated and combined builds. Type-only imports must load no runtime code.
  - [ ] Implement manual and derived declarations using one [wire mapping](docs/compatibility.md#rust-to-typescript) per direction. Share variant handling with the carrier derive. Preserve explicit overrides and declared dependencies. Enable Serde support in a sibling crate and require the original output unchanged.
  - [ ] Build the [declaration graph](docs/compatibility.md#rust-to-typescript) from requested roots. An unrelated inline cycle must not block export. Request it and require its path before any write. Compile ordinary recursion and a generic whose argument grows at each reference. Check nested types and distinct concrete overrides.
  - [ ] Generate package imports and deterministic shared files. Replace banner checks with clean and incremental build comparisons. Rename a root, then remove shared references one at a time. Require obsolete generated output gone, surviving imports intact and unrelated files untouched. Compile independently required imports. Drop a required root from both outputs and require detection.
  - [ ] Publish the [declaration set](docs/compatibility.md#rust-to-typescript) with its ownership evidence. Reject conflicting writers before writing. Edit an obsolete file without changing its banner. Require the conflicting path and no changes to the declaration tree.

  Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), export settings, protocol exports, migration tooling and freshness checks.
- [ ] Implement the remaining [trait, attribute and integration mappings](docs/compatibility.md#rust-to-typescript) against published and source clients separately without `ts-rs`. Mix manual and derived types. Check each integration in both directions. Distinguish omitted, null, invalid and present fields. Check integers beyond JS precision against the mapping and original bytes. Require exact recovery wherever promised. Edits: Rust traits, derives and feature integrations.
- [ ] Route in-memory, manual and test-driven exports through the same graph with [the client's settings](docs/compatibility.md#rust-to-typescript). Vary environment and programmatic overrides independently. Compare declarations, paths, imports, formatting and failure behavior with the corresponding original client. Edits: Rust export API and compatibility clients.
- [ ] Replace each permitted client's `ts-rs` exports with the installed generator one connected set at a time. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: client dependencies, imports, generated files and build checks.

## Foreign calls and callbacks

- [ ] Package and load the matching binary with the first installed call per target ABI, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Exercise Node's executable-memory restrictions. Require every promised recovery. Edits: package targets and loaders.
- [ ] Bind libraries and the current process from headers, compiled exports and runtime declarations. Include linked symbols, function pointers and runtime C compilation on Bun. Read a directory with one-shot and prepared calls. Keep the first owned name across the next read while the library stays open. Check borrow expiry, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
- [ ] Generate or prepare [value conversions](docs/compatibility.md#foreign-calls) per binding and target ABI. Reuse preparation across calls, with separate argument storage under reentry. Check exact integers, narrow returns, wide text and aggregate layout at the callee. Edits: layouts, signature preparation and marshalling.
- [ ] Bind [memory operations](docs/compatibility.md#foreign-calls) to the allocation and its owner. Keep borrows live through worker and callback access. Check slice bounds, out parameters, copied values and live mutations separately. Verify allocator pairing and one release under reentry and close. Edits: memory owners and host adapters.
- [ ] Run each required host and `ffi-rs` operation without Rust source through the installed client. Include [callbacks](#callbacks) where required. Check callee effects and cleanup. Count only equivalent results toward parity. Report losses and refusals separately. Edits: foreign adapters and client calls.

## TypeScript — collect held replies

- [ ] Install the [private collector](docs/boundary.md#validate-the-final-write) with the first ready receipt, ticket or batch caller. Replace local cleanup decisions without changing the ABI. Interrupt allocation, copy and decoding. Check competing opens, both causes on cleanup failure and the next operation. Edits: TS reply handling, generator support and adopting adapters.
  - [ ] After a consuming copy, fail decoding and require zero discards. Where reuse can precede decoding, hold a new reply in the slot and require it intact. With a receipt, require one release even after successful copy, empty output or failed decoding. With unknown consumption, require no blind discard or reuse.
  - [ ] Compare direct writes and retained collection where equivalent. Inspect original storage before reuse. For repeated conversion passes, compare a fused write against separate validation and copying. Reject a partial write on a bad final field or any change to the caller's result, ownership or cancellation.

### Session collection after sync submission

- [ ] Once submission identifies the accepting binding, replace the session adapter's receipt loop with the [installed collector](docs/boundary.md#validate-the-final-write). Interrupt copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Release the reply and any unclaimed handle once. Preserve both failures if cleanup fails. Use a delivered handle after reply release. Edits: TS collector, session adapter and handle registration.
  - [ ] Interrupt [wake registration](docs/boundary.md#verification) and deliver duplicate and stale completions across slot reuse. Check which call received each reply and count releases per receipt. Fail the status read and require cleanup without replay.
  - [ ] Preserve the producer's [acknowledged pull](docs/boundary.md#delivery-and-observation) through the installed adapter. Lose the first reply after release. Inspect history and reject a foreign cursor without advancing either reader. Require replay, then acknowledge and receive the next distinct event. Edits: session adapter, cursor mapping and installed tests.
  - [ ] Interrupt a pull before and after the producer accepts the first cursor. Before acceptance recover the first event. After acceptance lose the second reply and repeat the accepted cursor. Require the second event again, then acknowledge it. Check retained end and failure separately. Count source reads to catch skipped or repeated work. Edits: pull and cancellation tests.

## Stream delivery

- [ ] **Stream progress through the installed binding.** Drain [bounded work](docs/boundary.md#closing-with-work-in-flight) on native wake. Deliver early results where promised. Publish ranges out of order. Never advance past a gap. Deliver every range on individual and burst wakes, even during disarm without a later event. Pause at capacity. Require cancellation, terminal status and [owner death cleanup](docs/boundary.md#who-cleans-up) while full. Edits: producer, wake and drain adapters.
- [ ] **Subscribe without a gap.** Join the initial revision and updates in one producer operation. [Publish during registration](docs/boundary.md#verification) and verify ordered delivery. Stall one reader past retention. Deny snapshot recovery and require no silent resumption. With permission, restore current state for both readers while preserving the ordered reader's gap. Reject an old cursor after producer replacement at the same position. Edits: producer, subscription and cursor handling.
- [ ] **Share completion without consuming it.** Detach one waiter, deliver to the other and wait again. Require one execution and the same settled outcome. Where a handle is exclusive, use it after reply release through its sole recipient. Withdraw that recipient before transfer and require one release with no transfer. Edits: completion owner and installed client.

## Both packages — generate calls that return bytes

- [ ] **Generate a typed call through both installed packages** with the first ready caller below. Extend [symbol generation](docs/boundary.md#generating-bindings) to derive the call, host tables and Rust checks from [one operation](docs/compatibility.md#proposed-operation-model).
  - [ ] Feed the installed generator from the producer's target build. Reuse the offline parser for explicit top-level C signatures only. Toggle a feature that replaces an export with a macro-generated one. Check both builds against the loaded symbols. Change a type's width behind the same name and require the [generated check](docs/boundary.md#generating-bindings) to reject the stale signature before use. Edits: producer exports, Rust checks and generator input.
  - Where copy protocols meet, reject unconditional release after decoding. Require release only for the receipt, even on decode failure.
  - [ ] At each adoption check [keys and mappings](docs/compatibility.md#foreign-calls), sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles. Use [shared collection](#typescript--collect-held-replies) only for held replies. Leave only input and the requested action at the call site. Delete local status decoding, length conversions and cleanup decisions.

- [ ] **Convert one identifier.** Generate the [direct conversion](docs/boundary.md#synchronous-utf-8-replies) without a collector. Compare the returned string and invalid input behavior across transports. Reject an object without reading its length or coercing it. On an oversized reported write require failure with zero batch collection or discard. Edits: bridge conversion, generated binding and installed client.
- [ ] **Evaluate a batch.** Share opening across selectable routes. Keep [one state owner across batches](docs/boundary.md#handle-arguments). Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). While the exact writer holds a reply, submit through a separately built client on the same thread and table, including legacy and alternate transports. Require busy without execution, copy or discard by the competitor. Preserve uncertainty on legacy failure. Deliver the original bytes once and check the next mutation.
- [ ] **Read or render a frame.** Keep both calls direct. Compare a local read where the owner can prove [snapshot identity](docs/boundary.md#how-a-call-chooses-its-path). Resize before presentation. A read must keep the previous cells and dimensions. Render once, change the view during overflow and collect the original bytes without repainting. After the next presentation require the new cells and dimensions.
- [ ] **Read selected text.** Share the text ticket collector with frame reads whichever ships first. Grow the unselected frame while keeping the selection fixed. Require no frame transfer or repaint. Replace the selection with equally long text during overflow. Return the original once, then the replacement. Distinguish empty text from a failed read even when the diagnostic fails.
- [ ] **Apply a state update.** Separate logic and text tickets. Preserve [references and caller fields](docs/boundary.md#verification). Merge equal writes through aliases. Reject conflicts, invalid bytes and blocked changes without partial writes. Exclude [unsafe setters](docs/boundary.md#synchronous-utf-8-replies) before dispatch. Check the next update advances once.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, TS reply handling, adapters, bindings and state writeback.

## Batch calls — adapt within the release limits

Per-call selection and reduced exposure can ship independently after the installed batch call. Neither needs frame generation.

- [ ] **Prepare alternatives in an installed client that delegates batch selection.** A forced route must skip alternate setup. During async open bind the [required calls](docs/boundary.md#binding-and-execution) and establish [table identity](docs/boundary.md#handle-arguments) before allowing switches. Fail the second acquisition after the first succeeds. Clean refusal keeps a sufficient first route. On failure unwind both attempts without publishing a client. Edits: generated client, delegated loader and close.
- [ ] **Select on each delegated batch.** On one open with both routes to the same table, revoke and restore access to the preferred route. Require synchronous delivery on the eligible route without reopening. Reverse and restore a live priority separately where supported. Close and check each release.
  - [ ] [Rank only delegated choices](docs/boundary.md#verification). Switch where measured input or resource costs reverse the ranking. Keep a consistent winner. Test loss of a prerequisite separately.
  - [ ] With separate tables, require [one sequence across calls](docs/measurements.md#binding-identity) even without handle arguments. Stop if neither route reaches the original state.
  - [ ] Compare startup, retained memory, dispatch, recovery and [work through close](docs/measurements.md#avoidable-work) with forced calls. Omit unused routes from single-path builds. Edits: generator and binding adapters.
- [ ] Offer a narrower native interface for the same installed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on. Reject builds where another operation or fallback exposes a withheld detail. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Callbacks

- [ ] Deliver [native calls to JS](docs/boundary.md#native-calls-to-js) through the first installed callback client. Exercise direct and worker calls. Under reentry, verify notification delivery and the answer consumed by native code separately. Reject a route that would block its own reply. Edits: callback registration, worker dispatch and completion.
  - [ ] Close from JS during registration and return. Fail registration after publication. Cancel with an invocation active. Require no unload until native entry has stopped, calls have returned and borrowed results are released. Check independent registrations still work.
  - [ ] Contrast a valid zero with a throw and an invalid return. Require the producer's failure response or refusal before dispatch if none exists. Preserve the cause. Never substitute success.

## Both packages — call JS from Rust

- [ ] Generate a typed call that Rust initiates and consume its JS result in Rust. Use a Rust type with a field skipped only on serialization. Repeat with JS as caller. Check inferred arguments and results against [actual Rust reads and writes](docs/compatibility.md#proposed-operation-model). A notification cannot prove a return value. Edits: operation generator, callback adapters and installed client.
- [ ] Register [pending requests](docs/boundary.md#native-calls-to-js) before posting to JS. At shared byte and item limits cancel one request. Require cleanup without queue space, no early capacity reuse and delivery to the other request. After slot reuse a stale reply must never settle its successor. Check owner death separately. Edits: request ownership, dispatch and completion.
- [ ] Share the callback's Rust type across declarations and bindings. Generate each alone and both together in clean builds. Rename the field skipped on serialization in Rust alone. Require the new name only where the field crosses the wire. Neither standalone build may require the other output. Edits: declaration references and generated signatures.

## Each delivery

Apply only relevant rows, through the [ordinary caller](docs/boundary.md#verification). Reuse the same evidence across tasks.

| Applies to | Implementation and evidence for each affected caller |
|---|---|
| Generated calls | Build [reachable steps and live claims](docs/compatibility.md#proposed-operation-model) per target. Reject mismatched targets, missing or conflicting result rules, invalid transfers, missing releases and wrong collectors before emission. Unknown runtime status stops replay. Derive validation, conversion and dispatch. Remove duplicate decisions about sizes, hosts and cleanup. |
| Nested recovery | Reject a retry cycle even with a bounded exit if another branch resets its budget. Accept bounded continuation on acknowledged progress. |
| Selection | Bind stable facts once. Pair a preferred transport with incompatible delivery. Choose a [viable path](docs/boundary.md#how-a-call-chooses-its-path) or refuse before consuming input. For multi-cost ranking, withdraw and restore C in the [three-way example](docs/boundary.md#binding-and-execution). Require B, A, B. |
| Execution | Offload or split blocking work where delivery permits. Charge conversion, queues, retries and callbacks to the job's limits. Reserve recovery within them. Cancel under load. Require executor stop where promised and no capacity reuse before last access. |
| Breaking changes | Resolve aliases and derived types through the compiler. Automate connected changes together. Report unresolved uses by location without editing the client. A second successful run changes nothing. |
| [Package adoption](docs/boundary.md#package-adoption) | Run independent clients in parallel outside the checkout against one archive per input set. Disable the shared path. Identify stale copies and decisions removed. Check both upgrade orders at build and runtime as applicable. Keep old bundles as controls. Reject incompatible pairs before effects. |
| Generated files | [Interrupt publication](docs/boundary.md#package-adoption) after staging and between writes. Require byte-exact rollback and a working old client. Retry and check new imports, support and deletions. Race rollback with an edit and require both versions and the conflicting path. |
| Typed calls | Run [installed TS and JS clients](docs/compatibility.md#proof-of-coverage) including incompatible combinations and expired owners. Consume inferred results without casts, unchecked `any` or accidental [`never`](docs/measurements.md#foreign-declaration-checks). Change one mapping and check both types and callee. |
| Wire compatibility | [Cross old and new endpoints](docs/compatibility.md#proof-of-coverage). Detect silent defaulting even when both new endpoints agree. |
| Recovery | Withdraw permission before discovery and between attempts. Require zero further probes, opens or ordinary submissions on that route. Finish owed cleanup. Contrast one denied route with cancellation of the whole call. |
| [Caller outcome](docs/boundary.md#what-callers-see) | Fail required cleanup after valid output and after failed delivery. Check usable results, effect, uncertainty, causes and safe next action separately. Require no replay. Fail a later close separately and require the delivered result to stand. |
| Delivery | Check [loss on the typed answer](docs/boundary.md#how-a-call-chooses-its-path) without warnings. Preserve it through first-choice success, exact copy and cleanup. Equivalent recovery adds none. Independent answers inherit none. |
| Failure containment | Contain JS throws and Rust unwinds at call and callback entries. Capture native errors on the calling thread before conversion or release. Make cleanup set a different error. Check the original cause, state, release and next call on direct and worker paths. |
| Process isolation | Where survival requires [isolation](docs/boundary.md#when-another-attempt-is-safe), exclude in-process routes and arguments requiring local addresses. Kill the child after a write. Require caller survival and no replay without reconciliation. |
| Optimization | First try eliminating the crossing or narrowing the transfer. Compare borrowing, transfer and copying. Fuse steps only with ordering, cancellation, effects and lifetimes intact. Require [measured benefit through cleanup](docs/measurements.md#avoidable-work) against the incumbent and equivalent smaller answers. |
| Bindings | Keep fixed calls direct and omit unused host code. Check [exposure](docs/measurements.md#release-exposure) even on fallback. Under bursts compare first useful output, tail latency, [loop stalls](docs/boundary.md#execution-and-lifetime), retained memory, cancellation and release. |

## Conditional work

1. **Public loaders.** Proposed HLD addition — Let handwritten sync and async loaders use the same safe fallback as generated calls. The [existing helpers](docs/boundary.md#opening-a-binding) cannot distinguish clean refusal from failure after a write. Direct access adds a public callback contract.
2. **Wasm.** Proposed HLD addition — Support optional WebAssembly bindings in both directions without adding code to native-only clients. This adds a supported target and its [memory and import obligations](docs/compatibility.md#wasm-bindings). Until ruled, use Wasm only to challenge the shared design.

- [ ] **Only if 1 is approved**, expose the shared selector through [distinct sync and async exports](docs/boundary.md#opening-a-binding). Exercise handwritten loaders against both package versions. Require the same decisions as the generated factories and zero entries on missing exports. Edits: `src/open.ts`, declarations, installed clients and package guide.

- [ ] **Only if 2 is approved**, generate [Wasm exports and host imports](docs/compatibility.md#wasm-bindings) from the batch operation. Exercise native alone, Wasm alone and both. Observe the export calling its host import. Grow memory during reentry and verify the returned bytes. Deny imports before instantiation and trap after a write separately. Require no replay, correct ownership and no Wasm code in the native-only build. Edits: generator, Wasm adapter and installed batch client.
