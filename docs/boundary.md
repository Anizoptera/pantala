# Boundary design

Start with the [caller contract](../HLD.md). The [system design](#who-decides-what) below is proposed. The [package guide](../README.md) describes shipped APIs.

## Who decides what

The producer defines what a call means. The application limits its effects, cost and losses. The library turns the requested output into the smallest usable client.

| Requested output | What its author supplies | What the library produces |
|---|---|---|
| TypeScript declarations or values | Rust type roots, codecs and export settings | The exporter projects [wire definitions](compatibility.md#rust-to-typescript) directly. No binding need exist. |
| Complete byte write | Producer bytes and destination | A [checked write](#validate-the-final-write) usable from Rust alone. The producer interprets its status. |
| Service using existing exports | Required interface, permitted host adapters and their lifetimes | An [open function](#opening-a-binding) that returns the complete typed service. No operation generator required. |
| Generated calls in either direction | [Operations](compatibility.md#proposed-operation-model), implementations and target declarations | Typed methods, matching host entries and target checks [published together](#package-adoption). Reuse wire definitions directly. Resolve variable constructors by the same factory rules. |
| Runtime declaration | Remaining descriptor facts and the loaded instance | The receiving binding prepares the [function](compatibility.md#typed-and-dynamic-calls) or [data access](compatibility.md#exported-data) on that instance. Discovery grants no permission to use it. |

### How the parts fit

**Build.** The Rust crate owns checked writes and optional type descriptions. Its derive produces descriptions in the defining crate. The exporter consumes them in two independent ways. It can print declarations directly or link types to [operations](compatibility.md#proposed-operation-model) and emit typed methods. Neither output reads the other. The foreign declaration reader supplies target signatures and storage layouts for non-Rust entries.

**Open.** The [factory](#opening-a-binding) chooses a host once for members that always travel together. The adapter acquires one resource at a time and binds the requested interface to that instance. Resolve fixed choices at build time, availability at open and live permissions, input and pressure at dispatch.

**Call.** [Selection](#how-a-call-chooses-its-path) returns a permitted step or a reason to stop. Only the [call owner](#state-and-lifetime) admits an attempt and settles the result. The adapter performs host I/O once per admitted step. The executor confirms acceptance, effects, stop and last access. The [issuer](#who-cleans-up) transfers resources individually. The [reader](#delivery-and-observation) acknowledges progress separately from releasing storage.

**Return.** A completed value can leave the binding. A pending reply, callback or handle keeps the exact implementation that can finish or release it. Closing the client ends admission. It cannot revoke another client's rights or invalidate outstanding work. When Rust [calls JS](#native-calls-to-js), Rust owns the request and the registering JS environment owns entry to the callable. These roles follow the call direction.

**Example of a proposed catalog read.** The client awaits `binding.describeRoutes()`. The generated method supplies the operation. The caller needs no live session, command number, output size or retry callback.

Bind the [schema and call on one instance](compatibility.md#binding-identity). Keep the bootstrap handle when it can resolve the remaining symbols. After A refuses, B needs [the same request](#what-survives-a-refusal) and its own command and decoder. Once B accepts, only B can interpret and release its receipt, even if C replaces it. [Identical bytes](measurements.md#construction-and-generated-bindings) can mean an empty catalog or failure. Deliver after reply cleanup. Preserve the effect if cleanup fails and report both.

**Opening a session also requires authority, cancellation and [handle transfer](#who-cleans-up).** The accepting binding must reach the caller's authority and own cancellation of the pending operation. The returned session has a lifetime independent of its reply.

**Remove whatever the operation does not use.** A bounded conversion on a fixed binding needs a validated input, destination and checked return. No choice history, receipt, queue or acknowledgement survives. A foreign call can start from an ABI declaration without a Rust type.

When a [job runtime owns the work](measurements.md#lifecycle-sources), it decides supervision, priority and job completion. The binding takes only the authority needed for this operation. Return evidence about this call to that runtime. Reuse its cancellation and capacity controls where they cover the actual work. A retry or callback does not need its own job just to keep a resource alive.

Direct dispatch needs no registry, scheduler or heap allocation of its own. UI clients render outcomes without starting work during rendering.

### State and lifetime

**Proposed design.** Store each fact once with the owner that can tell when it expires. Compile fixed choices into the call. A direct synchronous call needs only local variables for selection.

| Lifetime | Owner and minimum state | What ends it |
|---|---|---|
| Generated operation | The generator links the [contract](compatibility.md#one-owner-per-fact) to permitted implementations, their dependencies and fallbacks. | The target, contract or set of shipped routes changes. |
| Shared acquisition | The loader owns the pending attempt and release action. Key observations by dependency and scope. | Transfer to an authorized owner or release after last use. |
| Waiter | Keep this caller's permissions, deadline and cancellation. For alternatives the selector also tracks this caller's remaining routes in order. | Delivery or withdrawal ends this wait alone. |
| Open binding | Each method references its prepared calls. Each call pins its instance. The binding holds one release obligation per owned acquisition, even when several methods use it. | Invalidation blocks new calls. Existing users keep their owner through release. |
| Borrowed range | The binding ties the range to a live allocation in a native address space or [specific Wasm memory](compatibility.md#wasm-bindings). | The owner ends the borrow. A JS view can expire earlier. |
| Pending call | The call owner keeps [logical inputs](#what-survives-a-refusal), budget, cancellation, progress and [effect status](#when-another-attempt-is-safe). Keep failed steps only for recovery or diagnostics. | End each wait once. Own outstanding work through [cleanup or transfer](#closing-with-work-in-flight). |
| Invocation | The selected adapter supplies arguments, scratch space and [readable outputs](compatibility.md#which-values-can-be-read) for this entry. | Reclaim after last access. Only explicit results and outstanding obligations pass to the next step. |
| Accepted work | Keep any receipt with the [prepared call](compatibility.md#foreign-calls) on the accepting binding. Collect and cancel there. Track the reply and any returned handle separately. | Confirm consumption, release or transfer for each. Isolate resources if ownership is uncertain. |
| Live handle | The issuing binding pairs the key with its [owner](#handle-arguments). Each admitted call keeps all its handles alive. | Close stops admission. Release after the last use. A confirmed transfer moves ownership. |

**Represent a pending attempt by what it can still do.** Before submission it holds the prepared call and reservations. Refusal ends that attempt after rollback. Acceptance replaces the pending submission with the executor's receipt or direct result. Unknown acceptance keeps the original owner and blocks resubmission. Never construct an accepted result from cancellation, timeout or a wake.

Track effects independently of that transition. Use a single status for one atomic effect. When effects can separate, keep each producer-confirmed position or result. A pull can commit an acknowledgement and fail to deliver the next event. A later refusal cannot erase an earlier write. Keep cancellation, delivery and outstanding releases beside the attempt only where their lifetimes differ.

**Match completions to attempts.** A call can survive a refusal, so its identity alone cannot identify a submission. Use the existing callback identity where it suffices. For recycled slots match the owner and generation too. A shared wake only signals that the queue may have work. Match each completion in the queue independently. A direct return needs no lookup.

**Session read.** Keep the operation name and live handles until the selected binding resolves the [command and decoder](compatibility.md#foreign-calls). Reducing the stream's previous entry to a number earlier loses its owner.

Before entering the producer, reserve the [pending call](#closing-with-work-in-flight) against close and record the selected binding there. A receipt can arrive after cancellation or replacement. Attach it to that same call on acceptance. A clean refusal ends only that attempt. Recheck all owners and admission before dispatching elsewhere. An exception during submission cannot release a reservation for work that may still be running.

Interrupt the last method lookup with cancellation and with close of each input owner. Require zero native entries. Lose a receipt after entry. Check that the outer caller cannot replay the effect and close cannot free a live input. Reject delivery after reply release and count the separate reference release.

An async submission must return a fresh nonzero 32-bit unsigned call ID on that port. Corrupt the receipt after native entry, then withdraw. Never send cancellation to an unverified ID or replace a pending recipient. Check that the earlier caller still receives its own answer.

The selected adapter translates the wire receipt once. Only explicit refusal can allow [another submission](#when-another-attempt-is-safe). A throw during invocation or malformed receipt leaves acceptance unknown. Stop. On acceptance, use that prepared call for decoding, cancellation and release, even after replacement. Never look up the current binding to finish old work. A retained batch or frame has already run. Collect or discard it.

## What callers see

Start with client code. Name the domain action so every option preserves its meaning. Use distinct types for distinct actions instead of Boolean switches. Derive representation, size, transport and cleanup. Preserve promised synchronous calls even after asynchronous open. Expose sessions only for continuity or explicit ownership.

For new fallible calls use Rust `Result` and an inferred TS union `{ ok: true, value: T } | { ok: false, error: E }`. Preserve existing error conventions. Check [invocation safety and domain validity](compatibility.md#who-rejects-a-call) at their respective owners. Branch on stable tags across realms. A valid negative answer is success. Never turn unavailable transport into empty data.

Generate only outcomes the operation permits. When [loss](#how-a-call-chooses-its-path) is possible, distinguish exact and reduced answers in the result type. Require the specific loss on the reduced branch. Failures carry a [permitted reason](#release-exposure), effect status and safe next action. Only a failure that preserves a usable value can carry it. Exclude retry from uncertain commitment. Neither warnings nor optional unrelated fields can express these dependencies.

**Only the call owner settles the result.** Derive it from the [producer outcome](compatibility.md#proposed-operation-model), delivery and outstanding releases. If required cleanup fails after a valid read, report failure without erasing a committed effect or authorizing replay. Retain a usable value in that failure only where the contract permits delivery and the value survives cleanup. Never hand out an invalid borrow. For a result already delivered, report a later close failure through its owner. Do not settle the call twice.

Keep pointers and transport choices out of domain calls. A loader can constrain construction to one permitted route. Expert controls may narrow authority or request richer delivery. Name irreversible effects explicitly, support preview where meaningful and require explicit commitment. Treat types, order, timing guarantees, errors, ownership and defaults as observable.

Group exports by caller need. Use a TS subpath or Cargo feature where clients need independent inclusion. Excluded features ship no code. Include permitted fallbacks in the [exposure review](#release-exposure) even when they never run. Initialize only what the call or its promised recovery needs. Keep private helpers with their users. Never create an empty counterpart. Keep Rust layout and span checks usable under `no_std` without allocation or a host.

## What to share

**Who owns the rule?** Change one permission, preference or lifetime in a real call. If the same rule still works, the library owns it and its failure cases, even with one caller. Ask the application only for constraints the library cannot infer.

Keep the requirements fixed and disable one dependency. Preserve every permitted result the local call can deliver safely. Compare the simplest local version, including configuration and error handling. If the caller still makes the same choice in a callback, the library has only moved the loop.

**What needs to be public?** Show the client call that fails or forces callers to duplicate policy without the export. Try the host facility, a narrower answer or an existing operation first. Check success, failure and cleanup. [Required compatibility](compatibility.md) needs a working client even without a local adopter.

**Separate ABI facts from execution.** A producer supplies symbol names, wire shapes and the meaning of refusal. The package interprets those declarations, matches a submission to its owner and uses that owner through cleanup. A unique symbol does not make the protocol application code. Count a loader once across wrappers and transports. Repetition alone justifies no new export.

Each generated service keeps its pending calls and releases on the library that accepted them. Keep permission choices in the application. A delivery check must fail if the installed call path is withheld.

**Did callers adopt it?** Trace each ordinary call to the [installed package](#package-adoption). Require the new capability or removal of the local decision. Disable that decision at one importer at a time. The caller must not make it locally. A permitted independent fallback can still succeed. Trace which route delivered, its effects, cleanup and next use. Vary availability and the first caller where they change selection. [Disabling the entire package](measurements.md#recovery-across-callers) hides bypasses. For generated clients repeat generation from clean inputs. A local fix alone cannot prove adoption.

Include every affected consumer's [handle lifetime](#who-cleans-up) in that comparison, even where disposal stays local. A shared selector can choose a compatible library for a new call and still invalidate a live handle by moving it to another instance. Preserve access through different transports when they demonstrably share the same state and lifetime.

## Opening a binding

**Only the acquiring adapter can certify a clean refusal.** A loader can throw [the same error](measurements.md#construction-and-generated-bindings) before acquisition or after a lasting write. The [existing helpers](../README.md#when-fallback-is-safe) receive no distinguishing fact. Preserve their compatible uses. Never nest their two-route calls inside recovery. The inner helper can retry before its parent sees the failure.

### From installation to the ordinary call

**Bind once at the client's entry point.** Use its [typed exports or generated checks](#resolving-the-interface), permitted implementations in preference order, lifetime and reporting policy. Resolve deployment facts there. Import without host I/O. Keep project names, paths and domain conventions in that client. The installed library supplies the host operations, selection and rollback. Fixed builds call one adapter directly. Async setup or rollback requires async open even for synchronous methods.

Each private typed adapter declares its prerequisites and producer protocol. Give it only the resolved inputs and authority for one attempt. It binds the requested members on one instance and returns an [acquisition outcome](#acquisition-outcomes) with ownership and release. Never retry inside it or turn failure into absence. Sync and async factories share these decisions. Only the latter may suspend.

Separate a producer's projection from loading. A projection receives the acquired exports and returns just the methods it promises. It cannot grant a retry by throwing. Only return an explicit mismatch after a side-effect-free compatibility check on a producer whose initialization permits abandonment. The adapter still owns rollback. The application supplies no open or cleanup loop.

Keep the fixed route usable by itself. Compose alternatives before choosing lifetime. A cached reader retains the outcome for its installation. A fresh service admits calls until close and owns its release. A new installation represents a new generation. A fresh open alone cannot undo native registration.

**Cached host.** `backendMetadataSupport(id)` and `backendMetadataSupportMatrix()` borrow the same binding as other services. Share the process file check across constructors and direct readers. Keep the [open outcome](#execution-and-lifetime) private to its JS environment. [Warn once](#what-callers-see) on recovery. The application keeps its domain and error conventions.

Both routes capture the [two readers](measurements.md#metadata-reads) together. Run only the requested reader. Pass the whole key through the existing string conversion. A null-terminated key can select the wrong entry. An echoed key can merge distinct inputs. Never use it to identify the request. Parse JSON only for the matrix, which omits detail fields. Return a fresh answer because callers can mutate it.

**Fresh bridge.** Each `await openBridge()` resolves the files anew. On success call `value.plain(id)` and `value.evaluate(batch)` synchronously. Close on every exit. If work and close both fail, retain both causes in that order. A throw from `finally` alone hides the work failure. A fresh service can borrow a cached host. One label covers both methods.

The addon binds `plain` directly. FFI binds a byte writer plus conversion. Both require a compatible [batch ABI](measurements.md#binding-identity) and a way to finish held replies. The client needs no ABI branch, retry, error relabeling or partial-open cleanup.

The [result](#what-callers-see) wraps the service even on async success. The process owner retains the release action and lends only the declared interface. Omitting `close` in a TS type would still expose it in JS. A fresh service owns one admission state across its methods and any acquisitions transferred to it. Closing it twice has the same effect as closing it once. A borrowed addon survives both.

**Handoff is the last check.** After any user code or yield, check that the attempt still owns the slot, the instance is current for this request and the recipient remains authorized. Publish without another callback in between. If handoff fails, unwind the unpublished acquisition. A clean inner refusal cannot authorize a retry until the enclosing owner has also accounted for its effects and releases.

### Resolving the interface

**Validate the interface promised to every borrower before publishing a binding.** A standalone client declaring just the two readers needs no other exports. For the shared host check the [whole interface](measurements.md#binding-type-differences) once even when metadata triggers the open. Reuse the captured readers without a second loader or cache.

Filter by permission and known prerequisites before probing. Cover every [required member](compatibility.md#proposed-operation-model) and its promised recovery. A lazy operation must specify how it reports unavailability.

- **Fixed host.** Call its adapter directly.
- **Interchangeable hosts.** [Rank](#how-a-call-chooses-its-path) whole offers. If only the addon supports batches, a bridge promising one transport must use it for conversion too.
- **Separate choices.** Resolve independent groups separately. Intersect shared transport and [state owner](#handle-arguments) requirements across their users. Check overlapping constraints together before committing. A common transport and a common owner can each exist without a route offering both. Rank viable combinations, keeping only current choices and remaining alternatives.

Hold acquisitions privately. On [clean refusal](#acquisition-outcomes), keep usable prerequisites and release abandoned resources before their dependencies. Uncertain effects or rollback failures stop selection. Recheck admission, owners and protocols on the actual instances. Publish the entire interface together or unwind. Close stops admission through every entry and releases each owned acquisition once after its last use.

The native adapter owns the library from successful load until it returns a service with a release operation. During that interval the selector has nothing to close. Cover symbol reads, fingerprint checks and method construction with the same rollback. If close also fails, preserve both causes in order and forbid retry.

**Keep the promise independent of the candidates.** Inferring requirements from available exports makes a missing one invisible.

| When | Evidence and decision |
|---|---|
| Authoring | Use [operation references](compatibility.md#proposed-operation-model) or the caller's typed exports. Check call and construct signatures independently. A producer declaration can offer [more keys and weaker types](measurements.md#construction-and-generated-bindings). Reuse the producer's codec or an existing checked adapter. Where neither establishes the promised type, require a checked mapping or reject the binding. |
| Opening | Capture each declared member once, sharing parent lookups. Preserve method receivers, including static factories. Omit absent optional members. Check present ones before exposing them. Check shared ABI facts once per instance. A property check alone proves neither signature nor protocol. Keep extra keys and mutable host slots private. |
| Calling | Check admission even through detached methods. Check invocation safety before narrowing. Never pre-read a [receiver-owned field](compatibility.md#converting-once) for validation. Check untrusted replies before delivery. A malformed reply fails the call and cannot restart construction. Extra exports confer no authority. |

**Use one source for the export check.** For a TS interface alone, derive the check at build time from the resolved client type. Follow inherited keys and declared static factories even on callable values. Stop before parameters, return types, data values and synthesized prototype links. Check instance obligations when the instance arrives. Emit only the checks and captures the adapter needs. Keep the compiler and any intermediate description out of the shipped client.

Use one checked project per client configuration. Keep the client's resolution settings. Enable semantic and declaration checks for generation. Use the existing program on TypeScript 6 when it meets those conditions and the [async project API](measurements.md#general-binding) on the tested TypeScript 7 hosts. Close owned sessions on failure too.

Start at the requested declarations. Follow their imports, aliases, augmentations and bases through the compiler, including unresolved edges. Check diagnostics there before using the member list. [An inherited method can disappear](measurements.md#general-binding) without an error in the importer. Stop publication on failed resolution, invalid contract types or compiler failure. Check optional presence before narrowing values for role inspection. Compile the adapter against the promised type.

Where typed binders already describe the interface, infer it directly. For a separate contract `T` of export keys, check the binders with `[K in keyof T]-?` and derive optional presence from `{} extends Pick<T, K>`. An [optional export still needs a binder](measurements.md#construction-and-generated-bindings). A required key allowing `undefined` must exist.

**Validate construction without creating a resource.** For a dynamic `new` member, use the candidate only as `newTarget` in `Reflect.construct(probe, [], candidate)`. Reuse a private constructible proxy whose construct trap returns a fixed object. An ordinary probe can read the candidate's [prototype](measurements.md#construction-and-generated-bindings). Neither probe proves the real call will succeed. Never run a constructor or `.open` to check availability.

At actual construction, enforce admission and keep the host alive through the child's last use. A throwing getter during lookup or a failed construction after entry follows the producer's effect rules. Never recast either as a missing key.

#### Matching a call

**Finding every export still leaves its types unchecked.** Match each call and construction against the [producer and actual caller](measurements.md#binding-type-differences) at build time. Check [dynamic signatures](compatibility.md#typed-and-dynamic-calls) when binding them. Keep full paths in diagnostics and count distinct roots. A broken static method can also invalidate its parent.

Before substituting an implementation, compile the whole call through the packed API. Keep the name fixed. Narrow a method argument, drop an optional position and return a promise to a void caller. [Strict TypeScript can accept all three](measurements.md#installed-binding-clients). Require rejection and keep a wider compatible input working.

| Difference | Decision |
|---|---|
| Argument types | For each supported signature, pass the client's whole argument tuple to the producer, including optional and rest positions. Credit an existing conversion only on paths that use it. A public binding must still accept every promised input. |
| Readonly arrays or enum literals | Derive the input type from how the producer reads it. Allow a readonly sequence for a reader that only consumes elements. Accept the exact strings the enum reader recognizes. Apply both inside records. Preserve writable outputs, byte views and handles. |
| Bytes or missing fields | Reuse the prepared range and the codec's absence rule. Copy once when required for ownership or a snapshot, even if the host accepts the original view. Keep omission distinct from null unless the reader equates them. |
| Wider result | Check the producer result against the client, including settlement and nested fields. Follow the actual JS writer through task wrappers. Bind serialized values to the [writer's definition](compatibility.md#shared-types-in-installed-calls). Validate narrower tags and unknown replies where the writer gives no guarantee. |
| Returned service | Apply the same argument and result rules to its methods. Reuse its binding wherever it appears. On failure release only what the call acquired. Pass the original handle back through its [owner](#handle-arguments). |

Reuse a direct binding where these checks suffice. Generate only the missing conversions. Reject an unsupported promise before publication. A cast, a matching export name or a narrower set of calls observed today cannot establish it.

**Keep the native prototype and `new.target` behavior when the host enforces the full contract.** Where JS must restrict access, use a separate public class with a private native instance. Check admission on construction and each method. Sharing the [host prototype](measurements.md#binding-type-differences) exposes the original constructor even after close. If native identity is promised, enforce the checks at the producer or supply an [automated migration](#package-adoption) before changing that guarantee.

#### Publishing the service

Check the batch ABI before publishing either method of a combined bridge. Skip it for conversion alone. A failed match on a borrowed host says nothing about the effects of acquiring that host.

The adapter may certify refusal after read-only discovery confirms a missing file. Validate the result once into local values. If discovery can run caller code, recheck admission before opening even on a fixed route.

Reject promises as ready bindings in types and at runtime without [reading `then`](measurements.md#loader-type-checks). Keep the binding inside the result through **every** promise resolution. Returning it bare can run [its `then` getter](measurements.md#construction-and-generated-bindings) after acquisition. Unwrap synchronously at the point of use.

Each route has a stable label and references shared prerequisites by identity. Two constructors on one host can acquire different resources. Use [the dependency owner's outcome](#binding-and-execution) directly. An empty entry means untested. A current refusal blocks only dependent routes. A failed or malformed check stops selection. An optional error callback [loses the distinction](measurements.md#construction-and-generated-bindings) between a skipped route and a failed open.

**Keep permission separate from availability.** Omit a forbidden probe. A missing runtime facility can rule out a route before construction. An available module can still [deny the operation](measurements.md#runtime-permissions). A cached handle can remain callable after revocation. Check live authority before use, including on cache hits. Keep responsibility for earlier releases. After entry, even an access error needs the adapter's account of effects and cleanup. Never classify it by message. Revoking one route leaves independent permitted routes eligible only while the call itself remains active.

Keep submission outside the loader. Retrying construction could otherwise repeat accepted work.

**Own each resource as soon as acquisition succeeds.** Before the next fallible step, keep the resource and its release action together. A local variable suffices for one handle. Transfer responsibility at registration or handoff. A failed factory must leave a registered host with the runtime.

Rust hands off all objects when the reply arrives. If JS cannot register one wrapper, return that handle and every other handle in the undelivered reply, including later fields. Check native ownership before garbage collection or port closure. Keep a previously delivered sibling usable.

When a wrapper consumes a handle, release it after its last operation settles, even if the caller keeps the wrapper. A terminal failure must stop queued uses and preserve both the failure and any release error. Closing the handle at submission can invalidate earlier work. Waiting for garbage collection can retain an unusable resource indefinitely.

**Sharing a host does not make its results shareable.** A factory can lend a cached service or create an independent owner on each call. End a borrow without closing the service. Keep a fresh acquisition with its attempt until handoff. Never cache it as the host's result or unload a shared host to undo one failed factory.

Construction itself can [change shared state](measurements.md#shared-dependencies) before a wrapper exists. A native constructor can replace a process reference and then fail to return a usable object. Dropping the new object need not restore the old reference. Without proof of safe rollback, stop even when another route could construct the same type.

On failure, release dependents before their owners. If a callback might still run, keep its library alive. Finish independent releases even if one fails. Return every cleanup failure with the original cause. A failed close after a successful schema read also stops selection.

Count effects from initialization itself. [Resolving a missing native symbol can run an initializer](measurements.md#native-initialization). A [Wasm module can write imported memory before its start function traps](measurements.md#wasm-ownership-and-initialization), even without a host callback. Check for lasting changes as well as leaked resources. Closing a binding cannot undo a published write.

For a caller-supplied route list, capture the ordered identities once from own data properties before opening anything. Reject missing, unreadable or accessor slots without calling getters. [Reading the first getter can replace the second route](measurements.md#construction-and-generated-bindings). Ignore iterators, inherited values and subsequent changes. Proxies can intercept descriptor reads. If the list is untrusted, check its identities against the application's permissions before any probe.

**A fixed factory owns its one attempt directly.** Keep the acquisition and release action together until transfer. If validation or handoff fails, release once when safe and preserve both causes. Return the same ready, refused or failed decision to the parent. A fixed route removes local choice but an outer caller can still retry.

**Track acquisition and method choices separately.** Give each distinct acquisition a local slot. Mark it visited for this request before opening or joining. Two branches can reuse one acquired host. Fresh acquisitions have distinct slots even with identical arguments.

Each request owns its remaining combinations. A clean refusal identifies what to exclude and for how long. Missing file removes its dependents. Incompatible batch protocol removes only implementations requiring that protocol. Two otherwise usable methods on unrelated tables rule out only that pairing. Treating every conflict as a failed host can eliminate the only valid combination.

Resume at the first affected choice. Keep reusable dependencies while any live alternative needs them. Never revisit a released acquisition as though it were live. Neither joining a [shared open](#execution-and-lifetime) nor trying another combination resets the request's budget or authorizes another acquisition of the same slot.

Keep ordered steps for diagnostics. Refer to reused observations and preserve causes by reference, even if identical or nested. Never reconstruct retry rights from this history or hold a live binding just to explain a choice. Only **Entered** counts as a loader invocation.

- **Blocked.** Record the failed prerequisite. Skip only routes that require it.
- **Check failed.** Record the check and cause. Stop.
- **Reused.** Refer to the existing outcome. A cache hit runs no loader.
- **Entered.** Record the route before calling the adapter. Attach its outcome and any rollback failures to that entry.

### Acquisition outcomes

| Private result | Selector action |
|---|---|
| Ready with a borrowed instance and its owner, or an owned instance and its release action | Transfer the borrow or ownership to the enclosing factory. On abandonment end the borrow or release the acquisition once. |
| Refused with the failed requirement, cause and validity scope | Consider unaffected choices while active. Only the acquiring adapter can certify that no release remains due and no effect or uncertainty makes retry unsafe. |
| Failed with cause, effect status, rollback failures and any unresolved ownership | Stop. Keep all causes. Isolate resources still at risk with the owner that can reconcile them. |

An adapter owns its acquisition until handoff. Check readiness and the [receiving schema](compatibility.md#foreign-calls) before returning success. Stop on an unclassified throw, rejection or invalid outcome. If the adapter cannot account for initialization effects or release, it must report failure. A late result cannot replace a settled one. Release any separate late acquisition once.

**Keep sync cleanup synchronous.** Infer the release function before checking its return type. Allow `void` for sync and `void | Promise<void>` for async. [Widening can hide a promise](measurements.md#loader-type-checks). Translate native release failure to an error. Require `undefined` on return or after awaiting async cleanup. Otherwise stop with uncertain cleanup, observe any late rejection and never repeat release.

Carry the stop decision on the error that reaches the caller. A pending method, a failed close and a combined call and close failure can all escape after successful startup. Rethrow each through an outer selector with a working alternate and require zero alternate entries. A diagnostic alone cannot prevent replay.

**Return a decision with the failure**, including for a [forced inner route](measurements.md#wasm-ownership-and-initialization). Report refusal only when every permitted route either lacks a known prerequisite or has a clean refusal, including reused results. Propagate failure immediately.

The parent uses that result directly, including on [first submission](measurements.md#construction-and-generated-bindings). After refusal check [input availability](#what-survives-a-refusal), effects, cleanup, cancellation and budget before trying an independent alternative. Never infer permission from an exception, absent value or history length.

Pass the outer call's [remaining budget and choices](compatibility.md#proposed-operation-model) through nested opens. A fresh call gets its own choices, subject to still-valid cached outcomes.

Failed cleanup stops the current call. While ownership remains uncertain, isolate the affected resource. Preserve the [acquisition outcome](#acquisition-outcomes) through the cache and every enclosing factory. A service lookup returning only “unavailable” lets the next loader turn failed cleanup into permission. A caller entering an independent route directly can still use it. Expire a clean refusal with its observation. A process pinned to one generation cannot pick up a file replacement mid-run.

### Reporting and compatibility

Keep the original failure through synchronous rollback. Run every independent release even if another fails. Check the actual return before discarding it. TypeScript accepts async functions in void slots, so a successful call to a closer alone cannot prove completion. A pending close blocks fallback.

Report the selected route at the scope of its promise. A mixed binding has no single transport label. Give the trusted loader client the steps leading to selection or failure. Leave bindings and loader closures with their owners. Derive `recoveredFrom` from the recorded steps. For multiple failures, build a fresh aggregate in step order. [Two causes can belong to one open](measurements.md#construction-and-generated-bindings). Include each attempted route and safe reason in the top-level diagnostic for clients that print only that message. Apply [disclosure limits](#release-exposure) before reporting outside that client.

**Publish before warning.** Store the complete outcome and mark any one-time warning as issued before formatting or reporting it. Run both outside acquisition and contain reporter exceptions there. A [warning can reenter the caller](measurements.md#construction-and-generated-bindings) or throw. Neither may lose the binding, restart selection or block delivery.

Format warnings from trusted route labels, failure codes and remedies. Keep original causes for inspection. Never read their properties, traverse prototypes or coerce them.

Keep direct factory signatures independent of the selector. Preserve existing exports for compatible callers. Use distinct named imports for incompatible contracts. An [old helper](measurements.md#construction-and-generated-bindings) can accept a returned refusal as a binding. [Migrate](#package-adoption) only proven clean refusals automatically. Flag uncertain cleanup. Removal requires a separate maintainer ruling and automated migration for all affected callers.

Report the [failed dependency](measurements.md#shared-dependencies) at its actual scope. In the separate-loader comparison, the general loader and direct schema reader share a process-owned file check. A failed file blocks both. A clean shim refusal still allows direct schema FFI. Denial of their shared FFI runtime blocks both FFI paths. A successful read does not say which path will [accept work](#state-and-lifetime).

For the [host-value comparison](measurements.md#runtime-permissions), key dependencies by what actually loads. Bun's host values require both FFI and an addon shim. Generated services and direct batch FFI need no addon. Node's linked values require FFI, the matching module ABI and an active environment. Before registration, unwind the bridge then the library on clean refusal. Successful registration pins both to that environment even if creating or validating exports fails. Cache that failure without registering again. Never share JS exports across environments.

### Runtime coverage

Trace the [installed caller](measurements.md#installed-binding-clients) before selecting dependencies. The generated metadata readers and catalog share one service. The [older host-value comparison](measurements.md#runtime-permissions) tests different dependencies. Order alone establishes neither speed nor a requirement to migrate.

Identify a skipped call by runtime, execution context and failed prerequisite. A worker can repeat its parent’s skip. A missing launcher at one path says nothing about other installations.

Try the actual build before attributing failure to a host feature. A feature probe cannot establish the outcome. A compilation error must stop selection even before effects. Check recovery separately with a valid build that explicitly refuses the requested signature.

| JS host | Cached metadata | Fresh batch bridge |
|---|---|---|
| Bun | Direct FFI in production. Development prefers FFI, then Node-API. | Direct FFI without a shim, then Node-API. |
| Node.js | Development prefers Node-API unless the service needs an immediate callback. Check enabled FFI independently. | Node-API, then enabled FFI with this bridge's 64-bit size mapping. |
| Deno | Exercise borrowing with a portable installed reader. No metadata deployment assumed. | Node-API, then Deno FFI. Check the grant for each file separately. |

On each host exercise fixed and selectable acquisition, sync and async setup, independent release and [both Wasm directions](compatibility.md#wasm-bindings). Cross only legal combinations. Keep a negative control for an unavailable route. A forbidden route gets no probe. A permitted route denied by its host gets the actual failed step. Never widen permissions or prompt to make a fallback work. Separate discovery, initialization, symbol resolution, protocol checks and first use in the [evidence](#selection-and-recovery-checks).

On Deno check the current `ffi` grant for the resolved file before opening or reusing either native route and before new work enters it. Use `Deno.permissions.querySync` at synchronous admission. Treat `prompt` as unavailable. [Even a fresh addon service can succeed after revocation](measurements.md#runtime-permissions). This check governs new entries. It cannot stop code already running.

On Node a generated service with a port needs worker permission as well as carrier access. Check both before loading. A worker blocked in native code can prevent process exit even after `unref()`. With revocable FFI access, request one wait at a time while answers are outstanding. Drain before rearming. After the last answer the worker must be able to exit without another FFI call. Revocation can prevent explicit cleanup. Never count process teardown as a successful native close.

Permission checks cannot guarantee worker creation. Once Rust returns a port number, close that port if listener setup fails. Keep the host callback alive until Rust stops signaling it. Retain the setup failure if cleanup also fails.

Separate permission to load the exact binary from permission to inspect it. When only loading is allowed, [omit optional file discovery](measurements.md#runtime-permissions) and use the exact filename. Losing discovery also loses evidence of pre-entry absence. Stop on load failure even when a missing file seems likely.

Keep slow discovery, compilation and loading off a latency-sensitive loop. Prepare a synchronous binding on its owning environment before serving requests or run the whole operation on a worker when async delivery is allowed. A prewarmed success cannot establish cold-call responsiveness. Include setup in [the cost](measurements.md#avoidable-work).

## How a call chooses its path

Use a local answer only while its owner can establish permission, the requested snapshot and every required effect. Equal bytes cannot replace a fresh read or an acknowledgement. Otherwise compute just the requested result where the data lives. A count need not move a tree. Batching saves crossings but may delay the first useful answer. Compare complete calls, including work displaced to later reads.

1. **Derive only reachable paths.** Use the [authoritative declaration](compatibility.md#one-owner-per-fact) for each fact. Compare compatible combinations of implementation, representation, transport, execution and delivery. Ranking transports alone can discard the only viable combination.
2. **Check the whole path.** Apply permissions and disclosure limits before probes or loads. Match each step's output and lifetime to the next through disposal. Exclude paths that can break a guarantee or lose more than the application allows across all steps. Preserve capacity and input for promised recovery. Reject infeasible paths before consuming input. [Discovery, permission and binding can disagree](measurements.md#runtime-permissions).
3. **Preserve the richest permitted answer.** For each feasible path, derive the guarantees that survive every step. Respect the caller's fixed choices. Among delegated choices prefer an answer that preserves everything another offers and more. Permission to lose information on fallback alone cannot make that loss preferable for speed.
4. **Compare costs only where the choice is delegated.** Bind invariant choices once. Use existing form, size, destination capacity or pressure only when they can change the decision. Use [measured rankings](#binding-and-execution) within their scope and a validated compatible path elsewhere. Dispatch directly with one eligible path.
5. **Recover within the same call.** Exclude only the failed dependency at its actual scope. A missing addon can leave standalone FFI usable. A stale shared library invalidates both bindings to it. Try each eligible alternative once per unchanged state. Further attempts require progress and remaining budget. Return a typed reason on exhaustion.

Keep the affected promises on each result case. Two steps can each lose one field and together lose both. Check the combination against the operation's allowed outcomes. For incomparable answers, use the application's stated priorities or equivalences. If neither decides and the difference matters, report the missing choice before effects. Counting fields cannot decide whether order or freshness matters more.

**Report what the caller lost.** Compare what each step delivered with the operation's promises. Keep any permitted loss with the affected typed value or event even on success. An equivalent fallback adds no loss. A first choice can still lose information. Private attempt history and warnings cannot tell the caller what survived. If that is uncertain, report uncertainty and a safe next action without claiming an exact answer or replaying an uncertain effect.

An exact copy preserves any loss already in its input. An exact [snapshot](#delivery-and-observation) can restore current state while leaving a gap in ordered events. Evaluate each reader's promise separately. Never carry a previous call's loss into an unrelated answer.

## Binding and execution

**Proposed selection structure.** Check each prerequisite once while the observation holds. Generate branches for known routes. For dynamic bindings, each ordered candidate references shared prerequisites and the [operation steps](compatibility.md#one-owner-per-fact) it implements. Keep recovery choices at the step that can refuse. A working schema reader need not accept a submission. A single ranking per library loses that distinction.

**Share observations, never a caller's permission.** Store a dependency's outcome at its owner with the generation or event that invalidates it. A route refers to the observations it needs. A failed addon removes only dependent routes. Replacing a shared library invalidates both prepared calls for new work. Existing receipts stay with the old instance.

**Check the whole path before committing.** Work backwards from delivery and release. A fast entry with no legal release cannot win. Discovery itself needs a safe exit. Share a continuation only for equivalent owners, permissions, remaining budgets and loss allowances. Walk choices on demand without storing every combination. Resume after refusal without repeating valid discovery.

**Use one decision for generated and dynamic calls.** The generator removes impossible implementations and emits direct calls for settled choices. For a live choice it emits the remaining offers for the same selector used by runtime declarations. Do not generate a second ranking loop. The selector takes the remaining offers, current constraints and observations. It returns a step or a reason to stop. Only the call owner records entry and spends the reservation before invoking the adapter. Feed the observation back to selection. A retry inside the adapter hides a second entry.

**Separate open-time fallback from per-call choice.** An [open with one fixed label](measurements.md#binding-identity) commits to that label only when the [whole interface](#opening-a-binding) is ready. Use a single prepared call directly. When a synchronous operation needs alternatives that require async setup, finish that setup before publishing the client. Never block on an import or silently turn the call into a promise.

The generated client holds references to that operation's [prepared calls](compatibility.md#foreign-calls). Each stays with its own binding. Recheck permission, liveness and [table access](#handle-arguments) before dispatch. Rank only usable choices. A route needing fresh async setup cannot rescue this synchronous call.

Prepare extra routes only when selection or recovery can use them. Include unused preparation in startup and retention costs. End borrows on abandoned publication once access has stopped.

For equivalent answers within the highest eligible priority, take the first in installation order that no peer beats (no worse on every relevant measure and better on one). Compare against all peers, including later choices. Unknown or incomparable whole-call costs establish no advantage. Never repeat an effect to time it. Cache comparisons only while costs hold and reuse pays. After refusal reconsider eligibility, guarantees and priority. Live feedback affects future calls only. Include [observation and switching costs](measurements.md#avoidable-work) before adding sampling.

For example, minimize two costs with ties in A, B, C order. With A (3, 2), B (1, 4) and C (2, 1), only C beats A on both. Choose B. Keeping A over B and then C over A loses B's priority. Withdraw C and A wins again. The costs illustrate the rule.

Expire refusals independently of [warning suppression](#what-callers-see). A fresh open can retry a repaired file even while its process-wide warning stays suppressed.

Each environment owns its bindings and callbacks. Verify the actual binary, layout, permissions, imports and dynamic lookups before publishing a binding. Isolate uncertain probes. An exported stub can abort. A synchronous caller must never wait on its own event loop.

### Generating bindings

The [operation model](compatibility.md#proposed-operation-model) uses target facts for each selected declaration. A source scan can supply only the function subset below. For conditional or expanded declarations use producer-side facts and checks from the target build. Route [data exports](compatibility.md#exported-data) to storage access before preparing function signatures.

For the [offline generator](../rust/crates/native-boundary/examples/ffi.rs), the consumer selects hosts and symbols once. Rust exports own the signatures. Derive host tables and Rust assertions from that selection. Reject repeated hosts, repeated or missing symbols and ambiguous declarations before emitting anything. Keep generated files with the caller so ordinary builds need no generator checkout.

Build the offline generator with `cargo build --locked --example ffi` in `rust/`. From the consumer root run the resulting `ffi` with the arguments in the generated TypeScript header. Repeat with `rust` in place of the host list for the matching compile checks. Format both outputs in the consumer and commit them together. Include the Rust checks where the selected functions are visible. Functions declared in `lib.rs` resolve from the crate root.

Use only top-level, explicitly unmangled, fixed C signatures. The parser sees source before conditional compilation or macro expansion. `node64` requires a 64-bit target. Check signature drift at compile time, then open the actual artifact under each host's permissions. Check the producer protocol for replaceable files. A type match proves neither symbol availability nor ownership.

The example accepts buffer arguments and rejects raw buffer results. It cannot infer a [bound or borrowing rule](compatibility.md#foreign-calls) from a pointer argument. The adapter must supply both before a call. A generated host table alone cannot establish safe access.

Check scalar and buffer element types against `::core::primitive`. Resolve opaque types in the producer's scope. [An import can change a primitive's meaning](measurements.md#construction-and-generated-bindings) while leaving the host table unchanged. Compile the assertions with the producer before using that table. Require a width change under the same name to fail.

Select by exported name. Rust `r#type` and `type` select the same symbol. Keep the declaration's spelling in Rust checks. Require one own property per symbol in both the JS table and the loaded binding. A literal `__proto__` [can silently disappear](measurements.md#construction-and-generated-bindings).

For C aliases, select the calling thread from the declaration. An inherited JS property cannot choose a worker. Cross a direct and a deferred alias of the same symbol with different signatures and names from `Object.prototype`.

Classify each selected signature once. Keep the Rust spelling and scope, ordered argument types and result. Preserve pointer access and element type for Rust checks. Reject buffer results here because the address alone gives neither bounds nor release authority. Hosts choose only the spelling of an accepted type. For opaque pointers use `pointer` on Deno and `ptr` on Bun and Node.

### Execution and lifetime

**Keep work off the submitting thread.** A worker can wait for a JS callback, so polling it inline can block its own answer. The default pool keeps its workers for the process lifetime. Its count includes outstanding starts. On failed startup, leave the queue with any surviving worker or start. Only the last failure can take the whole queue. At zero workers no task in that pool has ever run. Refuse each unstarted call after releasing the queue lock. A later submission can start a worker again. If workers can retire, this invariant no longer holds. A suspended task needs its existing owner through cleanup.

One task owns at most one executor turn. During a poll, record a wake on the task. Only a pending poll can hand it to another worker. Completion and disposal retire that right before dropping captures, which can wake the task again.

Each live cancellation wait owns one registration. Replace its waker on migration and remove it on drop. Two waits can share one waker and end independently. Release the registry lock before invoking or dropping wakers, since either can reenter.

**Choose storage by lifetime.** A fresh open keeps its attempt local, even across `await`. For a shared acquisition keep one slot on the owner per dependency and generation. Use a field for a fixed dependency. A path alone cannot identify an owner. Two independent opens can use the same file.

**Only the matching attempt can settle a pending slot.** Reserve the empty slot before checking dependencies. Keep it pending across attempts, then publish the binding, clean refusal or failure [before reporting](#opening-a-binding). A displaced completion releases its own acquisition. Reentrant close starts shutdown and returns the pending close without blocking the loader.

On [synchronous reentry](measurements.md#construction-and-generated-bindings), fail the nested call without fallback. A pending open cannot certify clean refusal. Only shared asynchronous acquisition needs a set of live waiters. Keep each waiter's remaining choices, authority and cancellation there.

Share only compatible results and lifetimes. A host slot holds the acquisition outcome and, on success, the live instance. It says nothing about readiness for a particular request. Cache a service only for its interface, policy and generation. An incompatible request cannot evict it or widen its authority. After a shared refusal resume each [waiter](#state-and-lifetime) at its own next choice. Before each probe or open require a live owner authorized for that step. Recheck eligibility before handoff and after a yield before dispatch.

**A shared open must never wait for itself.** Resolve fixed prerequisites in dependency order. Reject a required cycle before entry. Before joining pending acquisitions, check whether the target already depends directly or indirectly on the requester. Record the dependency atomically with the check and remove it when the wait ends. Use the pending entries. A stack of callers misses cycles between independently started opens. Independent observers need no dependency links.

Fail a circular wait without certifying refusal or clearing another owner's slot. Keep independent sharing and alternatives that avoid the cycle. Require adapters to declare waits on other opens they need to finish. A promise alone cannot expose hidden dependencies inside arbitrary code.

The owner receives the binding once. Lend it only to eligible waiters. One waiter cannot cancel another's work. Once accepted, keep the receipt on its original owner through cancellation, collection and release.

The last waiter leaving ends demand from those callers. Only an independently authorized owner, such as a process cache, can still accept the result. Otherwise stop new attempts, request cancellation where supported and release any late acquisition once. Keep cleanup failures with the open's owner even when nobody awaits the answer.

For server reads, start at the requested data. Verify that Rust exposes the domain operation. A working codec proves only conversion. Keep server-only bindings out of client builds. A request can end before its worker finishes, so cancellation must release that request's resources without invalidating another request's work. Derive reuse from the actual worker lifetime.

Scope cached facts to the environment, runtime, artifact generation and policy. A binding can open yet reject one configuration. That refusal says nothing about other configurations using the same loader. Release rejected candidates before fallback. If release fails, preserve both causes and stop. A usable alternate cannot clean up the first binding.

Temporary pressure expires with its cause. Invalidate on replacement or close. Prefer memory only. Persist nothing unless an explicit need outweighs invalidation, privacy and recovery costs.

Choose the implementation (local JS, native or [Wasm](compatibility.md#wasm-bindings)) separately from where it runs (calling thread, worker or isolated process). For native code, check Bun FFI, Node-API, enabled Node FFI or Deno FFI as applicable. A shim needing an addon fails an addon ban. Wasm alone guarantees neither isolation from imported state nor responsive execution.

Check [state shared across calls](#handle-arguments) before ranking routes. Keep collection and disposal with the accepting owner.

For [calls into JS](#native-calls-to-js), check the return path before dispatch. A one-way wake cannot supply a synchronous answer.

A worker can use a synchronous binding for longer work when the caller permits asynchronous delivery. Never turn a promised synchronous return into a promise. For asynchronous work submit briefly, bound outstanding work and support cancellation. An async wrapper around blocking work still blocks.

For C calls that lend buffer addresses, keep one pending entry per accepted message. A refused post owns no entry or event-loop reference. A worker error can precede its last access, so retain the cause and wait for exit before releasing unanswered loans. Reject those calls without replay even on exit code zero. A new worker may serve new calls only.

Account for bursts across calls, conversions and callbacks. Move work exceeding 2–3 ms off the loop or split it into cancellable steps that yield. Target frames under 4 ms, preferably 2 ms. Warn above 8 ms of continuous blocking and treat over 32 ms as an error. Frame budgets do not license a blocking native call.

Batch related I/O, fuse passes and share equivalent work only when effects, isolation and cancellation permit. Parallelize independent work where contention will not erase the benefit.

**Narrow authority and limits on every branch.** A retry, callback or child can use only its delegated permissions and remaining time. Keep the earliest applicable deadline on the owner's monotonic clock. Admission, setup and waits all spend it. Across unrelated clocks pass only the remaining duration. Keep enforcing the original deadline because transit also takes time. Expiry requests cancellation. A checkpoint bound says nothing about when a blocked worker will run.

Charge attempts and work against [one budget](measurements.md#lifecycle-sources). Reserve known item and byte costs before expensive conversion. If size emerges during conversion, reserve each increment before retaining it. Two children can each fit the limit and exceed it together. Return unused reservations on refusal or interrupted preparation. Charge accepted work until the corresponding use ends, even if a waiter leaves.

Race or combine results only with defined acceptance, aggregation, conflict resolution and commit authority. Safe retry after refusal does not establish safe overlap. Never race uncoordinated mutations. Keep each outstanding attempt distinguishable until its last use. A winner, first error or abandoned wait leaves the owner responsible for draining the others, including late replies. Cancel losers. Transfer responsibility only when the successor accepts it.

### Ordered operations

Preserve [promised order across methods](measurements.md#ordered-commands) that act on the same state. The operation declares which owner orders it, when inputs are read and what lets the next call start. A mutex prevents simultaneous writes but cannot recover submission order. Ordering replies alone can hide a reversed mutation.

Use the owner's existing queue. Where the binding must provide ordering, queue references to [admitted calls](#closing-with-work-in-flight) on that owner. Keep a retry in its original position. A rejected conversion ends only its own turn. An abandoned wait cannot advance the queue past work still capable of changing the next result. On uncertain progress, stop dependent dispatch until the owner can establish what took effect. Independent owners can proceed.

For a session that reads commands at dispatch, [convert once](compatibility.md#converting-once) inside its turn. For a promised snapshot, capture at submission. An ordered cancellation command can acknowledge a request and leave the terminal result for a later poll. A stop needed to unblock an active call must reach that call independently.

### Native calls to JS

**Choose delivery before registration.** Match every thread the producer can use to the [answer it needs](compatibility.md#proposed-operation-model). A callback can run inline during setup and later on a worker. Use one pointer valid for both. Where delivery differs, the native entry dispatches by owning thread and environment. Never hold a lock or exclusive borrow across reentrant JS.

Until argument conversion succeeds, the invocation owns even callbacks intended for retention. Reject a later argument and count live registrations before closing the library. A nested successful call must keep its own registrations.

| Producer needs | Proposed delivery |
|---|---|
| An answer before return | On the owning JS thread use an ordinary direct callback. On a foreign thread use a host that returns the answer there or a native bridge that waits for the matching JS reply. Only the foreign caller may wait, and only if JS can progress independently. |
| A reply later | Post the request to the owning environment. Return acceptance only as the producer defines it. Complete by request identity. |
| A notification | Call directly where allowed. Otherwise post the event or wake the owner to drain already published events. Coalesce wakes only where the underlying events remain available. No reply slot. |

[Bun's thread-safe callback](measurements.md#callback-delivery) can wake JS even when its declared return never reaches C. Use it for posting only. Deno's thread-safe callback can return directly to the waiting native thread. Keep joins and blocking withdrawal off the JS thread. Refuse before entry if the only delivery would wait on itself.

**Node FFI callbacks require the registering thread.** Reuse the binding's [wake path](measurements.md#callback-delivery). On a supported Node loop, publish the request before `uv_async_send`. Serialize send against close and free the handle in its close callback. Post through Node when raw callback entry cannot guarantee promise progress. A posted turn still owns its JS target.

One wake per receipt can identify it directly. With a shared wake, drain pending requests from their owner because multiple sends can produce one wake. An addon can use its thread-safe function. Where neither path works, a permitted nonblocking pipe can signal the same bounded queue. A full pipe suffices only with a live reader committed to drain it. Treat reader loss as delivery failure. Check executable memory, FFI and addon permissions separately.

The binding owns the callback while either side can use it. A call-local borrow suffices only when neither retention nor queued delivery can outlive the call. Otherwise publish a registration holding the owning environment, callable, withdrawal action and active uses before registration can invoke JS. Close stops new work. Only confirmed withdrawal ends the producer's right to enter. A failed registration alone cannot prove withdrawal.

For a Rust callback request, dequeue transfers the arguments to JS. Until then, dropping the request withdraws its event and releases its handles. After transfer, dropping the wait cannot undo JS effects or revoke those handles. Match the first answer to a delivered request. Ignore early, duplicate and late answers. Release handles and executor references outside the port lock because destruction can reenter the port.

Before posting, reserve the [pending call](#closing-with-work-in-flight) under the registration. Copy borrowed arguments that expire at return or retain their owner through use. If neither preserves the promise, exclude this route. Keep the reservation until delivery or confirmed discard, even for notifications. Match replies by request identity even after cancellation. A late reply can discharge cleanup but cannot complete a reused request.

**When a worker needs an immediate answer**, the [native bridge](measurements.md#callback-delivery) takes the producer's context or a callback bound to this registration. Publish the request before waking JS. Use its pending entry for the answer. Wait only while unresolved, so a reply arriving before the wait still counts. Match identity and settle once under the same lock. Signal on answer or producer-defined failure, including post refusal, cancellation and owner loss. Keep teardown able to signal without JS. Write the answer on the calling thread before returning. If failure cannot be signalled safely, exclude this bridge.

**Close needs three facts.** The producer has withdrawn the pointer, native invocations have returned and posted JS work has drained. Track native use around the call in the producer or bridge unless withdrawal already guarantees return. A JS `finally` runs too early. Conversely, joining the producer can leave a wake queued. Keep its target alive until the host confirms last access. Close inside JS requests shutdown without waiting for its own return. Keep borrowed results through the producer's last use. [Isolate](#closing-with-work-in-flight) resources whose release cannot be established.

Contain a throw or invalid return at the callback boundary. Use only a failure response the producer defines. If the required failure cannot be represented, exclude that path before dispatch. A fabricated zero can be a valid answer. Test a thrown value whose own conversion throws. Rust still needs a failure reply, and the direct JS caller needs the original cause.

### Handle arguments

**Clean refusal says nothing about who can use a handle.** Check [schema compatibility](compatibility.md#foreign-calls) and access to each live input separately. A [matching key can name another object](measurements.md#binding-identity).

**Proposed design.** Only the binding that acquires a resource can issue its handle. Keep the key and owner together behind the public wrapper. The owner keeps the creating binding alive and identifies its [resource table](measurements.md#task-records-and-host-work), environment, generation and thread restrictions. A bare key cannot replace the wrapper.

Allow another transport only if it reaches the same live table under compatible lifetime rules. Establish that at binding time through common registration or an identity the producer issues per live table. Otherwise keep the owners separate. Never test identity by trying a live key.

Before ranking routes, exclude any that cannot use **all** input handles. A stream and its previous entry can come from different calls. If none qualify, stop before invocation. Leave valid inputs with their owners. A confirmed transfer changes the owner.

**Check implicit state too.** Even [creating objects without passing a key](measurements.md#binding-identity) can advance a shared sequence. Store one owner per shared table on the binding. All operations that use that table must keep reaching it across calls. Collecting a reply does not end this obligation. Treat an opaque batch as a whole. Never parse it to guess whether switching is safe. Independent operations remain free to switch.

Reject a closed owner before [input preparation](#preserve-the-answer). Even a rejected call can run getters. Check liveness again before each invocation because a getter can close the owner. Hold each resource through its last use. Pass raw keys only to the selected adapter. Keep the owner through shutdown too. Closing admission must still let the owner stop and release the resource.

## When another attempt is safe

Count effects from the first observation. Selection must not invoke getters, advance iterators or detach buffers to discover a cheaper path. When conversion needs those actions, consume once in the promised order. A getter that throws is a caller failure.

Check cancellation at each dispatch, after preparing inputs and opening the route. Either step can run caller code. A listener installed after submission can request a stop but cannot prevent that submission. If cancellation wins during delivery, release any unclaimed handle through its accepting binding.

The adapter reports what happened. The call owner applies the selection policy to those facts and the remaining budget. Only the owner may start another attempt. Domain errors, caller failures, cancellation and close stop admission and retries even for pure work. Finish cleanup and report any committed or uncertain effects. Cancellation cannot undo them.

| What the caller can establish | Allowed recovery |
|---|---|
| No effect, input still available and no work pending | Unwind partial setup. Try another permitted route only if the call is still active and the remaining budget covers it. |
| Input consumed, operation unstarted | Continue with the captured input or stop. Never read the source twice. |
| Accepted work, reply pending or retained | Await the accepting owner, collect its reply or request cancellation through it. Missing delivery alone never permits another submission. |
| Pure attempt ended, unchanged input, no published result | Resize, change representation or retry within bounds. A read of live state needs the same snapshot if the original answer is promised. |
| Committed state, [advanced cursor](measurements.md#foreign-declaration-checks) even with zero bytes written, or delivered prefix | Resume from acknowledged progress or deliver the retained result. If neither is possible, report what committed and what was lost. Never repeat the effect. |
| Outcome unknown after a trap, disconnect or panic | Reconcile against a surviving record that ties the operation ID to this input and effect. A key alone proves nothing. Otherwise return outcome unknown. |

Catch Rust unwinds inside exports and worker jobs and poison affected state. [Unwind recovery](https://doc.rust-lang.org/std/panic/fn.catch_unwind.html) (read 2026-12-12) cannot contain aborts or native faults. Use process isolation when survival is required.

### What survives a refusal

The call owns the request. The binding owns the signature. Each attempt derives its arguments from both. A clean refusal proves neither that the request survived nor that the next binding can read the previous representation.

- **Value.** Keep the required observation once. Reuse an immutable value or equivalent encoded bytes. For a snapshot of mutable storage, hold a stable borrow or capture the needed range before mutation is possible. Charge retained bytes to the call.
- **Live reference.** Retain the owner and access rights. Recheck them and derive the address or key for this entry. A copy breaks visible writes. Reentry or a yield can invalidate a view while its owner lives.
- **Consumed or transferred input.** Continue only from a producer-confirmed return of ownership, retained value or permitted resume position. If recovery is promised, secure that path before consuming input. Otherwise stop when it is lost. Never buffer an unbounded stream just to enable retry.

For example, one attempt may use a view and another an address and count. Reuse the backing bytes only if still valid and equivalent. Derive the new arguments without invoking the source again. A direct call with stable arguments needs no saved copy.

## Deliver a complete byte reply

Keep the effect and the reply separate. A mutation can commit before allocation, copying, decoding or delivery fails. A byte count alone cannot establish commitment. The adapter translates the producer's contract and observed result into one of the following outcomes, using the existing return convention where it distinguishes them.

| Outcome | What the call owner may do |
|---|---|
| Complete with initialized length | Deliver exactly those bytes, including zero. |
| Needs space with required length and proof that execution is safe | Grow within budget and execute only under the recovery rules above. |
| Reply held with required length and owner | Supply the space and collect that reply from its owner. Never execute again. |
| Refused before execution | Keep any other call's claim intact. Apply [retry rules](#when-another-attempt-is-safe) only after the [producer's result](compatibility.md#proposed-operation-model) establishes refusal. |
| Failed | Preserve effect status and release unused resources. Never interpret a failure sentinel as a size. |

Check representability, units, capacity and limits before allocating or reading. A short write may leave a prefix or nothing. Never expose a prefix as a complete answer. A repeated short result must make bounded progress. Reject a changed length for a fixed reply. Decode only after validating the final write.

### Who owns a pending reply

Direct return or a proven output bound can eliminate pending state. Count the cost of reserving unused space. When delivery depends on retaining the result, reserve enough capacity before commitment. Reject before dispatch if promised recovery cannot fit.

For a retained reply, derive the size from the producer's finished bytes. Keep the binding and announced size until the [claim ends](#validate-the-final-write). A refused short copy leaves the reply held. A complete copy gives the caller its bytes but can still leave a receipt to release. On allocation failure, cancellation or abandonment, settle the outstanding claim through its owner. Close refuses new work immediately. Let an active synchronous call finish collection and cleanup before unloading. Release once after the last access. Report a lost reply with the known effect or explicit uncertainty, even when cleanup also fails.

For immediate collection, one slot suffices only if the owner excludes competing access through every binding until collection or discard. Guard the state where those paths meet. A flag local to one wrapper misses other opens. A guard local to one transport misses other transports. Keep the binding alive through cleanup. Never wait for a reentrant caller on the same thread.

If calls can overlap, use call-owned storage or an owner-bound identity for each pending reply. Only the matching call may collect or discard it. Never let a late cleanup clear a newer result. Preserve existing symbols and semantics. When an old interface cannot express ownership or discard, use a compatible separate entry point or exclude that route for calls needing the guarantee.

### Synchronous UTF-8 replies

Each [producer](measurements.md#complete-replies) owns execution and recovery. No decoder can detect a different call's valid reply of equal length. Direct host strings bypass byte handling.

| Producer | Delivery contract |
|---|---|
| Direct conversion | Validate the input before encoding. A result that must fit the supplied buffer cannot claim the batch slot. Reject a reported overrun without collecting or discarding another call's reply. |
| Stateful batch | A bound for one successful batch cannot cover arbitrary replies. Refuse competing batches at the [shared dispatcher](measurements.md#complete-replies). On overflow collect on the same thread. Never repeat the batch. |
| State update | Reject malformed input before dispatch. Check failure before collection. Only the matching ticket on the issuing thread can collect the exact reply or discard it. A legacy last-result slot can survive failure and cannot authorize writeback. |
| Live text | Zero is empty. Repeat a read only with the same snapshot guaranteed. Retaining assembled bytes on overflow costs storage but avoids a second traversal. A later selection can have the same size and different content. Preserve promised prefixes for existing readers. |
| Rendered frame | Each view owns its last successful capture. Read text, dimensions and colors from those cells until the next presentation succeeds. A pending resize cannot supply their dimensions. Reads must never paint. Preserve empty rows and reject missing or extra rows before comparing content. |

The view and the call have different lifetimes. A cell can contain multiple scalars, so four bytes per cell is only an estimate. If the buffer fills, the call must keep its original reply until copy or discard, even if the view presents another frame. Reusing the view's latest capture then can return [a different answer or a valid prefix](measurements.md#complete-replies).

Interpret status per entry point before doing size arithmetic. A legacy writer can report refusal and failed execution with the same code. In that case the effect is unknown. Never infer a safe retry from the code alone. Match both owner and announced byte count before accepting a fixed reply. A failed diagnostic read must preserve the original failure without recursively requesting another diagnostic.

For fixed records the compiler identifies mutable arguments. The caller owns the original objects. Compare only what the producer can change. An unsigned integer has one zero. A list of strings has length and ordered elements. Treating a lost sign or an omitted array annotation as a change can erase caller data or reject a legal update.

Group destinations by original object and field. If two paths alias, their promised final values must agree, even when one path looks unchanged. Stage each change once. Preserve nested stores and unrelated read-only fields. Replace a value list only when its contents change. A snapshot cannot tell whether the producer assigned an equal list.

[Validate every destination](measurements.md#complete-replies) before applying any write. This gives atomic writeback only where the owner can guarantee stable writable storage and no reentry through commit. An arbitrary setter can mutate another field and throw. Require an owner-supplied atomic update or refuse that path before dispatch when those guarantees are missing. Restoring field values cannot undo an external effect.

### Validate the final write

Validate the destination and final byte count where their meaning is known. Keep storage, count and encoding failures distinct. The call owner adds effect status and the safe next action. Preserve each existing caller's error convention.

**Exact copy.** Use this contract when the caller supplies destinations for a retained reply. A generated service delivering owned values needs no extra copy call. The producer passes one fixed array of parts for the whole reply to [`copy_reply`](../README.md#copy-a-reply-from-rust). Each part pairs an immutable byte slice with a destination and its byte count. The crate checks the entire array before the first write. Each count must equal the corresponding slice length. Reject short and oversized counts, including zero for a nonempty source. Reject null destinations for nonempty writes. Skip empty writes only after validation.

Two independent calls could write the payload before rejecting the cursor. Return one result for the whole reply. On failure identify the invalid destination and reason. The producer translates that result to its existing wire format.

Use borrowed destinations where valid mutable slices already exist. For raw destinations keep the caller's obligation explicit at the audited unsafe entry. Storage must be live, writable and disjoint from sources and other destinations through the copy. A length check cannot make a pointer safe. Write directly into uninitialized output without reading it. Keep the operation allocation-free under `no_std`.

The producer checks ownership and interprets discard **before** calling exact copy. A refusal leaves the claim and every destination intact. Preserve [legacy writers](measurements.md#complete-replies) that accept spare capacity or return a prefix.

| Producer | Successful copy | Discard or release |
|---|---|---|
| Same-thread batch slot | Consume and return the held byte count | Zero capacity discards and returns the held count. |
| Ticket for a specific thread and slot | Consume and return the copied byte count | Zero capacity discards the matching ticket and returns zero. |
| Receipt with payload and optional cursor | Return success and retain the reply. Empty output is valid. | Release separately, even after copy failure. |

**Proposed collection.** For a held reply, the adapter gives the private collector a claim on a slot, ticket or receipt. Keep the claim with its issuing binding, announced lengths and release rule until settlement. Direct writes need no collector.

Check destinations before entering native code. The adapter interprets the producer's result once. Return the copy outcome and the outstanding obligation separately. Only the call owner settles that obligation. Matching length checks alone cannot justify a public ticket API.

| Outstanding obligation | Action before settlement |
|---|---|
| Collect or discard a held slot or ticket | Discard through the same owner on abandonment, including allocation failure. |
| None after a consuming copy (batch or frame) | Clear the claim before decoding. A decode failure must never discard a later reply. |
| Release a separate receipt | Release after the last read on success or failure, even for an empty reply. Track any returned handle [separately](#who-cleans-up). |
| Consumption unknown | Stop reuse of the affected slot until ownership is established. Never repeat the operation or blindly discard. |

Preserve the operation, effect and cleanup failures together. Apply the following decoding rules only to text.

- Require an exclusive, live `Uint8Array` on fixed, unshared storage. Even for zero bytes, check the view kind and backing store with built-in accessors. Detached input can decode as empty. Never trust a caller's overrides of buffer, offset, length or slicing.
- Require a nonnegative safe integer within **that view**. Decode an exact fit directly. For a shorter write, use the actual buffer and offset to view just the written bytes. Use a non-streaming UTF-8 `TextDecoder` with `fatal: true` and `ignoreBOM: true`.

Private destinations kept live and exclusive by construction need no repeated storage checks. Before native copy, check that the destination actually holds the promised bytes. Validate the returned count before decoding. Use platform decoding directly when that is all callers share. No decoder can certify that a writer initialized the bytes or reported the entire answer.

## Preserve the answer

- **Storage.** Choose an exclusive destination, a non-escaping borrow without reentry, a copy or transfer with the matching deallocator. Check empty spans, offsets, overflow, alignment, aliasing and detachment before forming references. On Bun materialize the backing buffer before taking a pointer. Check error returns and throws. Keeping a view alive cannot guarantee address stability. Copy or reject storage that can move or race.
- **Values.** Preserve integer range, JS result type, signed zero, nonfinite numbers, missing fields and identity where required. Compare direct values, packed options and existing typed columns, including the cost to build what the caller consumes.
- **Text.** Use explicit lengths for embedded NUL. Keep raw UTF-16 when lone surrogates matter. For valid UTF-8 count one UTF-16 unit per lead byte plus one per four-byte sequence. Slice bytes by byte offsets and JS strings by code units. Preserve leading U+FEFF. A small slice can retain the whole pool.
- **Trees.** Compare existing text, a tree walk and direct writers from the same producer state. Check each direction against originals, including JS → Rust tape. Validate tags, bounds, depth and full consumption. Preserve key indices independently of JS enumeration order. Define own data properties even for `__proto__`. See [counterexamples](measurements.md#counterexamples-to-check-before-reusing-a-benchmark).
- **Handles.** Expose opaque IDs with explicit close and disposal. Validate exact integer representation, owner, kind, slot, occupancy and generation before access. Grow within limits or report exhaustion. Invalidate on close, reclaim after last use and retire before generation wrap.
- **Dispatch.** A handle checked at method entry can expire before native code runs. Reject implicit coercion, including in error messages. Validate primitive types and ranges before narrowing. Finish any caller-controlled work before acquiring the live handle. If a callback can close it during use, revoke new access immediately and defer reclamation until the last use ends. Repeated disposal must never release the same allocation twice.

## Who cleans up

One call owns all attempts and child work. Only its owner settles it, once while the environment lives. Keep synchronous ownership local. Admission reserves capacity. Acceptance makes the executor responsible for finishing or stopping. Commitment makes an effect or output count even if the reply is lost. Cancellation before dispatch prevents it. After dispatch, request a stop and account for work already accepted.

**A receipt can identify both a temporary reply and a longer-lived resource.** Keep the receipt with the accepting binding. The call releases the reply after its last read. For a returned resource, the call also owns cleanup until a usable handle takes over. Keep decoding and wrapper construction inside that ownership window. A finalizer cannot rescue a wrapper that never registered.

After delivery fails, release remaining keys directly. Building more wrappers can turn one failure into many and obscure the original cause. Preserve independent cleanup failures.

Decide what transfers from the operation and its result together. An empty reply can mean a session opened or a stream ended. The first transfers a live session. The second transfers nothing. Keep only the accepting binding and key with the handle so a finalizer cannot pin the reply.

[Interrupt that handoff](measurements.md#session-handoff). Require release of the unclaimed resource and the reply exactly once, even on cancellation. Check both errors if cleanup fails. On success, use the handle after reply release and verify its eventual disposal. A value-only result exercises no transfer of ownership.

### Closing with work in flight

**Proposed design.** Use the [pending call](#state-and-lifetime) itself to track unfinished work. Every producer adding work to the same queue must use the same admission check, including retries and reentrant calls. One bypass lets close miss work. [Reserve the entry and bytes](measurements.md#lifecycle-sources) before another thread or callback can see the request. Serialize that reservation with closing admission. Bound waiting, active and unread work by bytes and count. Reject impossible admissions.

The binding owns admission and the remaining capacity. Each admitted call owns its charges. A queue position and a receipt index refer to that call. Neither owns another copy of its state. Only the binding grants or returns capacity. Transfer a charge between stages without a gap or double counting. Keep a direct call local when it retains nothing.

FIFO starts before conversion. A getter can submit a younger call. Leave exactly one place available for the pair and observe which callback enters first. A failed conversion must surrender its position. Capture the submitted value once. Copy a borrowed view before yielding, but keep bytes the encoder already owns. A waiting call has no use for a transient native scratch buffer.

| Transition | Evidence and consequence |
|---|---|
| Reserve → prepare | The owner is open and the input fits. Charge each additional retained range before copying. Roll back on conversion failure. |
| Prepare → wait or submit | Recheck cancellation and every owner after the last caller-controlled read. A listener installed after an abort misses the event. |
| Wait → submit or withdraw | Consume the reservation once. Close bars new work while preserving accepted turns. Withdrawal frees the waiting snapshot and never starts the call. |
| Submit → refused, accepted or unknown | Only a producer outcome establishes acceptance. Keep uncertain work pinned. A wake or lost reply grants no retry. |
| Accepted → release or transfer | End the JS wait independently. Release each charge when its owner confirms last use, including unread replies and undelivered handles. |

These are ownership transitions, not a single status field. Cancellation, actual execution and delivery can finish in different orders. A limit on running promises alone bounds neither queued copies nor work still running after rejection.

Keep the reservation until the accepting owner has recorded the work or refusal has undone setup. Transfer the charge with the work. An empty queue between dequeue and registration must never permit unload. If acceptance is unknown, isolate anything still reachable and [reconcile before reuse](#when-another-attempt-is-safe). Match each reply to its owner and a key safe against reuse.

Keep the only recoverable input with its owner while [waiting for capacity](measurements.md#cancellation-across-the-boundary). Dropping a queued send can destroy its payload. If mutable input must be captured at submission, reserve space for that snapshot synchronously or refuse before acceptance. Waiting for space and then reading live bytes changes the command.

**Proposed recovery.** Distinguish a full queue from a request that cannot fit even in an empty one. Only the first can benefit from waiting. Report whether the producer ran. A getter can change its answer on the next read, so never reconstruct and resubmit a refused call behind the caller's back.

Keep facts separate in the entry where they can differ. Record what the executor confirms about acceptance, stop acknowledgement, outcome and last access. The binding tracks delivery and what it must still release or transfer. A stop request can cross a committed write. Preserve the request's cause, any producer or transport failure, effect status and cleanup failure together. [Picking the most severe one](measurements.md#lifecycle-sources) can lose the fact that retry would repeat the write.

**An [early wake](measurements.md#callback-delivery) cannot prove acceptance.** With a known request key, mark readiness on the reserved attempt. Resume collection once both readiness and acceptance hold. With a receipt returned synchronously, install its waiter before yielding. An inline wake can defer lookup once if the host guarantees registration runs first. Otherwise require readiness to survive until registration. Drop stale wakes without saving unmatched IDs.

Only a live call may read its result. Keep fallible reads inside its cleanup path. Reject unknown completion states even when the bytes look valid. An accepted call with an unreadable outcome is unsafe to replay.

Validate the event kind and header before dispatch. A damaged completion must never invoke JS as a callback. A live receipt identifies one caller. Without that receipt, a completion tag can hide a damaged callback request. Refuse it without entering JS. Rust accepts the refusal only for an unanswered, delivered question and ignores stale IDs. Keep draining for siblings. If the recipient cannot be identified, report interrupted delivery to the affected port's outstanding callers.

Route cancellation to the pending request until acceptance, then to the accepted work. If acceptance wins the race, carry the stop request across that handoff. Never queue a stop behind the call it must unblock. A delayed stop for a retired attempt must leave its replacement alone.

**Scope each stop to the work it may cancel.** Keep the request on the pending call and address accepted work by its receipt or private cancellation token. Starting another call cannot clear the request. A shared wake can signal readiness, but each result still needs its own recipient. A shared stop flag is valid only when the request covers every affected call. If a route cannot stop one call independently, offer detachment only where the caller permits work to continue.

For [streams](#delivery-and-observation) and Rust requests to JS, queue references to charged entries. Keep unread bytes charged after dequeue. Store terminal status on the pending call so a full queue cannot block it.

To check cancellation in flight, observe the producer polling a silent stream before returning the iterator. Require the producer to release it without another read. On Wasm, a stop can enqueue destruction even when no answer is owed. Inspect release before any unrelated async submission can drive the executor. Closing the port must not strand that last turn.

For an unread result, wait on a fresh port with one submission. Object creation precedes publication, so a live object count cannot locate the race. Cancel on either side of dequeue. Only a delivered handle may survive until its recipient releases it.

**Keep ordered delivery possible under load.** Reserve items and bytes in delivery order before starting parallel work. A later result must never occupy the last space or worker needed to produce a missing predecessor. For unknown sizes, use bounded chunks where permitted or produce in order under the limit. Refuse impossible reservations. Never park all workers waiting for space.

For out-of-order completion keep disjoint committed ranges and advance the cursor only across a contiguous prefix. Keep provisional progress separate. Track the producer's final position independently. Success requires delivery through that position. If the owner confirms a missing range cannot arrive, report the gap or failure and release stranded ranges after last use. A terminal signal alone cannot fill a gap.

Ordered reservation can delay work unnecessarily. For known bounds, a [more permissive check](measurements.md#ordered-delivery) can admit later results if each missing predecessor can still fit in turn. Use it only where extra parallelism repays the check. In-order producers need no range index.

Publish each usable result before notifying. Serialize the empty check and clearing the wake flag with publication, or clear and recheck with matching synchronization. Otherwise a producer can see an outstanding wake just as the reader goes idle. Drain outside the lock. Pause must stop new work without spinning or blocking cancellation. Settle once across reentry, iterator return and late replies.

Close the abort registration race and propagate cancellation to owned children. A departing observer releases only its wait. Keep a way to publish the final outcome and discard abandoned results even when normal delivery is cancelled or full. Cancellation and shutdown must never wait for queue space. Remove listeners on settlement. Detach registrations before invoking callbacks outside the lock because abort can reenter.

Use the [same signal isolation](measurements.md#cancellation-across-the-boundary) for accepted work as for opens. If one request stops several calls, attempt each stop even when another throws. Keep each delivery failure with its call. A void return from a stop function supplies no executor acknowledgement.

Only the current owner can close a binding. Stop ordinary admission even for calls preparing arguments. Give reentrant callers the same pending close before invoking shutdown. Allow only the work needed to finish and clean up. Start shutdown before waiting when it unblocks a read. Wait for both shutdown and outstanding uses without blocking their progress thread. Release each resource once when safe, including after failure. Report unresolved cleanup explicitly. [Invalid handles alone cannot prove work stopped](measurements.md#task-records-and-host-work).

Return a worker slot when execution ends. Reuse output storage only after consumption or discard and the last access ends. Keep the host alive through delivery and the library loaded through the last deallocation. Prevent late JS access. The application owns signal policy. [Node exit handlers](https://nodejs.org/api/process.html#event-exit) (read 2026-12-12) are synchronous. Forced death can skip every callback.

Prefer resources the host reclaims automatically. Where resources outlive their owner, a surviving supervisor or the next opener needs an ownership record and exclusive proof that old writers cannot return. Reclaim idempotently. Age or a PID alone cannot prove abandonment. If ownership is uncertain, isolate the resource and report it. Never promise delivery after death.

In a process-wide receipt table, record the admitting host on the reserved slot before dispatch. Background execution can finish on a different thread. Retire the slot even if no result arrived, prevent late publication and keep other hosts' slots usable. Releasing a reply must preserve any returned handle. Releasing the handle first must leave the reply and its capacity reachable for host cleanup.

Keep a second owner live. From the survivor, check the lost owner's resources before and after termination, then repeat with a replacement. A worker exit proves nothing about retained resources.

### Delivery and observation

**Proposed design.** Generate only the delivery rules the operation promises. Reading the latest state, consuming an event and awaiting completion have [different effects](measurements.md#lifecycle-sources).

**Batched reads.** The iterator owns the unread suffix. Each successful `next()` transfers just one item, including its nested handles. On early return, release every undelivered handle even if a read completed during cancellation. Keep the yielded item usable. Check the producer's live count before closing that item, after closing it and after a repeated return. Garbage collection and service shutdown can hide a lost release. Count objects created and release calls separately. A low final count can still cost a whole batch of allocations and individual closes.

- **Advancing poll.** A [step can commit before conversion](measurements.md#when-a-poll-advances). If delivery fails, another poll can skip the missing event or advance work. Report the gap. Recover from retained history only if the producer supplies it. Keep the path to the terminal result open after a cancellation request.
- **Acknowledged pull.** For one event in flight, the producer owns the last acknowledged position and the read state (unread, pending event with cursor, end or failure). Hold exclusive read access through publication. Only the pending event's cursor advances the position. Pulling from the last acknowledged position returns the same immutable event while pending. Reject invalid or foreign cursors without changing either reader. Copying, reply release and inspection never acknowledge delivery.
  When a pull acknowledges one event and requests the next, those effects can finish separately. If the second reply disappears, the accepted cursor still names the position to resume from. Repeating it must not skip the new event. Distinguish cancellation before acknowledgement from interruption after it. Use the producer's terminal result where retained.
- **Live state.** Join the current value and later updates in one producer operation. A change between a separate read and subscribe can disappear. Return a coherent starting revision before callbacks run. Deliver later updates outside the lock. A latest-value reader can skip intermediate states. An ordered reader needs a position tied to the producer instance. On loss or replacement, report the gap. Replay only retained events or obtain a fresh snapshot where allowed. A snapshot cannot restore missing events.
- **Shared completion.** Keep one settled outcome with its owner. Detaching ends only that wait. Repeated observation must neither rerun work nor consume another waiter's answer. Keep any exclusive handle with its release obligation apart from the shared outcome. Transfer it once to the designated recipient or release it if unclaimed. Sharing a promise that resolves to the handle would give each observer the same authority.

## Release exposure

Keep the consumer call small and typed. A one-line import can still ship an entire algorithm. Keep internal rules, schemas and dispatch tables on the producer side when JS gains nothing from them. Preserve public names and required runtime values.

**Proposed design.** For each shipped [operation](compatibility.md#one-owner-per-fact), specify permitted routes and details to withhold. Each route refers to the native entry points, addon properties, signatures, layouts, metadata and diagnostics it needs. The generator links each fact to all operations and files that reveal it. Count shared facts once, including those in unused fallbacks. Keep this map private. Ship only permitted bindings.

**Apply exposure limits before packaging.** A runtime flag cannot hide shipped code. Omit unnecessary details in every build. Default to [whole-call efficiency](#verification). If the consumer opts to trade efficiency for less exposure, optimize within that limit. Check the union of facts across all shipped operations. A second operation can reveal a shared layout even after the first hides it. Keep automatic selection across compatible routes. If none meets both the limit and the call's guarantees, refuse the combination. Never relax the limit on fallback.

Direct symbols can preserve fast typed calls. Opaque names still reveal arity, layouts and call sites. When those matter, group calls behind a narrower native interface and keep dispatch and decoding there. Charge any extra crossings, copies and lost specialization. Preserve public names and required host entry points. Never promise secrecy from a process that can observe the call.

**Keep raw causes with the trusted client.** Build public errors and warnings from permitted codes, reasons, effect status, uncertainty and safe next actions. Never attach a private history, map, path, payload or original exception. A safe message can still expose [nested errors](measurements.md#construction-and-generated-bindings). Check direct property access on failure and recovery, including non-enumerable properties.

**Inspect the shipped JS and binary together.** Check native exports and strings, live addon keys, Wasm imports, exports and embedded data, JS descriptors, declarations, source maps, lazy chunks and fallback errors independently of the generator. Plant a forbidden name on each side alone. Then split a recognizable operation across both. Detect each case, including after a forced failure. [Compare exposure and cost together](measurements.md#release-exposure).

## Verification

Keep browser profiles inside the disposable installation and launch a fresh browser for each check. Closing a Bun WebView can leave Chrome's default profile behind, and connecting to an existing browser would run the test in someone else's session.

Trace each [caller requirement](../HLD.md) to an installed client that would expose its loss. Apply each check below where the client can encounter that failure. A declaration export needs a consuming compiler. Only a call can expose replay. Check independent uses and [promised combinations](compatibility.md#shared-types-in-installed-calls). Verify installed use and deletion separately.

Use the event that distinguishes the alternatives. A timer can tick before native entry or after return. Record the executing thread for placement and require JS progress while work is outstanding for responsiveness. A promise can settle before destruction. Inspect the resource owner for release. A freeze guard must report a stalled check without supplying the missing answer.

**Challenge the [coverage comparison](compatibility.md#proof-of-coverage) against the caller's launch configuration.** Remove a required host or client together with its tests. The missing use must still surface. A forced call cannot fill an automatic result. Removing an optional input must preserve the promised alternatives. If the check sees only the cases it runs, report those examples alone.

**Check effects per call and owner.** A combined count can hide two attempts by one caller and none by another. Trace the arguments the ordinary caller actually supplies. A handle-free read cannot exercise authority transfer. A call without cancellation cannot prove a pending stop. Require the intended transfer and forbid duplicates.

For independent calls sharing an executor, hold A at a cancellable point. Start B before and after requesting A's stop in separate runs. Require B's full answer and A's promised stop. Check each recipient, committed range and release after the executor confirms last access. A single [batch probe](measurements.md#async-results-and-cancellation) cannot expose a stop that also cancels B or one that B clears.

Revoke one route before discovery and between attempts. Forbid its probes and entries. Cancel the whole call separately. Verify actual stop where promised. Hide warnings and fail cleanup together. The delivered outcome must still disclose effects, uncertainty and permitted losses.

Change only the authority to advance. On acknowledged streams, require replay before acknowledgement and the next distinct result afterwards. A consuming copy instead ends the claim even if decoding fails.

Distinguish what triggers a fault from what happens afterwards. An [injected close failure](measurements.md#construction-and-generated-bindings) can expose a forbidden retry. To claim an ordinary call leaks or repeats a write, reproduce the trigger without substitution and observe ownership or the write at the producer. Keep the recovery check even when only injection reaches the fault.

Keep a check only if it fits the feedback limits below and catches a material caller failure other safeguards miss or locate too late. Break each path independently, including by removing a promised effect. Before merging checks, make the replacement catch each defect separately. Keep valid refactors passing. Replace slow or flaky checks that provide unique evidence. Delete duplicates and checks of incidental structure. Test a host effect where it changes a library decision.

For generated compile checks, compile the same output against matching and incompatible producers. A matching build alone succeeds even with empty output. Change only the disputed type and require a type mismatch. A broken fixture or missing compiler proves nothing.

**Known defects.** Fix the faulty check or fixture immediately. Otherwise exclude its verdict from success and mark the affected symbol, [usage](../README.md#when-fallback-is-safe) or [benchmark claim](benchmarks.md) with `@deprecated` where readers use it. Name the lost distinction and the safe alternative. Preserve valid cases. Clear the warning only when the affected case passes there or the path is gone. A replacement can work while an old bundle still retries.

Keep a failing test only if correct behavior can satisfy it alongside its controls. Requiring a getter's error forces a forbidden read. Check refusal, reads and loader entries separately. In Bun use `test.todo` and inspect the mismatch with `bun test --todo <file>`. An unrelated throw can satisfy `test.failing`.

**When the interface hides the deciding fact**, keep the counterexample in [measurements](measurements.md#construction-and-generated-bindings) and test the safe use of the current API. Require the missing distinction on the replacement. For example, pass the same error to `refused` in one run and throw it in another. Require recovery only after refusal. Count effects, deliveries and releases independently.

### Selection and recovery checks

Run the same policy alone and through the ordinary call. Trace the loaded artifact, opens, accepted submissions, delivery and releases per input. Force a route to refuse. Require failure. Under automatic selection disable the preferred route, then all routes. Check each cause, cleanup and next use. Count entries in order even on success. Credit only the route that delivered.

For [borrowed lookups](../README.md#bind-services-on-a-process-owned-host), distinguish returning an error from throwing it. Check the original route and result by identity. A loader can reenter before it yields.

Offer a cheaper reduced answer beside an exact one. Require exact, then remove it and check the permitted loss on the value with warnings disabled. Reject forbidden combined losses and unresolved trade-offs before consuming input. With equivalent peers withdraw and restore C in the [three-way example](#binding-and-execution). Require B, A, B.

**Adaptation.** Preserve what the client promises about its route. If a binding identifies one transport for its lifetime, silently switching would mislabel results. Keep that binding fixed. Exercise switching through an installed client that delegates the choice. Never add a user control just to drive a test.

Open once with two eligible routes to the same state. Reverse and restore a live priority where supported. Otherwise vary a real eligibility constraint. Check actual dispatch on each ordinary call, ignore unrelated changes and finish earlier work on its original owner. Repeat with one forced route and require zero alternate setup. Changing startup order tests only the loader. Removing a route proves eligibility checks alone.

Test automatic ranking separately. Vary the input or resource limit across a [measured change in preference](measurements.md#avoidable-work). If the same route wins throughout, keep it. A switch alone proves no benefit. Remove a prerequisite separately to test recovery.

For a stateful batch, repeat with identical binaries backed by separate tables. Create objects across calls without passing a key. Require one sequence on the original table and no change on the other. Losing access to the table must stop the call. A fresh binding with no prior state can still choose independently.

**When an operation supports native and Wasm**, exercise each target alone and both together. Deny an import and require zero instantiations. Contrast clean refusal with [a trap after a host call or write](measurements.md#wasm-ownership-and-initialization). Check memory and alternate opens separately. Grow memory between producing and reading a range. Repeat with independent instances sharing only storage. Compare results, effects, release and the next call.

**Recovery.** Fail setup at startup and on first use after discovery. Fail close after both successful and failed schema reads. Require both causes when setup and close fail. Count zero alternate opens and submissions after failed cleanup. Repeat setup failure with clean refusal and require delivery through an eligible alternate in the same call. Check both outcomes through the same cache. Force a single inner route with a working outer alternative. After a [startup write followed by a trap](measurements.md#wasm-ownership-and-initialization), check the changed byte, original cause and zero alternate opens.

**Accepted work.** Hold a read pending. Count [stop requests at the recipient](measurements.md#cancellation-across-the-boundary) before releasing the read independently. Ordinary abort and abort behind a listener that stops propagation must each reach it once. A synthetic event or abort after settlement must reach it zero times. Where stops share a source, fail one recipient and check the rest.

Fail the read or cancel it, then fail close. Require both causes at the caller. Repeat with successful close to distinguish the original failure from cleanup.

**Shared open.** On a cold eligible route with satisfied prerequisites, force one loader and require one entry on success or failure. Reenter from that loader and require nested failure with zero nested entries. In automatic mode allow the working alternate only after clean refusal by the outer attempt. Repeat without reentry. Check the cached outcome. A blocked route or cache hit must add no loader entries.

For a shared async open, cancel one waiter and use the binding from the other. Repeat with permission revoked instead of cancellation. Only the eligible waiter gets access. Repeat before clean refusal with only one waiter allowed to try the alternate. Remove that waiter and require no alternate probe absent other authority. Keep it and require recovery for it alone. Reverse arrival order to expose a decision inherited from the first waiter.

Cancel the last waiter during read-only discovery. Require cancellation to settle while discovery is still pending. Replace the open, finish the old check last and verify no stale entry or publication.

Repeat one open and withdrawal at a time against the same pending check. Measure live promises before it finishes. Growth with past requests exposes retained callbacks even when every caller has received its cancellation. Then let a surviving caller receive the answer or failure.

Let discovery fail, then cancel before delivery. For fresh opens and shared borrowers, require every caller to receive the failure and its own reason without entering another route. Reverse the order and require cancellation alone.

Separate cancellation from event delivery. Share a private dependent signal per caller signal across opens, admission and execution. Subscribe only while waiting. Stop propagation in an earlier listener and abort during discovery. Require zero startup effects after the last withdrawal. Dispatch an `abort` event without cancelling and require the real prerequisite to decide entry. Repeat with independent and shared opens, a full queue and a running callback, including callers reusing one signal. Only an explicit negative start acknowledgement permits reporting no effect. Damage the acknowledgement after execution and require uncertainty.

Overlap requests on one signal across fresh opens and sharing scopes. Count host subscriptions separately from recipients. Cancel one signal while another stays live. Check each startup, reason and close right, then reuse the surviving signal. A single notification must reach every pending request without retaining finished ones.

Pass a controller instead of its signal from JavaScript. Require a failed result before discovery, while another open is pending and on reuse. A failed result alone can hide a rejected compile with no listener. Check for attempts and unhandled rejections too.

Withdraw inside startup, between a write and delivery, and during rollback. Check the [actual write and cancellation reason](measurements.md#installed-binding-clients) with and without a surviving sibling. Repeat with startup and rollback both throwing. Every waiter present at entry must see those failures and only its own cancellation reason. Settle after rollback, before waiting for any alternate's discovery.

Repeat with successful startup but no recipient. Withdraw or deny access between startup and delivery. Fail the unclaimed service’s close and reverse departure order. Require one release and its failure for every affected waiter. Keep one borrower eligible and require a working service until its own close.

Cancel a new borrow during authorization. It must not report the original startup as a new effect. Verify the next cache hit still uses the live instance.

Cancel inside a synchronous permission check and then throw. Every affected borrower must receive the check failure and only its own cancellation reason. Repeat before and after discovery. If the check instead returns a pending prerequisite, withdrawal must settle without waiting for it.

Close a borrower during authorization of a saved method. Require zero producer entries even with a live sibling. Close only the sibling and require one entry. Closing inside the producer must let that call finish before release.

When opens depend on other pending opens, share one prerequisite between independent callers. Introduce a self-wait, then a mutual wait. Require rejection without cancellation, another open or loss of unrelated waiters.

**Attempt history.** Hold both causes fixed. Block the alternate at its prerequisite, then allow entry and fail it with that same cause. Require one open, then two. Compare the entire sequence of route labels, [checks and entries](#opening-a-binding) against observed calls. Repeat with one shared error, distinct errors with equal messages and nested errors. Require zero getter reads. A correct error list can hide a forbidden open.

**Delivery.** Make the stack formatter try to change the outcome and then throw while several borrowers withdraw. Every caller must still receive the original status, effect, advice and causes. Freezing an error can invoke application code. For cancellation without effects, have the formatter read the same result's error during its first read. Require one stable error per caller even on reentry. Withdraw between routes and inspect the error after a sibling succeeds. The sibling's later attempts must stay out of the caller's history and advice.

Exercise warnings after discovery and first-use recovery separately. Make a cause getter and the reporter throw independently. Reenter from the warning. Require one open of the shared binding, delivery to each caller and eventual release. Count each caller's submissions. A cached setup can survive while the [first request disappears](measurements.md#construction-and-generated-bindings). Cancel during input conversion and between attempts. A rejected promise can hide accepted work.

### Ownership and delivery checks

Interrupt delivery from a second open, a legacy entry point and [another transport sharing the state](measurements.md#complete-replies). Check both results and the next operation. Fail cleanup and require both causes. An [independent copy](measurements.md#binding-identity) must still work.

**Handle use.** Close during argument preparation and at each yield. Count native entries. A failed operation can still touch freed memory. For returned handles, interrupt [transfer to the caller](#who-cleans-up) instead.

**Closed services.** Retain just a detached method or just `close` after the last call settles. Compare [instance reachability](measurements.md#installed-binding-clients) with open and discarded controls. A refused call and a successful release can both hide a retained instance. Use collection as a diagnostic only, never as a release signal.

**Close under load.** Through each route sharing the queue, pause after submission becomes visible but before the receipt returns. Reenter close from cancellation. Require no new ordinary work and no early release. Resolve shutdown and the last use in both orders, including shutdown failure. Observe the actual last access and release independently. A sibling outside the closing scope must still work. With a full queue, stop one call and require terminal delivery or discard without waiting for a reader.

**Handle routing.** Use identical schemas and keys. Force refusal during creation, use and shutdown separately. With shared state, require permitted recovery. With separate tables, require zero submissions to the wrong table. Check reads, shutdown and release independently. Change only the owner of the second handle in a two-handle call. Checking the receiver alone must fail this test.

For native notifications, deliver a wake during registration, a duplicate and another after release with the slot reused. Count native reads and releases per accepted receipt. A stale completion must leave the new reply available to its own call. A settled promise hides late access. Separately make the status read throw and supply an unknown status with valid bytes. Require rejection through the call, one cleanup and no replay in both cases.

**Snapshots.** Change live input between publication and read. Expect the previous answer until the next publication, then the new one. Idle reads hide repeated execution.

**In-place state updates.** Compare both implementations through a held nested reference across a write, refusal and next mutation. Equal JSON hides object replacement. Preserve caller-only fields and include [values normalized or omitted in transit](measurements.md#complete-replies). Lock an unchanged field, then one that must change alongside another. Require success first and no partial writes on refusal. Corrupt a string byte where replacement decoding would still parse. Compare the entire state and report intentional failure differences separately.

**Live delivery.** Publish once during subscription. Require the change in the initial value or a later update. Stall an ordered reader past retention and require an explicit gap. Where snapshot recovery is offered, restore from a fresh snapshot with the gap visible. Withdraw permission and require no snapshot or silent resumption. Separately replace the producer at the same position and reject the old cursor. End one wait and finish another. Hold a cancellable call open and verify the stop reaches its owner before that call returns.

**Deadlines.** Spend part of the budget before dispatch. Vary the receiver's clock origin while keeping elapsed time fixed. Require the same remaining allowance. Expire during admission and after acceptance separately. Count starts and check who still owes cleanup.

**Exact copy.** Populate every output with at least two source bytes. An empty cursor hides partial writes. Fill all destinations with known bytes and reserve one extra byte each. Vary one count at a time by one byte in each direction. Zero can mean discard. Require refusal and unchanged bytes everywhere. Retry the same claim with exact lengths. Check the bytes and [remaining ownership](#validate-the-final-write). Test empty success and explicit discard separately where supported.

**Buffer reuse.** Verify fresh bytes in the original storage before the next write. A copy can preserve the answer and bypass constructor counts. Vary spare capacity while keeping the delivered range fixed. Interrupt the pending reply. Allocation size alone cannot identify its owner or prove dispatch.

Compare what each implementation received, including intermediate events. Observe the first settled result after each action. An extra read, repaint or normalization can erase evidence of failure. Change one result to test the comparison. Suppress the same effect on both sides to test the independent expectation. Keep replay settings separate from routine coverage.

### Feedback limits

| Local feedback | Target | Warn | Error |
|---|---:|---:|---:|
| Unit case | 0.3 s | 1 s | 5 s |
| Fast lane | 3 s | 20 s | 30 s |
| Git hook | 1 s | 10 s | 20 s |
| Complete routine lane | 30 s | 4 min | 5 min |

Measure the whole lane. Allow 8–15× headroom on CI. Benchmarks, release checks and deep studies stay separate. They cannot substitute for routine proof. Never cut fidelity or cleanup to meet a budget. A timeout protects against a hang. Only the result, event or drain establishes readiness.

Use the compiler for type promises and real hosts for behavior. Exercise malformed inputs and lifecycle sequences at the unsafe boundary. Use fuzzing, Miri where applicable and release panic settings for their distinct failure modes.

**Containment.** Exercise throws and unwinds both ways on direct and worker paths. Overwrite native errors during cleanup. Require the original cause, correct release and safe next use. Where [isolation](#when-another-attempt-is-safe) is required, exclude local addresses and in-process routes. Kill the child after a write. Require survival without replay.

For [performance decisions](measurements.md), locate avoidable work across both sides first. Compare [release exposure](#release-exposure), first useful and final latency, stalls, throughput, CPU work, copies, peak and retained memory, startup and shipped size where they can change the choice. Include selection, probes, scheduling, adaptation and cleanup.

### Package adoption

Before importing a consumer, read its build guide and use its launcher environment. In isolated copies keep declarations outside the source directory and dependencies installed under the package. Trace features, link inputs and runtime loads. A launcher may also build an independent component. The wrong library can mimic ABI drift. Keep provenance and freshness checks. If inputs change concurrently, run prepared cases as soon as the build succeeds. A stale build refusal says nothing about the transport.

**Derive dependencies from the [requested outputs](compatibility.md#proposed-operation-model).** Give an outside client only the support each stage needs. Compile declarations alone. Run [fixed and runtime signatures](compatibility.md#typed-and-dynamic-calls) independently. A library needed for one path must not become an unconditional import on another.

Use direct TS output when generation resolves the call. For live decisions use one implementation of the support code. The writer can include it once in the output tree or import it from an installed package. Embed it for a self-contained client when the issuing owner still controls all shared state. Share an installed instance where separate copies would split ownership. Installation alone cannot unify workers or bundles. Place cross-environment admission at the actual shared owner. Updating a package cannot repair already embedded code.

Derive local and release packages from the same manifest and compiled output. Include reachable modules, declarations, licenses and required metadata. An export map lists entry points and can miss their imports. Exclude repository tooling, install hooks and private material. Check every exposed subpath and Cargo feature from outside the checkout. Build the Rust core without host or generator dependencies.

**Separate production from development recovery.** Where production permits only one path, exercise its actual binary with every alternate absent. An automatic development call can succeed through an alternate even when production cannot start. Check the production result and shipped dependencies independently of recovery on development hosts.

**Build once per distinct input set.** Compile package entries and generator inputs into empty output. Reusing an old directory can ship removed modules. Derive JS entries from the export map and split them in one portable ESM build. Use the project compiler for self-contained public declarations. Library mode also generates compiler inputs and a nested manifest that the client does not need. Keep host-specific dependencies external and behind their permitted entry.

Pack the emitted JS chunks and declarations together, including type-only dependencies. [Separate bundles can duplicate an owner](measurements.md#installed-entry-points). Load the installed entries in one client on each host with a competing path alias. Check shared identity where promised and independent close where required. Emit the external client's declarations against the archive with library checking enabled. An inferred wrapper can type-check yet fail to export a private type. A bundler can resolve imports that the host rejects.

An installed consumer must be able to produce and use [each requested output](#who-decides-what) through cleanup with its own inputs and declared dependencies, outside the library checkout.

**Keep dependency direction explicit.** For Rust, the public crate can re-export the optional derive. The macro emits references through the consumer's resolved crate name, including aliases. It cannot depend back on the crate that imports it. Install any separately packaged macro and support dependencies from their own archives first. Check a consumer with local paths and workspace overrides removed.

**Keep the Cargo key when replacing the sole dependency.** Change the package it resolves to for [all its compatible users](compatibility.md#when-declarations-feed-another-generator). If the client already uses the replacement for values or core functions, reuse that key and migrate references to it. [Two keys for one package can fail before compilation](measurements.md#rust-wire-values). Retain the old dependency only while old users remain. Enable required derive, export and integration features explicitly, including with defaults off. Honor explicit crate paths through re-exports. Check removal by resolved package identity in build and test graphs.

Keep a shared revision in the workspace manifest and select features at each use. Follow path dependents into separate workspaces. Each resolves its own lockfile, so a successful application build can leave a verifier unable to start. Check locked resolution in each workspace.

**Fixed factory.** Keep validation, ownership and cleanup. Resolve no selector imports, even types. An unconditional generator import breaks fixed generation even if bundling removes selection.

For alternatives, check constructor links before publishing. Keep selection private. Emit repeated support once per output tree with relative imports or share a dependency when ownership requires it. Ship matching code and types. Keep consumer constructors, paths and permitted routes out of the reusable archive.

**Publish one complete generation.** The writer resolves all surviving roots to one set of outputs indexed by destination. Reject colliding writers. Only a complete root set can authorize deletion of previously owned paths missing from that set. A single-root export cannot prune siblings. Stage bytes and ownership evidence together. Check imports and support before switching. A sequence of file renames can leave a new caller with old support.

- **Build-owned tree.** Publish a completed directory through one reference. Each build resolves it once and keeps that directory through its last read. A failed switch leaves the old reference intact.
- **Fixed paths.** Serialize participating readers and writers. Before replacing files, save the prior contents and which paths were absent. Recover an interrupted replacement before admitting readers. Restore only files still matching the interrupted write. On a conflicting edit, preserve both versions and identify the path. Independent readers outside this protocol can see mixed files.

After generation the client needs neither a deep import into the generator package nor a public selector. Separate builds can still reach the same native table. Enforce [admission](#closing-with-work-in-flight) at the shared owner even when each build has its own JS module.

Share the resulting archive among consumers. Separate builds where targets, features or release settings differ. Keep one writer per generated tree. Run independent clients in parallel with separate mutable state. Reuse build products, never a live binding across isolation checks.

For adoption install that exact candidate through an isolated local registry in each authorized consumer. A package rename requires approval and a rebuild of macro paths, generated imports and installations together. Resolve the entry from the importer and check installed bytes and declarations. A [package self-reference](measurements.md#construction-and-generated-bindings), source alias or stale vendored copy can hide a broken archive. Run the ordinary operation and check its artifacts.

Check type inference and require the compiler to reject invalid calls. Test plain JavaScript misuse, unused imports, shipped size and Rust builds with default features disabled.

**Migrate the decision through its last retry.** An additive factory can replace one caller while others keep a compatible helper. Switch callers together wherever a mixed path can retry an uncertain effect, bypass ownership or misread a result. Moving schema lookup into dispatch also moves every caller that passes a numeric command or decodes a raw status against that schema.

Share one acquisition across the generated metadata and catalog calls. For the [older split loaders](measurements.md#recovery-across-callers), carry one acquisition outcome from the value bridge through general binding, service lookup and catalog fallback. Replace local retries there together. Keep the throwing interface at the outside of that choice. Stop before a second open or submission on failed cleanup, including cached failure. Keep the direct catalog path independent when it needs no value binding. The fresh batch bridge shares recovery rules but no acquisition or retry with that host.

When an export breaks compatibility, migrate affected callers together per installation. Resolve aliases and derived types with the compiler. If a use cannot be resolved, name its location and leave the client untouched. Stage connected edits together. Running migration again must change nothing. Cross old and new clients with both package versions. Compatible pairs must give the usual result. Incompatible pairs must fail before any effect.

**Check the code that ships.** Disable shared behavior where the client gets it. Detect its absence even when fallback preserves the answer. Missing required runtime imports must stop loading before entry. For generated clients, cross build inputs with generator versions and check the emitted support. A missing required build input must stop generation before writes. Restore it and check recovery. A self-contained client must still run after removing its build tools.

Rebuild embedded imports against the candidate. Keep the old bundle as a control. [It can still run the old loader](measurements.md#construction-and-generated-bindings) after the installed package changes. Count loader entries in each shipped client. A mixed bundle needs both build and runtime checks. Package checks grant no publishing authority.

**Loader clients.** Compare [required calls](#verification) before and after migration. An unavailable host leaves that claim open. A version alone cannot identify [the installed code](measurements.md#construction-and-generated-bindings).

Exercise ordinary selection separately from forced transports. A launcher can force every route and never exercise the default. Trace conversion, batch, metadata, service construction, schema reads and the first catalog request through outer retries and the next call. Keep direct factories and synchronous calls after async open. Distinguish [known and unknown keys](measurements.md#runtime-permissions) from unavailable metadata. Force refusal, exhaust eligible routes, restore access and check recovery after expiry. Count forbidden opens even when the answer is correct.

Where a host supports independent owners, close one and use another and the borrowed service. Contrast refusal before construction with failure after publication. Check which owner the next lookup reaches and count constructors. A failed wrapper alone cannot show whether construction ran twice.

**Handoff.** Check inferred binding methods in sync and async clients. Reject visible async cleanup on the sync path. Repeat in JS and with widened types. Close during open. Require one release per unclaimed acquisition, no read of the binding's `then` property and continued use of delivered bindings.
