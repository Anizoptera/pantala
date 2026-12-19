# Roadmap

## Maintainer requirements

[HLD](HLD.md) alone defines what callers get. Define each operation once so projects can delete their copies of loading, retry and cleanup rules.

- **Rust crate.** Fully replace `ts-rs`. Generate standalone declarations without a runtime dependency. Reuse the same Rust types when callers also need bindings.
- **TypeScript package.** Share runtime support for typed calls in both directions, including foreign libraries without Rust source. Generate callable bindings independently of standalone declarations. Cover `ffi-rs` and each host's full FFI, starting with Bun, then Node.js, then other runtimes.

Give callers one typed operation per job. Ask only for facts the library cannot derive. Prevent invalid calls through types where possible. Keep the loop responsive, show useful progress early and allow cancellation. Never claim completion early, replay uncertain work or risk user data. Release safely even when callers disappear.

Applications set permissions, effects and acceptable losses. Producers define outcomes and ownership. The runtime supplies capabilities. The library chooses the richest permitted behavior per call, preserves guarantees, reports losses and owns recovery through release. Aim for 10×–100× by removing crossings, conversions and repeated work. Minimize what JS and the binary reveal together. Only consumers may spend more for less exposure.

Preserve wire compatibility. Hide incidental details, honor observable behavior and automate breaking migrations. [Prioritize truth, limiting harm, keeping promises, ease and breadth in that order](HLD.md#who-decides). Judge the API by capability per caller effort. Only the maintainer can change caller-visible behavior, risk or cost, or authorize final names, publication and deployment.

## Needs a ruling

1. **Public loaders.** Proposed HLD addition — Let handwritten sync and async loaders use the same safe fallback as generated calls. The [existing helpers](docs/boundary.md#opening-a-binding) cannot distinguish clean refusal from failure after a write. Direct access adds a public callback contract.
2. **Wasm.** Proposed HLD addition — Support optional WebAssembly bindings in both directions without adding code to native-only clients. This adds a supported target and its [memory and import obligations](docs/compatibility.md#wasm-bindings). Until ruled, use Wasm only to challenge the shared design.

## Derived work and dependencies

| Where a decision belongs | What to build with its first caller |
|---|---|
| [Generation](docs/compatibility.md#proposed-operation-model) | Follow requested roots. Link wire types to the target signature, argument mappings and producer outcomes. Emit fixed decisions directly. A type-only import needs none of the call machinery. |
| [Open](docs/boundary.md#state-and-lifetime) | Bind instance-specific codes, decoder and cleanup together. Keep the owner of each shared table across calls, even without handle arguments. |
| [Dispatch](docs/boundary.md#when-another-attempt-is-safe) | Check all owners and permissions before ranking. Keep direct calls local. For work that outlives dispatch, reserve one pending call across attempts. Match each receipt to its submission and track effects, delivery, transfer and release separately. |
| [Job control](docs/boundary.md#who-decides-what) | Reuse the enclosing runtime's cancellation and capacity controls where they reach the executor. Report call outcomes to it. A binding cannot declare the whole job complete. |

Start with [unsafe retries](README.md#when-fallback-is-safe). A second open can repeat a write. Run independent Rust and TypeScript work in parallel. Each delivery ends with its own focused conventional commit.

- **TypeScript.** Prioritize unsafe fallback in each ready installation. Upgrade sync callers together through first use. Session collection depends only on sync submission. The async bridge ships independently. Deliver progress and cancellation with the first streaming caller.
- **Rust.** Replace manual file carrier lists first. Share copy checks independently of declaration generation and JS loaders. Standalone type exports can proceed without callbacks or a loader migration.
- **Both.** Replace handwritten calls before expanding host coverage. Batch needs the async bridge. Frame, selection and state updates can use existing writers independently. Rust requests to JS need callback support. Checking shared Rust types requires both generators.

### Acceptance for each delivery

| Applies to | Evidence required separately for each delivery |
|---|---|
| [Package adoption](docs/boundary.md#package-adoption) | Run independent [installed clients](docs/compatibility.md#proof-of-coverage) outside the checkout in parallel against one archive per build input set. Disable the shared path to expose stale copies. Identify what ran and which caller decisions disappeared. Compatible upgrades work in either order. Incompatible pairs fail before effects. |
| Typed calls | Consume the inferred result without casts. Exclude accidental [`never`](docs/measurements.md#foreign-declaration-checks) and unchecked `any`. Reject wrong arity and argument types at compile time. Repeat invalid inputs from JS and require zero native entries. |
| Recovery | Errors identify effects, uncertainty and safe next actions. A known loss on the sole permitted fallback is [disclosed](docs/boundary.md#how-a-call-chooses-its-path). With permission withdrawn, that route sees zero dispatches. Exact delivery clears stale loss. |
| Bindings | Fixed calls stay direct. Builds omit unused host code. [Consumer limits](HLD.md#what-callers-get) hold on fallback. Observe first useful output, [longest loop interruption](docs/boundary.md#execution-and-lifetime), cancellation and release separately under bursts. Compare [work through cleanup](docs/measurements.md#avoidable-work), retained memory and [exposure](docs/measurements.md#release-exposure) against the incumbent and equivalent reduced answers. Preserve results and effects. |

## TypeScript — stop unsafe fallback in both installations

- [ ] **Reproduce each unsafe retry through its installed loader.** Interrupt after a write and during cleanup. Trace outer retries and the next call too. For existing helpers, allow a second route only if every first-route failure is safe. Preserve required recovery after clean refusal through the shared selector below. Edits: loader callers and their tests.

### Shared work with the first adopting installation

Keep both existing exports working for compatible callers. The required path uses generated factories even when no new loader is public.

- [ ] **Replace exception-based retries** with one [selector](docs/boundary.md#opening-a-binding) in the first ready migration below. Reuse route validation. Keep one pending outcome per attempt and one ordered history per open. Return ready, refused or failed to the parent. The second installation must reuse this policy.
  - [ ] Pass the same error before acquisition and after a [startup write](docs/measurements.md#wasm-ownership-and-initialization). Only explicit clean refusal allows the outer loader to retry. Check [attempts and original causes](docs/boundary.md#verification) even when the answer matches.
  - [ ] Keep each acquisition with its release action before checking it. Interrupt [handoff](docs/boundary.md#opening-a-binding) before and after the adapter reports ready. Reject bare returns and mismatched outcomes. Release each unclaimed acquisition once. Failed cleanup stops fallback.
  - [ ] Keep original causes in the loader client. On forced failure, exhaustion and successful recovery, inspect [public errors and warnings](docs/boundary.md#release-exposure) directly. Require a safe next action without exposing the injected private cause.

  Edits: `src/open.ts`, loader tests, package exports and the adopting callers below.

- [ ] **Generate the first typed factory** from permitted routes and existing constructors. Link the private selector once per generated package. Keep retry decisions out of generated wrappers. Edits: factory generator and adopting package.
- [ ] **Pack the factory and its dependencies.** Compile public roots into fresh output and pack the [complete result](docs/boundary.md#package-adoption). Verify removed modules stay absent on rebuild. Edits: `tsconfig.build.json`, `package.json`, `scripts/pack-local.ts`, installed client.
  - [ ] With no public selector, resolve every public subpath from an unrelated client. Require [installed paths](docs/measurements.md#construction-and-generated-bindings) and a usable inferred result. Remove the private module from a disposable installation and require import failure. With it present, require recovery after refusal and no second open after failed cleanup.

- [ ] **Automate migration per installation.** Rewrite imports, callbacks, derived types and refusal tests together. On uncertain rollback require a source location and no partial migration. Require no changes on a second run. Rebuild embedded clients. Run the selector cases through each migrated entry. Old clients must still work with the new package. A missing new export must fail before loader entry. Edits: migration tool, exports and affected clients.

### Sync installation

- [ ] Migrate sync callers together to the installed factories and shared submission policy. Apply [shared open rules](docs/boundary.md#execution-and-lifetime) before loading a dependency. Reenter while pending with a working alternate. Require zero nested opens. Reenter from a warning after publication and require reuse.

- [ ] **Metadata.** Reject promises. With a throwing reporter, keep [known and unknown keys](docs/measurements.md#runtime-permissions) distinct from unavailable metadata without another open.
- [ ] **Service factories.** Keep direct and selected calls working. Reuse the [shared host](docs/measurements.md#shared-dependencies) without sharing fresh owners. Refuse one factory cleanly and use another. Fail after native publication but before handoff. Require zero replacement constructors and check the next lookup.
- [ ] **Schema.** Replace the dependency callback with [shared observations](docs/boundary.md#opening-a-binding). Stop on malformed checks. Keep direct FFI after clean bridge refusal. Block both FFI paths after runtime denial. Fail cleanup after successful and failed reads and on first use. Preserve every cause. Require zero alternate opens or submissions after failed cleanup, even on cache hits.
  - [ ] With clean rollback, throw from the warning after discovery and after callback setup separately. Require one [submission per request](docs/measurements.md#construction-and-generated-bindings) and no repeated setup on the next call.
- [ ] Keep [every handle owner](docs/boundary.md#handle-arguments) through shutdown. With identical schemas and keys, change only the owner of a stream's previous entry. Require recovery on shared state after refusal and zero submissions to unrelated tables.
- [ ] **Prepare by name on the [dispatch binding](docs/compatibility.md#foreign-calls).** Include target-specific macro exports. On reopen and fallback both ways, vary version, command and [reply codes](docs/measurements.md#construction-and-generated-bindings) separately. Require zero incompatible submissions. Verify the command received and distinguish failure from an empty catalog with identical bytes.
- [ ] **Admission.** Reserve the [pending call](docs/boundary.md#state-and-lifetime) before dispatch. Close between submission and receipt. Require zero replacement attempts and [no early release](docs/boundary.md#closing-with-work-in-flight). Never retry cancellation, thrown invocation or invalid receipt.
  - [ ] Cancel during argument conversion and close a handle there in a separate run. Require zero entries into the requested operation. After clean refusal, revoke an input owner before retry. Require no reread of the input or dispatch through the revoked owner.
  - [ ] Fill shared byte and item limits separately across producers that each fit alone. Require no excess starts and allow cancellation while full. Recover capacity after refusal or last use. [Expire the deadline](docs/boundary.md#verification) during admission and after acceptance separately. Require no start in the first case and cancellation with cleanup in the second. A retry must never restart the clock.
- [ ] **Submission.** Replace the session retry loop with [installed policy](docs/boundary.md#when-another-attempt-is-safe). Trace the first catalog request. Recover in that call after clean refusal with an eligible alternate.
- [ ] **Cancellation.** Cancel before the receipt arrives. If accepted, require the [stop to reach the original work](docs/measurements.md#lifecycle-sources) while the read is still pending. Deliver a late stop after replacement and verify the replacement still works.
- [ ] **Settlement.** Replace the binding mid-call. Decode, cancel and release on the accepting owner. Deliver the last pending read before normal worker exit. Reenter close and finish shutdown and the last use in both orders. After failed shutdown, require one release once the last access ends. If access remains uncertain, [isolate the resource](docs/boundary.md#closing-with-work-in-flight) and report it.

Edits: selection, tests, consumer dependencies, loaders, factories, caches, schema producer and reader, dynamic binding, first-use setup, session adapter, handle creation and native table registration.

### Independent async installation

- [ ] Migrate the development bridge to its installed async factory. Keep the application's transport preference and synchronous conversion and batch calls. Use the library's retry decision and route history instead of labeling errors by position.
  - [ ] Fail ABI validation and close together. Require both causes under one route and no second open. A forced route must never fall back.
  - [ ] After clean refusal, convert through the alternate. Restore access and require the [preferred route](docs/measurements.md#binding-identity) on the next open.

  Edits: `src/open.ts`, tests, package files, bridge dependency and loader.

### Session collection after sync submission

- [ ] Once submission identifies the accepting binding, replace the session adapter's receipt loop with the [installed collector](docs/boundary.md#validate-the-final-write). Interrupt copy, decoding and [handle transfer](docs/boundary.md#who-cleans-up). Release the reply and any unclaimed handle once. Preserve both failures if cleanup fails. Use a delivered handle after reply release. Edits: TS collector, session adapter and handle registration.
  - [ ] Interrupt [wake registration](docs/boundary.md#verification) and deliver duplicate and stale completions across slot reuse. Check which call received each reply and count releases per receipt. Fail the status read and require cleanup without replay.
  - [ ] Lose an event after releasing the temporary reply. Inspect it separately. Require the [same event](docs/boundary.md#delivery-and-observation) on the next pull until acknowledged. Reject a different stream's cursor without advancing either reader.

### Stream delivery

- [ ] Deliver the first usable result before completion where promised. Pause the reader at capacity. Require bounded queues, cancellation while full and [cleanup on owner death](docs/boundary.md#who-cleans-up). For subscriptions, [publish during registration and interrupt one reader](docs/boundary.md#verification). Verify ordered delivery or explicit gaps independently of latest-state reads. Edits: stream producer, wake and drain adapters.

## Rust — derive file carrier values once

- [ ] Derive the ordered Rust list and TypeScript membership check from the file carrier enum. Keep runtime values outside the [existing union's output tree](docs/compatibility.md#rust-to-typescript) while the old exporter owns it. Compare iteration with declaration order and membership with serialized values. Distinguish renames, skipped variants and input-only aliases in the derive. Accept every promised member in the catalog and payload decoders. Reject unknowns and invalid fields. Edits: installed derive, file carrier enum and decoders.

## Rust — copy a complete reply or write nothing

- [ ] Install [allocation-free exact copy](docs/boundary.md#validate-the-final-write) with the first ready writer. Prefer receipts because they exercise two outputs. Test without default features and build under `no_std`. Preserve legacy prefix writes.

- [ ] Replace the receipt writer's local validation and copies with one installed crate call for payload and cursor. Reject either bad length without changing either buffer. Copy the same receipt successfully. Verify empty success and separate release.
- [ ] Replace the batch writer's length check and copy with the installed crate. Refuse spare capacity without consuming the reply. Verify exact collection and discard from the issuing thread.
- [ ] Replace the exact-length check and copy in the ticket writer shared by text and logic with the installed crate. Refuse a stale ticket and a wrong length. Copy or discard the current reply without disturbing the other slot.

Edits: Rust crate, tests, each adopting writer and its manifest.

## Both packages — generate calls that return bytes

- [ ] **Generate a typed call through both installed packages** with the first ready caller below. Extend [symbol generation](docs/boundary.md#generating-bindings) to derive the call, host tables and Rust checks from [one operation](docs/compatibility.md#proposed-operation-model). Before emission reject conflicting result rules, missing releases and collectors on the wrong owner. An unknown runtime status must stop replay.
  - [ ] At each adoption check [keys and mappings](docs/compatibility.md#foreign-calls), sliced views and scalar sizes at the callee. Block dispatch on wrong counts or missing roles. Leave only input and the requested action at the call site. Delete local status decoding, length conversions and cleanup decisions.
  - [ ] Reuse the [private collector](docs/boundary.md#validate-the-final-write) across compatible writers without changing their ABI. Interrupt allocation, copy and decoding. Check each discard result, release, both causes on cleanup failure, buffer reuse, competing opens and the next operation.

- [ ] **Evaluate a batch.** Share opening across selectable routes. Keep [one state owner across batches](docs/boundary.md#handle-arguments). Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). While the exact writer holds a reply, submit through a second open on the same thread and table. Require busy without execution, copy or discard by the competitor. Preserve uncertainty on legacy failure. Deliver the original bytes once and check the next mutation.
- [ ] **Read or render a frame.** Keep both calls direct. Resize before presentation. A read must keep the previous cells and dimensions. Render once, change the view during overflow and collect the original bytes without repainting. After the next presentation require the new cells and dimensions.
- [ ] **Read selected text.** Use the frame's text collector. Replace the selection with equally long text during overflow. Return the original once, then the replacement. Distinguish empty text from a failed read even when the diagnostic fails.
- [ ] **Apply a state update.** Collect the logic ticket separately from text. Preserve [held references and caller fields](docs/boundary.md#verification). Refuse invalid bytes or a blocked change without partial writes. Check the next update advances once.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, TS reply handling, adapters, bindings and state writeback.

## Batch calls — adapt within the release limits

Per-call selection and reduced exposure can ship independently after the installed batch call. Neither needs frame generation.

- [ ] **Prepare alternatives before synchronous dispatch.** During async open, bind the [required calls](docs/boundary.md#binding-and-execution) to their owners. A forced route must skip alternate setup. Fail the second acquisition after the first succeeds. On clean refusal keep a sufficient first route. On failure unwind both attempts without publishing a client. Edits: generated client, bridge loader and close.
- [ ] **Select on each batch** in the installed library using those prepared calls. Open once with two eligible routes to the same table. Reverse and restore the application's required priority. Require synchronous dispatch to follow it without reopening. Revoke one route and require the other to deliver. Close and check each release.
  - [ ] [Rank only delegated choices](docs/boundary.md#verification). Switch where measured input or resource costs reverse the ranking. Keep a consistent winner. Test loss of a prerequisite separately.
  - [ ] With separate tables, require [one sequence across calls](docs/measurements.md#binding-identity) even without handle arguments. Stop if neither route reaches the original state.
  - [ ] Compare startup, retained memory, dispatch, recovery and [work through close](docs/measurements.md#avoidable-work) with forced calls. Omit unused routes from single-path builds. Edits: generator and binding adapters.
- [ ] Offer a narrower native interface for the same installed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on. Reject builds where another operation or fallback exposes a withheld detail. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Both packages — call JS from Rust

- [ ] Support direct and worker calls, notifications and returning callbacks. Capture native errors on the calling thread. Require a live return path under reentry. Hold a callback past cancellation and require its last access before unload. Edits: callbacks, worker dispatch and completion.
- [ ] Generate a typed call that Rust initiates and consume its JS result in Rust. Use a Rust type with a field skipped only on serialization. Repeat with JS as caller. Check inferred arguments and results against [actual Rust reads and writes](docs/compatibility.md#proposed-operation-model). A notification cannot prove a return value. Edits: operation generator, callback adapters and installed client.
- [ ] Match [asynchronous Rust requests to JS](docs/boundary.md#execution-and-lifetime) with their replies. Share byte and item limits across requests. At capacity, cancel one and deliver its late reply. Require cleanup without waiting for queue space, no early capacity reuse and delivery to the other request. Check owner death separately. Edits: request ownership, dispatch and completion.

## Rust — replace `ts-rs` without changing the wire

- [ ] Replace `ts-rs` for commands and frames with the installed trait and derive from one dependency. Exchange real messages in isolated and combined builds. Type-only imports must load no runtime code.
  - [ ] Build the [declaration graph](docs/compatibility.md#rust-to-typescript) before emission. Compile ordinary recursion and a generic whose argument grows at each reference. Check the nested field type and distinct concrete overrides. Reject impossible inline cycles with their path before writing.
  - [ ] Generate package imports and deterministic shared files. Reject conflicting writers before writing. Replace banner checks with clean and incremental build comparisons. Compile independently required imports. Drop a required root from both outputs and require detection.

  Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), export settings, protocol exports, migration tooling and freshness checks.
- [ ] Share the callback's Rust type across declarations and bindings. Generate each alone and both together in clean builds. Rename the field skipped on serialization in Rust alone. Require the new name only where the field crosses the wire. Neither standalone build may require the other output. Edits: declaration references and generated signatures.
- [ ] Cover the [published and source clients](docs/compatibility.md#rust-to-typescript) separately without `ts-rs`. Mix manual and derived types. Check each integration and both wire directions. Edits: Rust traits, derives and feature integrations.
- [ ] Replace each permitted client's `ts-rs` exports with the installed generator one connected set at a time. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: client dependencies, imports, generated files and build checks.

## Foreign calls and callbacks

- [ ] Drive installed calls from the [upstream and host interfaces](docs/compatibility.md#proof-of-coverage) independently of generated exports. Cover each [`ffi-rs` operation](docs/compatibility.md#foreign-calls), including direct and worker callbacks, without Rust source. Omit a required export and require a missing case. Report equivalent results, permitted losses and refusals separately. Edits: compatibility clients and host adapters.

- [ ] Package and load the matching binary with the first installed call per target ABI, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Exercise Node's executable-memory restrictions. Require every promised recovery. Edits: package targets and loaders.
- [ ] Bind libraries and the current process from headers, compiled exports and runtime declarations. Include linked symbols, function pointers and runtime C compilation on Bun. Read a directory with one-shot and prepared calls. Keep the first owned name across the next read while the library stays open. Check borrow expiry, early close, missing symbols and bad arguments. Edits: signature generation, runtime descriptors and adapters.
- [ ] Implement all [value conversions and memory operations](docs/compatibility.md#foreign-calls). Check exact integers, wide text, aggregate layout, slice bounds, out parameters and live mutations at the callee. Verify allocator pairing and one release under reentry and close. Edits: layouts, marshalling and memory owners.

## Conditional work

- [ ] **Only if 1 is approved**, expose the shared selector through [distinct sync and async exports](docs/boundary.md#opening-a-binding). Exercise handwritten loaders against both package versions. Require the same decisions as the generated factories and zero entries on missing exports. Edits: `src/open.ts`, declarations, installed clients and package guide.

- [ ] **Only if 2 is approved**, generate [Wasm exports and host imports](docs/compatibility.md#wasm-bindings) from the batch operation. Exercise native alone, Wasm alone and both. Observe the export calling its host import. Grow memory during reentry and verify the returned bytes. Deny imports before instantiation and trap after a write separately. Require no replay, correct ownership and no Wasm code in the native-only build. Edits: generator, Wasm adapter and installed batch client.
