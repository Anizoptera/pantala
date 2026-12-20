# Roadmap

## Maintainer requirements

Follow the [HLD](HLD.md). Define each operation once so projects can delete their copies of loading, retry and cleanup rules.

- **Rust crate.** Fully replace `ts-rs`. Generate standalone declarations without a runtime dependency. Reuse the same Rust types when callers also need bindings.
- **TypeScript package.** Share runtime support for typed calls in both directions, including foreign libraries without Rust source. Generate callable bindings independently of standalone declarations. Cover `ffi-rs` and each host's full FFI, starting with Bun, then Node.js, then other runtimes.

Apply [caller guarantees](HLD.md#what-callers-get) and [decision rights](HLD.md#who-decides) to every delivery. Only the maintainer can change caller-visible behavior, risk or cost, or authorize final names, publication and deployment. [Conditional work](#conditional-work) needs separate approval.

## First usable packages

For each proposed delivery, build only the [operation facts](docs/compatibility.md#proposed-operation-model) needed for the [installed call](docs/boundary.md#who-decides-what). [Check it](#each-delivery) through cleanup outside the checkout. This plan grants no consumer edits.

Start [TS factories](#typescript-factories), [Rust carrier values](#crate-packaging) and [Bun directory reads](#bun-directory-read) in parallel. Each removes a different caller burden — unsafe retry, duplicated vocabulary or raw memory access. [Exact writes](#rust--copy-a-complete-reply-or-write-nothing) and [standalone declarations](#rust--replace-ts-rs-without-changing-the-wire) need no JS loader. Share packaging per input set.

Prepare [candidates](#release-candidates) per usable result. Start [TS](#typescript-adoption) or [Rust adoption](#rust-adoption) as soon as prerequisites and permission allow. Independent work need not wait for switches, public loader callbacks or full host parity.

Derive [required calls](docs/boundary.md#verification) from callers, launchers and [upstream interfaces](docs/compatibility.md#proof-of-coverage) before generation. Removing a required host or export with its tests must expose the omission.

### TypeScript factories

Preserve both [existing exports](README.md#when-fallback-is-safe). Generate factories around existing methods. Count effects through next use. Repeat the [injected retry](docs/measurements.md#construction-and-generated-bindings) separately from real failures. Give clean refusal and a throw after a write the same error. Only refusal may recover.

- [ ] **Read metadata through an installed sync factory.** Distinguish known, unknown and unavailable on fixed Bun and selectable development builds. Reject reentrant acquisition. Reuse the published result from a warning. Close once.
- [ ] **Convert an identifier after async open.** Use the installed factory with preferred and recovered bindings. Keep the method synchronous. Interrupt handoff. Neither rejection nor pending release permits another open.

#### Shared factory build

Share the [build](docs/boundary.md#package-adoption). Check each mode independently.

1. Link [constructors through release](docs/boundary.md#opening-a-binding). Reject impossible paths and forbidden disclosures before emission. Distinguish broken discovery from absence. Revoke during discovery, including fixed builds. Require no entry until restored.
2. Own release before validation. Interrupt handoff. Require one transfer or safe release, no read of a throwing `then` and no retry on failed release. Throw from reporters and cause getters after publication. Keep the result and ordered causes, including repeats.
3. Reuse route validation. Reach one refusal through two branches. Require one entry. Exhaust eligible siblings. Reverse [waiter order](docs/boundary.md#verification). Check retry rights, late release and independent opens.
4. Pack fresh JS, types and private imports without consumer inputs. Remove the selector from the archive, then separately from output. Require generation failure without writes, then import failure before entry. Fixed factories still work. Restore and check inference and recovery.

Edits: generator, private selection and support, route validation in `src/open.ts`, `tsconfig.build.json`, `package.json`, `scripts/pack-local.ts`, release checks, builds and installed tests.

### Crate packaging

Package the first ready Rust call. Install [support and macro archives before the public crate](docs/boundary.md#package-adoption) in an isolated registry. Rename the dependency in an outside client. Enable derive and export separately. Keep the default `no_std` core free of host, parser and macro dependencies. Edits: Rust workspace, manifests and packaging.

- [ ] **Decode a file carrier with the installed derive.** Generate ordered Rust values and TS membership from one enum. Serialize in Rust and accept exactly the output spellings in an independent TS client. Exercise aliases, renames and skipped variants. Edits: derive, value export and installed clients.

### Bun directory read

- [ ] **Read a directory through the installed [Bun binding](docs/compatibility.md#foreign-calls).** Use one-shot and prepared calls without Rust source. Offload blocking reads. Capture the issuing thread's error before cleanup. Distinguish end and failure on identical nulls. Retain a second close failure. Compare owned names and inodes after advancing and closing. Check borrow expiry, cancellation, early exit, missing symbols and bad arguments. Edits: signatures, runtime descriptors and adapters.

### Rust — copy a complete reply or write nothing

- [ ] **Write payload and cursor with one [installed exact copy](docs/boundary.md#validate-the-final-write).** Start with two outputs to expose partial writes. Reject either bad length before changing either destination. Retry successfully. Build allocation-free under `no_std` without default features. Preserve legacy prefix writes. Edits: core crate and installed Rust clients.

### Rust — replace `ts-rs` without changing the wire

- [ ] Exchange real commands and frames with the installed trait and derive. Require type-only imports without runtime code.
  - Share [directional mappings](docs/compatibility.md#rust-to-typescript) across manual types, derives and carrier values. Keep overrides and dependencies. Compare isolated output with a combined build enabling Serde in a sibling. Require identical declarations.
  - Request an unrelated inline cycle only on the second export. Only that export must fail with its path before writes. Compile recursion, growing generics, nested types and distinct concrete overrides.
  - Compare clean and incremental imports, shared files and deletions after renames and successive removals. Detect a required root missing from both outputs. Preserve unrelated files.
  - Introduce conflicting writers or edit an obsolete file under its original banner. Require the path and an unchanged tree.

  Edits: [declaration graph](docs/compatibility.md#rust-to-typescript), exporter, installed clients and freshness checks.

## Release candidates

- [ ] **Install each candidate from its [distribution archives](docs/boundary.md#package-adoption).** Under working names, exercise the documented calls without workspace paths or runtime build tools. Claim only demonstrated features. Check both registries before name selection. After approval rebuild under final identities and repeat, including macro references and generated imports. Edits: manifests, imports, guides, migration and packaging. Publication and deployment need separate approval.

## TypeScript — collect held replies

Generate the [private collector](docs/boundary.md#validate-the-final-write) with the first installed call needing each receipt, ticket or batch protocol. Preserve its ABI. Direct writes bypass collection. Edits: TS reply handling, generator and installed clients.

- Interrupt allocation, copy and decoding. Check competing opens, both causes on cleanup failure and the next operation. A consuming copy leaves no discard even on decode failure. Refill the slot before decoding and keep the new reply intact. Release a receipt once even after copy or empty success. Unknown consumption forbids blind discard or reuse.
- Compare equivalent direct and retained writes on original storage before reuse. Compare fused and separate passes where conversion repeats. Reject partial writes on a bad final field or changes to result, ownership or cancellation.

### Catalog submission

- [ ] **Read a catalog through the installed sync factory without opening a session.** [Discover on A](docs/boundary.md#who-decides-what), refuse cleanly, accept on B and replace with C. Require B's command, decoder and release. Swap only B's [reply codes](docs/measurements.md#construction-and-generated-bindings). Distinguish failure from an empty catalog on identical `[]`. Only the next call may use C.
  - Throw from warnings after discovery and after callback setup separately. Require one acceptance per request, [recovery after clean refusal](docs/boundary.md#when-another-attempt-is-safe) and no repeated setup on next use.

  Edits: operation generator, submission policy, call ownership and installed client.

### Session collection after sync submission

- [ ] **Open a live session through the installed binding.** Reuse [submission](#catalog-submission) with authority and cancellation. Interrupt copy, decoding and [transfer](docs/boundary.md#who-cleans-up). Release the reply and any unclaimed handle once. Preserve cleanup failures. Use a delivered handle after reply release. Contrast an empty session payload with end of stream. Only the former transfers a handle. Edits: collector, session binding and handle registration.
  - Interrupt [wake registration](docs/boundary.md#verification) and deliver duplicate and stale completions across slot reuse. Check which call received each reply and count releases per receipt. Fail the status read and require cleanup without replay.
  - Reserve the [call](docs/boundary.md#state-and-lifetime) before dispatch. Cancel or close during conversion and require zero entries. Close before receipt without early release or replacement. Never retry cancellation, throws or invalid receipts.
  - Fill shared byte and item limits separately across producers. Skip known excess before conversion. Cancel while full. Recover capacity after interruption, refusal or last use. [Expire the deadline](docs/boundary.md#verification) before acceptance to prevent entry, then after to require cancellation and cleanup.
  - Change [argument form](docs/boundary.md#what-survives-a-refusal) after refusal and mutate the source. Require one read and the promised value on retry. Revoke or invalidate capture. Require no reread or second entry.
  - Cancel before receipt. On acceptance require cancellation on that instance. Reenter close. Resolve shutdown and last use in both orders, including [shutdown failure](docs/boundary.md#closing-with-work-in-flight). Release once when safe. Report uncertainty.
- [ ] **Recover an [acknowledged pull](docs/boundary.md#delivery-and-observation).** Vary cursor width on the accepting binding. Lose the first reply after release. Inspect history and reject a foreign cursor of the right width without advancing either reader. Require replay, then acknowledge and receive the next event. Edits: installed adapter, cursor mapping and tests.
  - Cancel a [pending read](docs/measurements.md#lifecycle-sources). A late stop must spare its replacement.
  - Interrupt before and after acceptance of the first cursor. Recover the first event before acceptance. Afterwards lose the second reply, repeat the accepted cursor and require the second event again. Acknowledge it. Check retained end and failure separately. Count source reads. Edits: pull and cancellation tests.

## Both packages — generate calls that return bytes

Generate the typed call, host tables and Rust checks through both installed packages from [one operation](docs/compatibility.md#proposed-operation-model). Conversion and batches use the [async factory](#typescript-factories). Frame, selection and state calls can use existing writers independently.

- Cross-build from [target facts](docs/compatibility.md#proposed-operation-model). Limit the [offline parser](docs/boundary.md#generating-bindings) to explicit top-level C signatures. Toggle a feature replacing an export with a macro export. Check loaded symbols on both builds. Change width behind an unchanged name and reject before use. Edits: producer exports, Rust checks and generator input.
- Check [keys, sliced views and scalar sizes](docs/compatibility.md#foreign-calls) at the callee. Reject wrong counts or missing roles before dispatch. [Collect](#typescript--collect-held-replies) only held replies. Contrast consuming copy with receipt release on decode failure.

- [ ] **Generate [direct conversion](docs/boundary.md#synchronous-utf-8-replies).** Compare strings and invalid input across transports. Reject objects without length reads or coercion. Reject oversized writes without collecting or discarding a batch. Edits: conversion, generated binding and installed client.
- [ ] **Evaluate a batch.** Share opening across routes. Force overflow on [identical signatures with different copy rules](docs/measurements.md#complete-replies). Compete from another build on the [same thread and table](docs/boundary.md#handle-arguments), including legacy and alternate transports. Require no competing execution, copy or discard. Check explicit busy versus uncertain legacy failure. Deliver the original bytes once and check the next mutation.
- [ ] **Read and render frames through installed bindings.** Keep both calls direct. Compare a local read where the owner can prove [snapshot identity](docs/boundary.md#how-a-call-chooses-its-path). Resize before presentation. Read the previous cells and dimensions. Render once, change the view during overflow and collect the original bytes without repainting. After the next presentation require the new cells and dimensions.
- [ ] **Read selected text through the installed binding.** Share the text ticket collector with frame reads whichever ships first. Grow the unselected frame while keeping the selection fixed. Require no frame transfer or repaint. Replace the selection with equally long text during overflow. Return the original once, then the replacement. Distinguish empty text from a failed read even when the diagnostic fails.
- [ ] **Apply a state update through the installed binding.** Separate logic and text tickets. Preserve [references and caller fields](docs/boundary.md#verification). Merge equal writes through aliases. Reject conflicts, invalid bytes and blocked changes without partial writes. Exclude [unsafe setters](docs/boundary.md#synchronous-utf-8-replies) before dispatch. Check the next update advances once.

Edits: `rust/crates/native-boundary/examples/ffi.rs`, packaged generator, TS reply handling, installed bindings and state writeback.

## Batch calls — adapt within the release limits

Per-call selection and reduced exposure can ship independently after the installed batch call. Neither needs frame generation.

- [ ] **Select on each delegated batch.** Prepare [alternatives](docs/boundary.md#binding-and-execution) sharing state at async open. Force one without alternate setup. On second refusal keep a sufficient first route. On failure unwind both.
  - [Vary eligibility, priority and measured cost separately](docs/boundary.md#verification) on one client. Revoke and restore. Require synchronous dispatch without reopening and no switch without cause.
  - Separate tables. Require [one sequence](docs/measurements.md#binding-identity) even without handle arguments. Stop if neither route reaches it.
  - Compare [startup through close](docs/measurements.md#avoidable-work) and retention against forced calls. Omit unused routes from fixed builds.

  Edits: generator, delegated loader, binding adapters, installed client and close.
- [ ] Offer a narrower native interface for the same installed batch call. Compare [what JS and the binary reveal together](docs/boundary.md#release-exposure) with the option off and on. Reject builds where another operation or fallback exposes a withheld detail. Report the cost and any lost routes. Edits: release generator, adapters and binding benchmarks.

## Stream delivery

Include progress and cancellation with the first streaming caller.

- [ ] **Stream progress through the installed binding.** Publish ranges out of order. Drain on single and burst wakes. Wake during disarm without another event. Deliver early without skipping gaps. At [capacity](docs/boundary.md#closing-with-work-in-flight) pause data but allow cancellation, terminal status and [owner death cleanup](docs/boundary.md#who-cleans-up). Edits: producer, wake and drain adapters.
- [ ] **Subscribe without a gap.** [Publish during registration](docs/boundary.md#verification). Require the initial revision and updates from one operation. Stall past retention. Allow snapshot recovery for one reader, deny it for another. Preserve ordered gaps and reject a replaced producer's cursor at the same position. Edits: producer, subscriptions and cursors.
- [ ] **Share completion.** Detach one waiter, deliver to the other and wait again. Require one execution and the same result. Use an exclusive handle after reply release. Withdraw its sole recipient before transfer and require one release instead. Edits: completion owner and installed client.

## Foreign calls and callbacks

- [ ] **Bind libraries and the current process** from headers, compiled exports and [runtime declarations](docs/compatibility.md#typed-and-dynamic-calls). Call linked symbols, function pointers and runtime-compiled C on Bun. Swap argument tuples between symbols. Require compiler rejection and zero native entries from JS. Mutate the descriptor after preparation. Check the original callee and result. Edits: signature generation, resolution and installed adapters.

With each target's first call, package and load the matching binary, including Windows and Linux x64. Vary Deno FFI and addon permissions independently. Exercise Node's executable-memory restrictions. Require promised recovery. Edits: package targets and loaders.

- [ ] [Convert typed values](docs/compatibility.md#foreign-calls) in the installed client for each target ABI. Reuse binding preparation across calls, with separate argument storage under reentry. Check exact integers, narrow returns, wide text and aggregate layout at the callee. Edits: layouts, signature preparation and marshalling.
- [ ] Bind the installed client's [memory operations](docs/compatibility.md#foreign-calls) to the allocation and its owner. Keep borrows live through worker and callback access. Check slice bounds, out parameters, copied values and live mutations separately. Verify allocator pairing and one release under reentry and close. Edits: memory owners and host adapters.

### Callbacks

Either a foreign library or a Rust producer can introduce callbacks. Forward calls need only their own dependencies. Only combined generation needs both declaration and binding outputs.

- [ ] Deliver [native calls to JS](docs/boundary.md#native-calls-to-js) through the first installed callback client. Exercise direct and worker calls. Under reentry, verify notification delivery and the answer consumed by native code separately. Reject a route that would block its own reply. Edits: callback registration, worker dispatch and completion.
  - Close from JS during registration and return. Fail registration after publication. Cancel with an invocation active. Require no unload until native entry has stopped, calls have returned and borrowed results are released. Check independent registrations still work.
  - Contrast a valid zero with a throw and an invalid return. Require the producer's failure response or refusal before dispatch if none exists. Preserve the cause. Never substitute success.

### Host parity

- [ ] Supply each remaining [host and `ffi-rs` operation](docs/compatibility.md#foreign-calls) without Rust source through the installed client. Extend Bun coverage to Node.js, then other runtimes. Include [callbacks](#callbacks) where required. Check callee effects, errors and cleanup across direct and offloaded calls. Count only equivalent results. Report losses and refusals separately. Edits: foreign adapters and client calls.

## Both packages — call JS from Rust

- [ ] Generate a typed call from Rust through the installed JS callback and consume its answer in Rust. Repeat with JS as caller. Use a field skipped only on serialization. Compare inferred types with [Rust reads and writes](docs/compatibility.md#proposed-operation-model). Notifications cannot prove return values. Edits: operation generator, callback adapters and installed client.
- [ ] Deliver concurrent Rust requests through the installed JS binding. Register [pending requests](docs/boundary.md#native-calls-to-js) before posting. At shared byte and item limits cancel one. Require cleanup without queue space, no early capacity reuse and delivery to the other. Stale replies must spare recycled slots. Check owner death. Edits: request ownership, dispatch and completion.
- [ ] Generate declarations and installed callback bindings from the same Rust type. Build each alone and both together. Rename the field skipped on serialization in Rust alone. Require the new name only where the field crosses the wire. Neither standalone build may require the other output. Edits: declaration references and generated signatures.

## Rust declaration compatibility

Extend [standalone declarations](#rust--replace-ts-rs-without-changing-the-wire) independently of callable bindings.

- [ ] Give published and source clients the remaining [trait, attribute and integration mappings](docs/compatibility.md#rust-to-typescript) through the installed crate without `ts-rs`. Check each client separately. Mix manual and derived types in both directions. Distinguish omitted, null, invalid and present fields. Check integers beyond JS precision against original bytes. Require exact recovery where promised. Edits: Rust traits, derives and feature integrations.
- [ ] Replace in-memory, manual and test-driven exports with the installed crate's [declaration graph](docs/compatibility.md#rust-to-typescript). Vary environment and programmatic overrides independently. Compare declarations, paths, imports, formatting and failures with the corresponding original client. Edits: Rust export API and compatibility clients.

## TypeScript adoption

Only switch authorized installations. [Migrate](docs/boundary.md#package-adoption) connected imports, callbacks and refusal tests together. Stop on uncertain rollback before writing. Regenerate embedded copies and run rebuilt clients before switching. Edits: migration tooling and builds.

### Sync installation

- [ ] **Switch the sync loader, service factories, schema reader and [session adapter](#session-collection-after-sync-submission) together.** Delete constructor and submission retries, receipt loops and duplicated release decisions. Repeat [catalog](#catalog-submission), session handoff and acknowledged pull checks through their ordinary APIs.

Check both builds independently before switching.

- **Production.** Type-check and run fixed Bun FFI against the production binary. Exclude selector code, types and development loaders. Keep product decisions in Rust. Interrupt handoff and check parent recovery and one release.
- **Development.** Try Bun FFI then Node-API on Bun, Node-API then Node FFI on Node. Load alternates lazily. [Reserve before lookup](docs/boundary.md#execution-and-lifetime). Reentry from lookup must open nothing, from warnings must reuse the result.
- **Cleanup.** Reject visibly async cleanup. Pass a [widened callback](docs/measurements.md#loader-type-checks) and plain JS. Preserve late rejection without fallback or repeated release.
- **Metadata.** Reject promises. With a throwing reporter distinguish [known, unknown and unavailable](docs/measurements.md#runtime-permissions) without reopening. A stale common file blocks both loaders. Restore freshness and retry in a fresh process.
- **Services.** Preserve direct and selected calls. [Share the host](docs/measurements.md#shared-dependencies), never fresh owners. Try a sibling after clean refusal. After publication and failed handoff forbid replacement and check next lookup.
- **Schema.** Replace the dependency callback with [observations](docs/boundary.md#opening-a-binding). Malformed checks stop. Clean bridge refusal keeps direct FFI. Runtime denial blocks both FFI paths. [Fail cleanup](docs/boundary.md#verification) on reads and first use, including cache hits.
- **Dispatch.** Resolve by name on the [receiver](docs/compatibility.md#binding-identity), including macro exports. On reopen and both switches vary version, command, status and cursor width separately. Check entry, outcome and handle ownership.
- **Handles.** Change only the previous entry's [owner](docs/boundary.md#handle-arguments). Check shared recovery and zero unrelated table access through shutdown.
- **Worker regression controls.** Preserve [delivery then natural exit](docs/measurements.md#session-handoff) with only a direct read pending. Terminate a separate worker. From a survivor check its key before death, expiry afterwards and continued sibling access.

Edits: selection, tests, consumer dependencies, loaders, factories, caches, schema producer and reader, dynamic binding, first-use setup, session adapter, handle creation and native table registration.

### Independent async installation

- [ ] **Open the bridge through the installed async factory.** Replace local retry and positional errors with route history. Keep conversion and batches synchronous.
  - Without overrides prefer FFI on Bun and Node-API on Node and Deno. Remove the preferred file. Require both calls on the eligible alternate. Remove both and keep both causes. Restore access in-process and require the [preferred route](docs/measurements.md#binding-identity) on fresh open.
  - Match both methods' [actual dispatch](docs/boundary.md#verification) to the label on preferred, recovered and forced opens. Force unavailable FFI without opening the addon. Require zero entries after close.
  - Fail ABI validation. While cleanup waits, block fallback. On rejection keep both causes under one route and stop. Require an eligible alternate only after explicit clean refusal in automatic mode.

  Edits: factory inputs, tests, package files, bridge dependency, loader and installed clients. Keep native dependencies out of the public client.

### Generated operations

- [ ] Replace conversion and batch wrappers as their [installed calls](#both-packages--generate-calls-that-return-bytes) work. Remove local status, length and cleanup rules. Reject an injected conversion overrun. Collect a real batch overflow once and check the next batch. Edits: bridge adapters and clients.
- [ ] Switch frame, selection and update independently where they can share the same owner safely. Remove local ticket handling. Repeat snapshot, selection and alias checks through the ordinary calls. Edits: adapters, generated bindings and writeback.

## Rust adoption

Switch authorized consumers independently as each installed crate feature works.

### Carrier values

- [ ] **Replace catalog and payload membership checks with the installed carrier derive.** Decode every promised spelling in both clients. Reject invalid fields, unknowns and input-only aliases in output.
  - Emit membership outside the [existing union's output tree](docs/compatibility.md#rust-to-typescript). Check inclusion both ways. Omit a member from both TS outputs and require serialization to expose it.

  Edits: installed derive, enum, decoders, type checks and installed tests.

### Exact writers

- [ ] Replace the receipt writer's local validation and copies with the installed crate. Verify atomic refusal, successful retry on the same receipt, empty success and separate release.
- [ ] Replace the batch writer's length check and copy with the installed crate. Refuse spare capacity without consuming the reply. Verify exact collection and discard from the issuing thread.
- [ ] Replace the exact-length check and copy in the ticket writer shared by text and logic with the installed crate. Refuse a stale ticket and a wrong length. Copy or discard the current reply without disturbing the other slot.

Edits: Rust crate, tests, each adopting writer and its manifest.

### Declarations

- [ ] Replace each authorized client's `ts-rs` exports one connected set at a time, including commands and frames. Derive the carrier union from its values when its set moves. Verify [adoption and full removal](docs/compatibility.md#binding-compatibility) separately. Edits: dependencies, imports, generated files and build checks.

## Each delivery

Apply [caller verification](docs/boundary.md#verification) where a failure first becomes possible. Reuse evidence.

- **[Installation](docs/boundary.md#package-adoption).** Disable shared behavior despite successful fallback. Cross versions and old bundles. Race publication with a reader. Interrupt staged and partial writes. Require a single generation, recovery without clobbering edits, then correct imports and deletions.
- **Generation.** Reject mixed targets, ambiguous outcomes, wrong collectors and invalid ownership. Reject a cycle with a bounded exit but another branch resetting its budget. Accept bounded progress. Unknown status stops replay.
- **Outputs.** Join paths owing the same release. Only one supplies a cursor. Reject [unguarded reads](docs/compatibility.md#which-values-can-be-read) before emission or runtime binding. Leave stale bytes. Require the right cursor or its absence and one release either way.
- **[Types and wire](docs/compatibility.md#proof-of-coverage).** Cross old and new endpoints. Change one mapping. Check the callee and inferred results without casts, unchecked `any` or accidental [`never`](docs/measurements.md#foreign-declaration-checks). Try invalid combinations and expired owners in JS.
- **[Selection](docs/boundary.md#how-a-call-chooses-its-path).** Require exact over cheaper lossy delivery. Remove it and require disclosed permitted loss. Reject forbidden combined losses and unresolved trade-offs before consuming input. With equivalent peers withdraw and restore C in the [three-way example](docs/boundary.md#binding-and-execution). Require B, A, B.
- **Authority.** Revoke before discovery and between attempts. Forbid further probes and submissions on that route. Finish cleanup. Cancel the call separately.
- **[Delivery](docs/boundary.md#what-callers-see).** Hide warnings. Check loss through copy and cleanup, none for equivalent recovery. Fail cleanup after success and failure. Require truthful value, effects, uncertainty, causes and remedy without replay. Close cannot change a delivered result.
- **[Execution](docs/boundary.md#execution-and-lifetime).** Split or offload blocking work. Charge conversion, queues, callbacks and recovery together. Cancel under load. Verify actual stop where promised and no capacity reuse before last access.
- **Containment.** Contain throws and unwinds both ways. Overwrite native errors during cleanup. Check cause, state, release and next use on direct and worker paths. For required [isolation](docs/boundary.md#when-another-attempt-is-safe) exclude local addresses and in-process routes. Kill the child after a write. Require survival without replay.
- **[Release](docs/boundary.md#release-exposure).** Keep fixed calls direct. Omit unused host code. Plant a forbidden detail in JS, native code and split across both. Detect it even in unused fallbacks and errors. Keep causes private and remedies actionable.
- **[Cost](docs/measurements.md#avoidable-work).** Try eliminating crossings and narrowing transfers before comparing borrowing, transfer, copy and fusion. Preserve order, effects, cancellation and ownership. Measure [first result, tail latency, loop stalls, exposure and retained memory](docs/boundary.md#verification) through cancellation and cleanup against the incumbent and equivalent smaller answers under bursts.

## Conditional work

Neither proposal blocks installed calls. Only an explicit maintainer ruling activates its work.

- **Handwritten loaders.** A public callback contract would extend safe fallback beyond generated calls. If approved, expose [distinct sync and async exports](docs/boundary.md#handwritten-loader-callbacks). Reject bare, duplicate and foreign outcomes. Compare decisions with generated factories. Check both versions and zero loader entries on missing exports. Edits: `src/open.ts`, declarations, installed clients and package guide.
- **Wasm.** Use [memory and import constraints](docs/compatibility.md#wasm-bindings) to challenge the design. If approved, generate both directions for the batch. Exercise native alone, Wasm alone and both. Observe the export calling its host import. Grow memory during reentry and verify bytes. Deny imports before instantiation and trap after a write separately. Require no replay, correct ownership and no Wasm code in native-only builds. Edits: generator, Wasm adapter and installed batch client.
