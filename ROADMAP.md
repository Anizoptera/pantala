# Roadmap

## Maintainer requirements

Follow the [HLD](HLD.md). Define each operation once so projects can delete their copies of loading, retry and cleanup rules.

- **Rust crate.** Fully replace `ts-rs`. Generate standalone declarations without a runtime dependency. Reuse the same Rust types when callers also need bindings.
- **TypeScript package.** Share runtime support for typed calls in both directions, including foreign libraries without Rust source. Generate callable bindings independently of standalone declarations. Cover `ffi-rs` and each host's full FFI, starting with Bun, then Node.js, then other runtimes.

Apply [caller guarantees](HLD.md#what-callers-get) and [decision rights](HLD.md#who-decides) to every delivery. Only the maintainer can change caller-visible behavior, risk or cost, or authorize final names, publication and deployment. [Conditional work](#conditional-work) needs separate approval.

## Derived work and dependencies

Build the [operation facts](docs/compatibility.md#proposed-operation-model) with the first [installed call](docs/boundary.md#who-decides-what) that needs them. Each checkbox includes its supporting changes and failure cases. An isolated client proves package behavior. [Adoption](docs/boundary.md#what-to-share) requires an authorized caller to gain a call or delete its local decision. This plan grants no consumer edits.

### Independent starts

Run independent work in parallel. Apply [acceptance](#each-delivery) at first risk. Build shared behavior once.

- **TypeScript.** Replace [unsafe fallback](README.md#when-fallback-is-safe) in [catalog reads](#sync-installation) and [bridge opening](#independent-async-installation) independently. Share factory generation. A public callback API gates neither.
- **Rust.** Lead with [carrier values](#rust--derive-file-carrier-values-once). Exact copy and standalone declarations can start independently of each other and JS loaders. Whichever starts first includes [crate packaging](#crate-packaging). Either derive can introduce the optional macro dependency.
- **Foreign calls.** Start with a [directory read](#foreign-calls-and-callbacks) on Bun. Establish [required calls](#host-coverage) before generation. No Rust source or loader migration required.

### What depends on what

Session collection needs the accepting binding from sync submission. Either a receipt or a held byte reply can introduce [shared collection](#typescript--collect-held-replies). Deliver progress and cancellation with the first streaming caller.

Conversion and batch calls use the async bridge. Generate either independently. Only batch overflow needs collection there. Frame, selection and state updates can use existing writers independently.

Either a foreign library or a Rust producer can introduce [callbacks](#callbacks). Forward calls without callbacks can ship independently. Only the combined type check needs both declaration and binding generators.

### Host coverage

Derive [required calls](docs/boundary.md#verification) from the installed caller, launcher and [upstream interfaces](docs/compatibility.md#proof-of-coverage) before generation. Require missing hosts or exports to surface even with their tests removed. Full host parity never gates a loader repair.

## TypeScript — stop unsafe fallback in both installations

Use the same [factory migration](#factory-migration) in each installation. Preserve both existing exports. Reproduce the [injected retry](docs/measurements.md#construction-and-generated-bindings) first. Hold the error fixed before and after a write. Count effects through the outer caller and next use. Require recovery on proven refusal and a stop on uncertain effects or failed cleanup.

### Sync installation

- [ ] **Read a catalog through the installed sync factory and submission policy.** Switch the loader, service factories, schema reader and session together. Delete local retries, including inside constructors. [Discover on A](docs/boundary.md#who-decides-what), refuse cleanly, accept on B and replace with C. Require B's command, decoder, cancellation and release. Only the next call may use C.

Apply [factory migration](#factory-migration) to fixed and selectable builds independently. Check these cases before switching the installation.

- **Production.** Generate, type-check and run fixed Bun FFI against the production binary without selector code, selector types or development loaders. Keep product decisions in Rust. Interrupt handoff and require one release and the correct parent decision.
- **Development.** Try Bun FFI then Node-API on Bun, Node-API then Node FFI on Node. Load alternates lazily. [Reserve the open](docs/boundary.md#execution-and-lifetime) before lookup. Reentry during lookup must open nothing. Reentry from a warning must reuse the published result.
- **Cleanup.** Reject visibly async cleanup. Pass a [widened callback](docs/measurements.md#loader-type-checks) and plain JS. Preserve late rejection without fallback or repeated release.
- **Metadata.** Reject promises. With a throwing reporter distinguish [known, unknown and unavailable](docs/measurements.md#runtime-permissions) without reopening. A stale common file blocks both loaders. Restore freshness and retry in a fresh process.
- **Services.** Preserve direct and selected calls. [Share the host](docs/measurements.md#shared-dependencies), never fresh owners. Try a sibling after clean refusal. After native publication and failed handoff forbid replacement and check next lookup.
- **Schema.** Replace the dependency callback with [observations](docs/boundary.md#opening-a-binding). Malformed checks stop. Clean bridge refusal keeps direct FFI. Runtime denial blocks both FFI paths. Fail cleanup after successful and failed reads and first use. Preserve causes and forbid alternate opens and submissions even on cache hits.
- **Dispatch.** Resolve by name through the [receiving instance](docs/compatibility.md#foreign-calls), including target macro exports. On reopen and switch both ways vary version, command and [reply codes](docs/measurements.md#construction-and-generated-bindings) separately. Block incompatible submissions. Verify the received command and distinguish failure from an empty catalog with identical bytes.
- **Handles.** Keep [every owner](docs/boundary.md#handle-arguments) through shutdown. Change only the previous stream entry's owner with identical schemas and keys. Recover on shared state. Forbid unrelated table access.
- **Admission.** Reserve the [pending call](docs/boundary.md#state-and-lifetime) before dispatch. Close before receipt without early release or replacement. Never retry cancellation, throws or invalid receipts. Cancel or close during conversion and require zero entries. Revoke after refusal and forbid rereads or dispatch through that owner.
- **Capacity.** Fill shared byte and item limits separately across producers. Skip known excess before conversion. Cancel while full. Recover capacity after interruption, refusal or last use. [Expire the original deadline](docs/boundary.md#verification) before and after acceptance. Require no start or cancellation with cleanup respectively.
- **Submission.** Recover in the same request after [clean refusal](docs/boundary.md#when-another-attempt-is-safe). Throw from warnings after discovery and after callback setup separately. Require one accepted submission per request and no repeated setup on next use.
- **Cancellation.** Cancel before receipt. On acceptance [stop the original work](docs/measurements.md#lifecycle-sources) while the read is pending. A late stop must spare the replacement.
- **Shutdown.** Reenter close. Complete shutdown and last use in both orders. Even after failed shutdown, release once when safe. [Isolate and report](docs/boundary.md#closing-with-work-in-flight) uncertain ownership.
- **Worker regression controls.** Preserve [delivery then natural exit](docs/measurements.md#session-handoff) with only a direct read pending. Terminate a separate worker. From a survivor check its key before death, expiry afterwards and continued sibling access.

Edits: selection, tests, consumer dependencies, loaders, factories, caches, schema producer and reader, dynamic binding, first-use setup, session adapter, handle creation and native table registration.

### Independent async installation

- [ ] **Open the bridge through the installed async factory.** Replace local retry and positional errors with route history. Keep conversion and batches synchronous.
  - Without overrides prefer FFI on Bun and Node-API on Node and Deno. Remove the preferred file. Require both calls on the eligible alternate. Remove both and keep both causes. Restore access in-process and require the [preferred route](docs/measurements.md#binding-identity) on fresh open.
  - Match both methods' [actual dispatch](docs/boundary.md#verification) to the label on preferred, recovered and forced opens. Force unavailable FFI without opening the addon. Require zero entries after close.
  - Fail ABI validation. While cleanup waits, block fallback. On rejection keep both causes under one route and stop. Require an eligible alternate only after explicit clean refusal in automatic mode.

  Edits: factory inputs, tests, package files, bridge dependency, loader and installed clients. Keep native dependencies out of the public client.

### Factory migration

Build the shared implementation once. In each installation, switch callers only after these steps succeed.

1. **Generate the [factory](docs/boundary.md#opening-a-binding).** Link permitted constructors, dependencies, effects and releases. Reject impossible paths and forbidden disclosures before emission. Revoke access during discovery and require zero forbidden entries even for fixed builds. Restore and check entry. Distinguish malformed discovery from verified absence.
2. **Own the result.** Register release before validation. Interrupt either side of handoff. Require one transfer or safe release, no read of a throwing `then` and no retry on failed release. Publish before warnings. Throw from cause getters and reporters without losing the result or ordered causes, including repeats.
3. **Select only for alternatives.** Reuse route validation. Reach one refusal through two branches and require one entry. Exhaust distinct eligible constructors including siblings on one host. For shared opens vary [waiter withdrawal and replacement](docs/boundary.md#verification) in both arrival orders. Require authorized recovery only, one late release and independent opens intact.
4. **Pack and generate from an unrelated installation.** Check [every subpath](docs/boundary.md#package-adoption), fresh JS, types and private imports. Exclude removed modules and consumer inputs. Emit one private selector per selectable output tree. Remove it from the package and require generation to fail without writes. Remove it from output and require import failure before loader entry. Fixed factories still work. Restore and check inference and recovery.
5. **Publish and migrate together.** Race a reader with publication. Require one coherent generation per build and the new one after publication. Automate connected import, callback and refusal test changes. Stop on uncertain rollback before writing. Regenerate embedded copies, rebuild and exercise staged clients before switching. Check old clients against the new package.

Edits: generator, private selection and support, route validation in `src/open.ts`, `tsconfig.build.json`, `package.json`, `scripts/pack-local.ts`, migration tooling, release checks, builds and installed tests.

## Rust — derive file carrier values once

- [ ] **Decode catalog and payload with the installed carrier derive.** Replace both membership checks with values derived from the file carrier enum. Reject unknowns, invalid fields and input-only aliases in output. Decode each promised spelling in both clients.
  - Emit ordered Rust values and TS membership outside the [existing union's output tree](docs/compatibility.md#rust-to-typescript). Check inclusion both ways. Omit a member from both TS outputs and require serialization to expose it. Check order, renames, skipped variants and aliases independently.

  Edits: installed derive, enum, decoders, type checks and installed tests.

## Crate packaging

**Package with the first ready Rust caller** (carrier values, exact copy or declarations). Install the archives from an isolated local registry outside the workspace. Expose implemented features through one dependency. Add opt-in derive and export tools with their first uses. Require the default `no_std` core to build without host, parser or macro dependencies. Edits: Rust workspace, manifests and packaging.

## Rust — copy a complete reply or write nothing

Install [allocation-free exact copy](docs/boundary.md#validate-the-final-write) with the first ready writer. Prefer receipts because they exercise two outputs. Test without default features and build under `no_std`. Preserve legacy prefix writes.

- [ ] Replace the receipt writer's local validation and copies with one installed crate call for payload and cursor. Reject either bad length without changing either buffer. Copy the same receipt successfully. Verify empty success and separate release.
- [ ] Replace the batch writer's length check and copy with the installed crate. Refuse spare capacity without consuming the reply. Verify exact collection and discard from the issuing thread.
- [ ] Replace the exact-length check and copy in the ticket writer shared by text and logic with the installed crate. Refuse a stale ticket and a wrong length. Copy or discard the current reply without disturbing the other slot.

Edits: Rust crate, tests, each adopting writer and its manifest.

## Rust — replace `ts-rs` without changing the wire

- [ ] Replace `ts-rs` for commands and frames with the installed trait and derive. Exchange real messages in isolated and combined builds. Type-only imports must load no runtime code.
  - Share [directional wire mappings](docs/compatibility.md#rust-to-typescript) between manual and derived types. Reuse carrier variant handling. Keep overrides and dependencies. Enabling Serde in a sibling must leave output unchanged.
  - Export only requested roots. An unrelated inline cycle must pass. Request it and require its path before writes. Compile recursion, growing generic arguments, nested types and distinct concrete overrides.
  - Publish deterministic imports, shared files and ownership together. Compare clean and incremental builds after rename and successive removals. Check surviving imports, obsolete paths and unrelated files. Drop a required root from both outputs and require detection.
  - Reject conflicting writers. Edit an obsolete file under its original banner. Require the path and an unchanged tree.

  Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), export settings, protocol exports, migration tooling and freshness checks.
- [ ] Give published and source clients the remaining [trait, attribute and integration mappings](docs/compatibility.md#rust-to-typescript) through the installed crate without `ts-rs`. Check each client separately. Mix manual and derived types in both directions. Distinguish omitted, null, invalid and present fields. Check integers beyond JS precision against original bytes. Require exact recovery where promised. Edits: Rust traits, derives and feature integrations.
- [ ] Replace in-memory, manual and test-driven exports with the installed crate's [declaration graph](docs/compatibility.md#rust-to-typescript). Vary environment and programmatic overrides independently. Compare declarations, paths, imports, formatting and failures with the corresponding original client. Edits: Rust export API and compatibility clients.
- [ ] Replace each permitted client's `ts-rs` exports with the installed generator one connected set at a time. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: client dependencies, imports, generated files and build checks.

## Foreign calls and callbacks

- [ ] **Read a directory through the installed Bun foreign binding** with one-shot and prepared calls. Keep the first owned name across another read. Check borrow expiry, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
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

- [ ] **Stream progress through the installed binding.** Drain [bounded work](docs/boundary.md#closing-with-work-in-flight) on native wake. Deliver early results where promised. Publish ranges out of order. Never advance past a gap. Deliver every range on individual and burst wakes, even during disarm without a later event. Pause at capacity. Require cancellation, terminal status and [owner death cleanup](docs/boundary.md#who-cleans-up) while full. Edits: producer, wake and drain adapters.
- [ ] **Subscribe without a gap.** Have the installed subscription join the initial revision and updates in one producer operation. [Publish during registration](docs/boundary.md#verification) and verify ordered delivery. Stall one reader past retention. Deny snapshot recovery and require no silent resumption. With permission, restore current state for both readers while preserving the ordered reader's gap. Reject an old cursor after producer replacement at the same position. Edits: producer, subscription and cursor handling.
- [ ] **Share completion without consuming it.** Detach one waiter on the installed binding, deliver to the other and wait again. Require one execution and the same settled outcome. Where a handle is exclusive, use it after reply release through its sole recipient. Withdraw that recipient before transfer and require one release with no transfer. Edits: completion owner and installed client.

## Both packages — generate calls that return bytes

For each operation below generate the typed call, host tables and Rust checks through both installed packages from [one operation](docs/compatibility.md#proposed-operation-model). Delete local status, length and cleanup decisions.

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

- [ ] Deliver [native calls to JS](docs/boundary.md#native-calls-to-js) through the first installed callback client. Exercise direct and worker calls. Under reentry, verify notification delivery and the answer consumed by native code separately. Reject a route that would block its own reply. Edits: callback registration, worker dispatch and completion.
  - Close from JS during registration and return. Fail registration after publication. Cancel with an invocation active. Require no unload until native entry has stopped, calls have returned and borrowed results are released. Check independent registrations still work.
  - Contrast a valid zero with a throw and an invalid return. Require the producer's failure response or refusal before dispatch if none exists. Preserve the cause. Never substitute success.

## Both packages — call JS from Rust

- [ ] Generate a typed call from Rust through the installed JS callback and consume its answer in Rust. Repeat with JS as caller. Use a field skipped only on serialization. Compare inferred types with [Rust reads and writes](docs/compatibility.md#proposed-operation-model). Notifications cannot prove return values. Edits: operation generator, callback adapters and installed client.
- [ ] Deliver concurrent Rust requests through the installed JS binding. Register [pending requests](docs/boundary.md#native-calls-to-js) before posting. At shared byte and item limits cancel one. Require cleanup without queue space, no early capacity reuse and delivery to the other. Stale replies must spare recycled slots. Check owner death. Edits: request ownership, dispatch and completion.
- [ ] Generate declarations and installed callback bindings from the same Rust type. Build each alone and both together. Rename the field skipped on serialization in Rust alone. Require the new name only where the field crosses the wire. Neither standalone build may require the other output. Edits: declaration references and generated signatures.

## Each delivery

Apply the relevant checks through the [ordinary caller](docs/boundary.md#verification) at first use. Reuse evidence across tasks.

- **Installed use.** [Install one archive per input set](docs/boundary.md#package-adoption) outside the checkout. Disable shared behavior in each caller and detect the loss even if a fallback succeeds. Identify removed decisions and stale copies. Check both upgrade orders and old bundles. Reject incompatible pairs before effects.
- **Migration.** Resolve aliases and derived types with the compiler. An unresolved use must identify its location and leave the client untouched. Repeat successful migration without changes. Interrupt publication after staging and between writes. Require exact recovery or preservation of conflicting edits and both versions. Retry and check imports and deletions.
- **Generation.** [Reject incompatible targets, ambiguous outcomes and invalid ownership](docs/compatibility.md#proposed-operation-model) before emission. Include a wrong collector and a cycle with a bounded exit but another branch resetting its budget. Accept bounded progress. Unknown runtime status stops replay.
- **Types and wire.** [Cross old and new endpoints](docs/compatibility.md#proof-of-coverage) to expose silent defaults. Change one mapping. Check the callee and inferred results without casts, unchecked `any` or accidental [`never`](docs/measurements.md#foreign-declaration-checks). Try invalid combinations and expired owners in JS.
- **Selection.** Bind stable facts once. Exclude incompatible delivery before input consumption. Withdraw and restore C in the [three-way example](docs/boundary.md#binding-and-execution) and require B, A, B. Revoke permission before discovery and between attempts. Forbid further probes and submissions on that route. Finish cleanup. Cancel the whole call separately.
- **Delivery.** Check [permitted loss](docs/boundary.md#how-a-call-chooses-its-path) on the answer without warnings through first choice, copy and cleanup. Equivalent recovery adds none. Fail cleanup after success and failure. Check [value, effects, uncertainty, causes and remedy](docs/boundary.md#what-callers-see) without replay. Later close cannot change a delivered answer.
- **Execution.** Split or offload blocking work where possible. Charge conversion, queues, callbacks and recovery to the same limits. Cancel under load. Check actual stop where promised and no capacity reuse before last access.
- **Containment.** Contain throws and unwinds on calls and callbacks. Capture native errors on the calling thread. Make cleanup overwrite the error. Check cause, state, release and next use on direct and worker paths. When [isolation](docs/boundary.md#when-another-attempt-is-safe) is required, exclude local addresses and in-process routes. Kill the child after a write. Require survival without blind replay.
- **Release.** Keep fixed calls direct. Omit unused host code. Plant a [withheld detail](docs/boundary.md#release-exposure) in JS, native and split across both, including unused fallbacks. Keep causes private and public remedies actionable on failure, exhaustion and recovery.
- **Cost.** Try eliminating crossings or narrowing transfers before comparing borrowing, transfer, copy and fusion. Preserve order, effects, cancellation and ownership. [Measure through cleanup](docs/measurements.md#avoidable-work) against the incumbent and equivalent smaller answers. Include [exposure](docs/measurements.md#release-exposure), first useful result, tail latency, [loop stalls](docs/boundary.md#execution-and-lifetime), retained memory, cancellation and release under bursts.

## Conditional work

Neither proposal blocks installed calls. Only an explicit maintainer ruling activates its work.

- **Handwritten loaders.** A public callback contract would extend safe fallback beyond generated calls. If approved, expose [distinct sync and async exports](docs/boundary.md#handwritten-loader-callbacks). Reject bare, duplicate and foreign outcomes. Compare decisions with generated factories. Check both versions and zero loader entries on missing exports. Edits: `src/open.ts`, declarations, installed clients and package guide.
- **Wasm.** Use [memory and import constraints](docs/compatibility.md#wasm-bindings) to challenge the design. If approved, generate both directions for the batch. Exercise native alone, Wasm alone and both. Observe the export calling its host import. Grow memory during reentry and verify bytes. Deny imports before instantiation and trap after a write separately. Require no replay, correct ownership and no Wasm code in native-only builds. Edits: generator, Wasm adapter and installed batch client.
