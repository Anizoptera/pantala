# Roadmap

## Maintainer requirements

[HLD](HLD.md) alone defines what callers get. Define each operation once so projects can delete their copies of loading, retry and cleanup rules.

- **Rust crate.** Fully replace `ts-rs`. Generate standalone declarations without a runtime dependency. Reuse the same Rust types when callers also need bindings.
- **TypeScript package.** Share runtime support for typed calls in both directions, including foreign libraries without Rust source. Generate callable bindings independently of standalone declarations. Cover `ffi-rs` and each host's full FFI, starting with Bun, then Node.js, then other runtimes.

Give callers one typed operation per job. Ask only for facts the library cannot derive. Prevent invalid calls through types where possible. Errors must say what took effect, what remains uncertain and what is safe next. Keep the loop responsive, show useful progress early and allow cancellation. Never claim completion early, replay uncertain work or risk user data. Release safely even when callers disappear.

Applications set permissions, effects and acceptable losses. Producers define outcomes and ownership. The runtime supplies capabilities. The library automatically combines permitted capabilities for the richest behavior each input and available resources allow. Preserve guarantees, report losses and own recovery through release. Share rules even for a single caller's variant.

Keep consumer TypeScript simple and direct calls direct. Optimize each call by default, from startup through cleanup and retained memory. Aim for 10×–100× by removing crossings, conversions and repeated work. Minimize what JS and the binary reveal together, including on fallback. Only consumers may spend more for less exposure. In-process native code cannot promise secrecy.

Preserve wire compatibility. Hide incidental details, honor observable behavior and automate breaking migrations. [Prioritize truth, limiting harm, keeping promises, ease and breadth in that order](HLD.md#who-decides). Judge the API by capability per caller effort. Only the maintainer can change caller-visible behavior, risk or cost, or authorize final names, publication and deployment.

## Needs a ruling

1. **Public loaders.** Proposed HLD addition — Let handwritten sync and async loaders use the same safe fallback as generated calls. The [existing helpers](docs/boundary.md#opening-a-binding) cannot distinguish clean refusal from failure after a write. Direct access adds a public callback contract.
2. **Wasm.** Proposed HLD addition — Support optional WebAssembly bindings in both directions without adding code to native-only clients. This adds a supported target and its [memory and import obligations](docs/compatibility.md#wasm-bindings). Until ruled, use Wasm only to challenge the shared design.

## Derived work and dependencies

| Decision | Data carried to the next step |
|---|---|
| [Generation](docs/compatibility.md#proposed-operation-model) | Index requested Rust definitions by type, direction and specialization within one configuration. Keep generic arguments on references. Link wire types to signatures, mappings and producer outcomes only for requested calls. Emit fixed decisions directly. Foreign calls need no Rust source. |
| [Open](docs/boundary.md#state-and-lifetime) | The library tracks remaining choices per caller across nested opens. Share only compatible acquisitions and current observations. Each open records its attempts. Bind instance-specific codes, decoder and cleanup together. Keep each table's owner across calls, even without handle arguments. |
| [Dispatch](docs/boundary.md#when-another-attempt-is-safe) | Check all owners and permissions before ranking. Keep direct calls local. For work that outlives dispatch, reserve one pending call across attempts. Match each receipt to its submission and track effects, delivery, transfer and release separately. |
| [Delivery](docs/boundary.md#delivery-and-observation) | Keep the acknowledged position and pending event at the producer. A temporary reply owns neither. Separate a repeatable completion from any exclusive handle and its release obligation. |
| [Job control](docs/boundary.md#who-decides-what) | Reuse the enclosing runtime's cancellation and capacity controls where they reach the executor. Report call outcomes to it. A binding cannot declare the whole job complete. |

### Independent starts

Neither proposal gates these deliveries. Run ready work in parallel. Each delivery includes its [implementation and acceptance requirements](#each-delivery) from the first affected call.

- **TypeScript.** Stop [unsafe retries](README.md#when-fallback-is-safe) first. A second open can repeat a write. Start both caller paths independently. Share the generator and private support. Switch each installation only with its affected calls working through first use.
- **Rust.** Lead with [carrier values](#rust--derive-file-carrier-values-once). Exact copy and standalone declarations can start independently of each other and JS loaders. Whichever starts first includes [crate packaging](#crate-packaging). Either derive can introduce the optional macro dependency.
- **Host bindings.** Establish [required calls per host](#host-coverage) before generating its bindings, starting with Bun. Foreign clients need neither Rust declarations nor a completed migration of unrelated callers.

### What depends on what

Session collection needs the accepting binding from sync submission. Either a receipt or a held byte reply can introduce [shared collection](#typescript--collect-held-replies). Deliver progress and cancellation with the first streaming caller. Batch needs the async bridge. Frame, selection and state updates can use existing writers independently.

Either a foreign library or a Rust producer can introduce [callbacks](#callbacks). Forward calls without callbacks can ship independently. Only the combined type check needs both declaration and binding generators.

## TypeScript — stop unsafe fallback in both installations

- [ ] **Stop unsafe retries in sync metadata, service construction, schema and first catalog reads, and in the independent async conversion and batch bridge.** Start with either ready installation. Replace its local retry decisions with installed generated factories. Recover on clean refusal with an eligible alternate. Stop after a startup write or failed cleanup. Close each installation separately. Preserve both existing exports. Edits: shared generator, private selector and both installations below.
  - [ ] Trace each [installed call](docs/boundary.md#package-adoption) separately through first effect, outer retry and next use. Vary availability, refusal and restoration. Separate [injected faults](docs/boundary.md#verification) from observed effects. Use two legacy routes only if every first-route failure is safe. Edits: caller tests.
  - [ ] Build each [factory](docs/boundary.md#opening-a-binding) from permitted constructors, shared prerequisites and release actions. Apply [exposure limits](docs/boundary.md#release-exposure) to routes and metadata before emission. Reject impossible combinations and unconditional [recovery cycles](docs/compatibility.md#proposed-operation-model). Emit direct calls for fixed choices. Edits: generator and factory inputs.
  - [ ] Keep acquisitions pending through handoff. Wrap bindings before promise resolution. Transfer or release each once. Publish the outcome before reporting. Generate public diagnostics from permitted labels and remedies. A throwing cause getter or reporter must leave the binding and history intact. Edits: factory adapters, ownership and diagnostics.
  - [ ] Publish [factories and support together](docs/boundary.md#package-adoption). Start replacement during a read. Whether the writer waits or switches directories, require the reader to finish on one generation and the next build after publication to use the replacement. Edits: factory writer and build integration.
  - [ ] **Pack the [generator](docs/boundary.md#package-adoption) for each ready build.** Include fresh JS, declarations and their dependencies. Exclude removed modules and consumer inputs. Resolve every public subpath from an [unrelated installation](docs/measurements.md#construction-and-generated-bindings). Edits: generator, `tsconfig.build.json`, `package.json`, `scripts/pack-local.ts`.
  - [ ] **Fixed sync production.** Without selector code or types installed, generate and type-check Bun FFI factories. Exercise each on the [production binary](docs/boundary.md#package-adoption) with alternatives absent. Omit development loaders. Keep product decisions in Rust. This starts independently of selectable builds. Edits: production factory inputs, build and client.
  - [ ] **Selectable factories only.** Implement one private [selector](docs/boundary.md#opening-a-binding) alongside fixed builds. Reuse route validation. Match one typed outcome token to each attempt. Return ready, refused or failed to the parent. Retry only on explicit clean refusal. Preserve ordered steps and original causes, including repeated references. Edits: `src/open.ts`, private selector and loader tests.
  - [ ] **Pack private selector support with selectable builds.** Generate typed factories sharing one selector per output tree without exporting it. Remove it from a disposable installation. Dependent generation must fail without changing working output. Restore it and check inference and recovery. Remove it from generated output and require dependent imports to fail before loader entry while fixed calls still work. Edits: package, consumer build, factory inputs and installed client.
  - [ ] **Recheck admission after discovery.** On fixed and selectable builds revoke access during file resolution. Require zero forbidden constructors. Restore access and require the expected constructor. With a working alternate distinguish malformed discovery from verified absence of a route-specific file. Only the latter permits recovery. Edits: generated adapters and installed tests.
  - [ ] **Stage each migration.** Automate import, callback and refusal test changes together. Stop before writing where rollback is uncertain. Regenerate and rebuild embedded clients. Repeat the original calls and applicable selector cases below through the staged installation before switching. Old clients must still work with the new package. Edits: migration tool and affected clients.
  - [ ] Reach the same refusing factory through two branches of the installed client. Require one entry across both, then exhaust the distinct alternatives. A different eligible factory on the same host must still run.
  - [ ] Pass the same error before acquisition and after a [startup write](docs/measurements.md#wasm-ownership-and-initialization). Only explicit clean refusal allows the outer loader to retry. Check [attempts and original causes](docs/boundary.md#verification) even when the answer matches.
  - [ ] Keep each acquisition with its release action before checking it. Interrupt [handoff](docs/boundary.md#opening-a-binding) before and after the adapter reports ready. Reject bare, duplicate and foreign outcomes. Require zero reads of a binding's throwing `then` getter. Release unclaimed acquisitions once. Failed cleanup stops fallback.
  - [ ] Where opens are shared, [interrupt handoff](docs/boundary.md#verification) by cancellation and permission loss separately. Keep the other waiter usable. With no authorized owner left, require no fallback and one release of a late acquisition. Finish a replaced open last and require reuse of its replacement. Keep independent opens separate.
  - [ ] Where opens are shared, resume each [waiter](docs/boundary.md#execution-and-lifetime) from its own remaining choices. Remove the only caller allowed to retry before clean refusal. Without independent authority require zero alternate probes. Keep that caller and require recovery for it alone in either arrival order. Edits: shared open and waiter tests.
  - [ ] Check [installed exposure](docs/boundary.md#release-exposure) including unused fallbacks. Detect a planted detail in JS alone, native alone and split across both. Keep original causes in the trusted loader client. Inspect public errors and warnings on forced failure, exhaustion and recovery. Require a safe next action without revealing the private cause. Edits: release checks and diagnostics.

### Sync installation

- [ ] **Development recovery.** Try Bun FFI then Node-API on Bun, Node-API then Node FFI on Node. Leave the alternate unloaded until needed. Mark the [shared open](docs/boundary.md#execution-and-lifetime) pending before dependency lookup. Reenter with a working alternate. Require zero nested opens. Reenter from a warning after publication and require reuse.
- [ ] **Sync cleanup.** Accept synchronous cleanup and reject visibly async callbacks. Bypass the type with [a widened callback](docs/measurements.md#loader-type-checks) and plain JS. Preserve a late rejection without fallback or a second release.
- [ ] **Metadata.** Reject promises. With a throwing reporter, keep [known and unknown keys](docs/measurements.md#runtime-permissions) distinct from unavailable metadata without another open. A stale common file must block both loaders. Restore freshness in a new process and require the expected answers.
- [ ] **Service factories.** Keep direct and selected calls working. Reuse the [shared host](docs/measurements.md#shared-dependencies) without sharing fresh owners. Refuse one factory cleanly and use another. Fail after native publication but before handoff. Require zero replacement constructors and check the next lookup.
- [ ] **Schema.** Replace the dependency callback with [shared observations](docs/boundary.md#opening-a-binding). Stop on malformed checks. Keep direct FFI after clean bridge refusal. Block both FFI paths after runtime denial. Fail cleanup after successful and failed reads and on first use. Preserve every cause. Require zero alternate opens or submissions after failed cleanup, even on cache hits.
- [ ] Keep [every handle owner](docs/boundary.md#handle-arguments) through shutdown. With identical schemas and keys, change only the owner of a stream's previous entry. Require recovery on shared state after refusal and zero submissions to unrelated tables.
- [ ] **Prepare by name on the [dispatch binding](docs/compatibility.md#foreign-calls).** Read the schema through that instance's bootstrap and resolve its actual exports, including target-specific macro exports. On reopen and fallback both ways, vary version, command and [reply codes](docs/measurements.md#construction-and-generated-bindings) separately. Require zero incompatible submissions. Verify the command received and distinguish failure from an empty catalog with identical bytes.
- [ ] **Admission.** Reserve the [pending call](docs/boundary.md#state-and-lifetime) before dispatch. Close between submission and receipt. Require zero replacement attempts and [no early release](docs/boundary.md#closing-with-work-in-flight). Never retry cancellation, thrown invocation or invalid receipt.
  - [ ] Cancel during argument conversion and close a handle there in a separate run. Require zero entries into the requested operation. After clean refusal, revoke an input owner before retry. Require no reread of the input or dispatch through the revoked owner.
  - [ ] Fill shared byte and item limits separately across producers that each fit alone. Require no conversion for a known excess, no excess starts and cancellation while full. Recover capacity after interrupted conversion, refusal or last use.
  - [ ] [Expire the deadline](docs/boundary.md#verification) during admission and after acceptance separately. Require no start in the first case and cancellation with cleanup in the second. A retry must never restart the clock.
- [ ] **Submission.** Replace the session retry loop with [installed policy](docs/boundary.md#when-another-attempt-is-safe). Trace the first catalog request. Recover in that call after clean refusal with an eligible alternate.
  - [ ] With clean rollback, throw from the warning after discovery and after callback setup separately. Require one [submission per request](docs/measurements.md#construction-and-generated-bindings) and no repeated setup on the next call.
- [ ] **Cancellation.** Retain cancellation across submission and forward it on acceptance to the original executor. Cancel before the receipt arrives. Require the [stop to reach the original work](docs/measurements.md#lifecycle-sources) while the read is still pending. Deliver a late stop after replacement and verify the replacement still works.
- [ ] **Settlement.** Replace the binding mid-call. Decode, cancel and release on the accepting owner. Reenter close and finish shutdown and the last use in both orders. After failed shutdown, require one release once the last access ends. If access remains uncertain, [isolate the resource](docs/boundary.md#closing-with-work-in-flight) and report it.
- [ ] **Worker lifetime.** Leave a [direct read](docs/measurements.md#session-handoff) as the worker's only work. Require delivery then natural exit. Separately terminate a worker holding a session. From a survivor verify the key works before death, expires afterwards and leaves its sibling usable.
- [ ] **Switch the sync installation together.** Replace the loader, service factories, schema reader and submission loop in one compatible build. Exercise the first catalog read through settlement and the next call. Reject any remaining local fallback decision, including one hidden inside a constructor.

Edits: selection, tests, consumer dependencies, loaders, factories, caches, schema producer and reader, dynamic binding, first-use setup, session adapter, handle creation and native table registration.

### Independent async installation

- [ ] Migrate the development bridge to its generated async factory. Preserve automatic preference for FFI on Bun and Node-API on Node, fixed routes and synchronous conversion and batch calls. Replace positional error labels and local retry with the library's decision and route history.
  - [ ] **Preserve the bridge's transport label.** Check the [actual dispatch](docs/boundary.md#verification) on conversion and batch calls after preferred and recovered opens. Keep fixed clients on their advertised transport. Edits: bridge and installed clients.
  - [ ] Fail ABI validation. Hold async cleanup pending and require zero alternate opens. After verified clean refusal require the compatible alternate in automatic mode only. Reject cleanup and require both causes under one route and no second open. A successful close alone cannot rule out startup effects.
  - [ ] After clean refusal, convert through the alternate. Restore access in the same process and require the [preferred route](docs/measurements.md#binding-identity) on a fresh open. With neither file available preserve both causes.

  Edits: generated factory inputs, tests, package files, development bridge dependency and loader. Keep native dependencies out of the public client.

## Crate packaging

- [ ] **Package with the first ready Rust caller** (carrier values, exact copy or declarations). Install the archives from an isolated local registry outside the workspace. Expose implemented features through one dependency. Add opt-in derive and export tools with their first uses. Require the default `no_std` core to build without host, parser or macro dependencies. Edits: Rust workspace, manifests and packaging.

## Rust — derive file carrier values once

- [ ] Derive ordered Rust values and TypeScript membership from the file carrier enum. Keep runtime values outside the [existing union's output tree](docs/compatibility.md#rust-to-typescript) while the old exporter owns it. Check type inclusion both ways. Omit a member from both TS outputs in a test and require detection against serialization. Check declaration order, renames, skipped variants and input-only aliases separately. Edits: installed derive, enum and type checks.
- [ ] Replace catalog and payload membership checks with the generated values. Decode each promised spelling through both callers. Reject unknowns, invalid fields and input-only aliases in producer output. Edits: both decoders and installed tests.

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

- [ ] **Stream progress through the installed binding.** Bound the queue and drain it on native wake. Deliver the first usable result before completion where promised. Pause the reader at capacity. Require cancellation while full and [cleanup on owner death](docs/boundary.md#who-cleans-up). Compare burst and individual wakes. Deliver every promised range, including publication during disarm without a later event. Edits: stream producer, wake and drain adapters.
- [ ] **Subscribe without a gap.** Join the initial revision and updates in one producer operation. [Publish during registration](docs/boundary.md#verification) and verify ordered delivery. Stall one reader past retention. Deny snapshot recovery and require no silent resumption. With permission, restore current state for both readers while preserving the ordered reader's gap. Reject an old cursor after producer replacement at the same position. Edits: producer, subscription and cursor handling.
- [ ] **Share completion without consuming it.** Detach one waiter, deliver to the other and wait again. Require one execution and the same settled outcome. Where a handle is exclusive, use it after reply release through its sole recipient. Withdraw that recipient before transfer and require one release with no transfer. Edits: completion owner and installed client.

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

## Both packages — generate calls that return bytes

- [ ] **Generate a typed call through both installed packages** with the first ready caller below. Extend [symbol generation](docs/boundary.md#generating-bindings) to derive the call, host tables and Rust checks from [one operation](docs/compatibility.md#proposed-operation-model). Before emission reject conflicting result rules, missing releases and collectors on the wrong owner. An unknown runtime status must stop replay.
  - [ ] Feed the installed generator from the producer's target build. Reuse the offline parser for explicit top-level C signatures only. Toggle a feature that replaces an export with a macro-generated one. Check both builds against the loaded symbols and reject stale signatures before use. Edits: producer exports, Rust checks and generator input.
  - [ ] Apply the [cycle check](docs/compatibility.md#proposed-operation-model) to generated operation steps. Reject a retry that resets its own budget. Preserve bounded continuation after acknowledged progress.
  - [ ] At each adoption check [keys and mappings](docs/compatibility.md#foreign-calls), sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles. Use [shared collection](#typescript--collect-held-replies) only for held replies. Leave only input and the requested action at the call site. Delete local status decoding, length conversions and cleanup decisions.

- [ ] **Evaluate a batch.** Share opening across selectable routes. Keep [one state owner across batches](docs/boundary.md#handle-arguments). Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). While the exact writer holds a reply, submit through a separately built client on the same thread and table, including legacy and alternate transports. Require busy without execution, copy or discard by the competitor. Preserve uncertainty on legacy failure. Deliver the original bytes once and check the next mutation.
- [ ] **Read or render a frame.** Keep both calls direct. Compare a local read where the owner can prove [snapshot identity](docs/boundary.md#how-a-call-chooses-its-path). Resize before presentation. A read must keep the previous cells and dimensions. Render once, change the view during overflow and collect the original bytes without repainting. After the next presentation require the new cells and dimensions.
- [ ] **Read selected text.** Share the text ticket collector with frame reads whichever ships first. Grow the unselected frame while keeping the selection fixed. Require no frame transfer or repaint. Replace the selection with equally long text during overflow. Return the original once, then the replacement. Distinguish empty text from a failed read even when the diagnostic fails.
- [ ] **Apply a state update.** Collect the logic ticket separately from text. Preserve [held references and caller fields](docs/boundary.md#verification). Refuse invalid bytes or a blocked change without partial writes. Check the next update advances once.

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

## Foreign calls and callbacks

- [ ] Package and load the matching binary with the first installed call per target ABI, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Exercise Node's executable-memory restrictions. Require every promised recovery. Edits: package targets and loaders.
- [ ] Bind libraries and the current process from headers, compiled exports and runtime declarations. Include linked symbols, function pointers and runtime C compilation on Bun. Read a directory with one-shot and prepared calls. Keep the first owned name across the next read while the library stays open. Check borrow expiry, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
- [ ] Generate or prepare [value conversions](docs/compatibility.md#foreign-calls) per binding and target ABI. Reuse preparation across calls, with separate argument storage under reentry. Check exact integers, narrow returns, wide text and aggregate layout at the callee. Edits: layouts, signature preparation and marshalling.
- [ ] Bind [memory operations](docs/compatibility.md#foreign-calls) to the allocation and its owner. Keep borrows live through worker and callback access. Check slice bounds, out parameters, copied values and live mutations separately. Verify allocator pairing and one release under reentry and close. Edits: memory owners and host adapters.
- [ ] Run each required host and `ffi-rs` operation without Rust source through the installed client, including direct and worker callbacks. Check the callee's effects and cleanup. Count only equivalent results toward parity. Report permitted losses and refusals separately. Edits: foreign adapters and client calls.

## Both packages — call JS from Rust

- [ ] Generate a typed call that Rust initiates and consume its JS result in Rust. Use a Rust type with a field skipped only on serialization. Repeat with JS as caller. Check inferred arguments and results against [actual Rust reads and writes](docs/compatibility.md#proposed-operation-model). A notification cannot prove a return value. Edits: operation generator, callback adapters and installed client.
- [ ] Match [asynchronous Rust requests to JS](docs/boundary.md#native-calls-to-js) with their replies. Share byte and item limits across requests. At capacity, cancel one and deliver its late reply. Require cleanup without waiting for queue space, no early capacity reuse and delivery to the other request. Check owner death separately. Edits: request ownership, dispatch and completion.
- [ ] Share the callback's Rust type across declarations and bindings. Generate each alone and both together in clean builds. Rename the field skipped on serialization in Rust alone. Require the new name only where the field crosses the wire. Neither standalone build may require the other output. Edits: declaration references and generated signatures.

## Each delivery

### Implementation and acceptance

| Applies to | Implementation and evidence for each affected caller |
|---|---|
| Generated operations | Generate validation, conversion and dispatch from [one definition](docs/compatibility.md#proposed-operation-model). Delete repeated sizes, host choices and release decisions. Reject mismatched targets before writing. |
| Selection | Emit fixed calls directly. Bind stable facts once. Rank [eligible combinations](docs/boundary.md#how-a-call-chooses-its-path) where input or capacity matters. Pair the preferred transport with an incompatible delivery mode. Require a compatible combination or refusal before consuming input. |
| Execution | Offload or split blocking work where delivery permits. Charge conversion, queues, retries and callbacks to the job's limits. Reserve recovery within them. Cancel under load. Require executor stop where promised and no capacity reuse before last access. |
| Breaking changes | Resolve aliases and derived types through the compiler. Automate connected changes together. Report unresolved uses by location without editing the client. A second successful run changes nothing. |
| [Package adoption](docs/boundary.md#package-adoption) | Start from independently required client calls, roots and effects before generation. Run [installed clients](docs/compatibility.md#proof-of-coverage) outside the checkout in parallel against one archive per build input set. Disable the shared path to expose stale copies. Identify what ran and which caller decisions disappeared. Test both upgrade orders at build time for generated code and at runtime for external imports. Keep old bundles as controls. Compatible pairs work. Incompatible pairs fail before effects. |
| Generated files | [Interrupt replacement](docs/boundary.md#package-adoption) after staging and between fixed-path writes. Require the previous set byte for byte after rollback. Compile the old client and run it where callable. Retry and check new imports, support and obsolete files together. Separately edit a replaced file before rollback. Require conflict reporting and preservation of both versions. |
| Typed calls | Consume inferred results without casts. Exclude accidental [`never`](docs/measurements.md#foreign-declaration-checks) and unchecked `any`. Reject wrong arity, types and incompatible combinations at compile time where expressible. Repeat malformed JS inputs and known owner mismatches with zero native entries. For expiry visible only to the producer, check rejection before resource use and continued access to a live sibling. Change one mapping and verify both checks and the callee agree. |
| Wire compatibility | [Cross old and new readers and writers](docs/compatibility.md#proof-of-coverage) for existing protocols. Where fields can default silently, require detection of a lost nondefault value even when both new endpoints agree. |
| Recovery | Errors identify effects, uncertainty and safe next actions. Withdraw permission before discovery and again between attempts. Require zero further probes, opens or ordinary submissions on that route. Finish owed cleanup. |
| Delivery | Carry cumulative loss through recovery and cleanup in the [typed answer](docs/boundary.md#how-a-call-chooses-its-path). Check it independently of warnings. Equivalent recovery adds no loss. Disclose allowed loss even on first-choice success and after an exact copy. Keep independent exact answers free of stale loss. |
| Failure containment | Contain JS throws and Rust unwinds at call and callback entries. Capture native errors on the calling thread before conversion or release. Make cleanup set a different error. Check the original cause, state, release and next call on direct and worker paths. |
| Process isolation | Where survival requires [isolation](docs/boundary.md#when-another-attempt-is-safe), exclude in-process routes and arguments requiring local addresses. Kill the child after a write. Require caller survival and no replay without reconciliation. |
| Optimization | First try eliminating the crossing or returning just the requested result. Remove redundant conversions and copies. Combine producer steps only if ordering, cancellation and intermediate effects survive. Compare borrowing, transfer and copying where lifetimes permit. Keep direct synchronous results. Require measured benefit through cleanup. |
| Bindings | Fixed calls stay direct. Builds omit unused host code. [Consumer limits](HLD.md#what-callers-get) hold on fallback. Under bursts observe first useful output, tail latency, [longest loop interruption](docs/boundary.md#execution-and-lifetime), cancellation and release separately. Compare [work through cleanup](docs/measurements.md#avoidable-work), retained memory and [exposure](docs/measurements.md#release-exposure) against the incumbent and equivalent reduced answers. Preserve results and effects. |

### Host coverage

Each host's compatibility clients derive required calls from [upstream and host interfaces](docs/compatibility.md#proof-of-coverage) independently of generated exports. Start with the calls each binding needs. Omit a required export and require a missing case. Full host parity never gates a loader repair.

## Conditional work

- [ ] **Only if 1 is approved**, expose the shared selector through [distinct sync and async exports](docs/boundary.md#opening-a-binding). Exercise handwritten loaders against both package versions. Require the same decisions as the generated factories and zero entries on missing exports. Edits: `src/open.ts`, declarations, installed clients and package guide.

- [ ] **Only if 2 is approved**, generate [Wasm exports and host imports](docs/compatibility.md#wasm-bindings) from the batch operation. Exercise native alone, Wasm alone and both. Observe the export calling its host import. Grow memory during reentry and verify the returned bytes. Deny imports before instantiation and trap after a write separately. Require no replay, correct ownership and no Wasm code in the native-only build. Edits: generator, Wasm adapter and installed batch client.
