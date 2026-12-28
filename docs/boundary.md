# How the boundary works

The [HLD](../HLD.md) says what the library is for. This page says how the shipped parts meet it and why they are built this way. The [README](../README.md) shows how to use them.

## The parts

One Rust attribute describes a service. Everything else is derived from it.

| Part | Job | Code |
|---|---|---|
| Declaration | `#[calls::export]` reads the functions of a module and emits one C symbol, a TypeScript interface and a table of calls | `native-boundary-derive`, `src/types/service.rs` |
| Crossing | One native signature for every service: request bytes in, reply bytes out. Text and lists of numbers cross as memory, the rest as JSON, large answers as columns | `src/calls.rs`, `calls/numbers.rs`, `calls/columns.rs`, and `calls-input.ts`, `calls-values.ts` |
| Port | Whatever outlives one call: objects, later answers, streams and questions to JavaScript. One opened service has one port | `calls/port.rs`, `calls-port.ts` |
| Host | How bytes and wake-ups move on Bun FFI, Node FFI, Deno FFI, Node-API and WebAssembly | `calls-hosts.ts`, `calls-lanes.ts`, `native.ts`, `wasm.ts` |
| Opening | Which build answers, and who releases it | `acquire.ts`, `first-use.ts`, `ownership.ts` |
| Libraries we did not write | Declared C functions and Blood | `c.ts`, `c-hosts.ts`, `layout.ts`, `blood.ts` |

All hosts share the crossing, the port protocol, the queue and the errors. A host adds only how it calls and how it is woken. A rule fixed once is therefore fixed on every route.

When a fallback copies borrowed memory, check what the callee sees through overlapping views and what the caller gets back after success and failure. Equal bytes at entry alone miss lost writes. Exercise allocation and release failures separately from a trap in the requested function.

**Blood memory.** Native calls borrow views. Wasm must preserve their overlap during the call and through copy-back. A call owns each connected range of borrowed bytes once. Each argument refers to its offset in that range. Separate disjoint ranges so a gap never lends unrelated caller data. The instance owns the allocator. A trap there makes further use unsafe even if the requested function never began.

**One signature for every service** is why the hosts need no table per function and why WebAssembly runs the same code. The symbol carries a fingerprint of all signatures, and the library answers one of all types inside them. A build from other source is refused while opening. That check comes before any call, because a changed field deep inside a type leaves every signature the same.

Keep the joined declaration and its offsets together. Only the join can certify that its copies contain plain values throughout. A frozen caller object can still have getters. Copy other declarations at the point of binding so later edits cannot change what a checked symbol means.

## Choosing a build

Before asking about a trade-off, run the operation on the permitted builds. A successful open can hide a refused callback. Where one build preserves the operation and another loses it, the [HLD](../HLD.md#who-decides) already decides. Respect explicit caller order.

A build is ruled out **before** it loads, or it ends the search. Loading runs initializers, so once a library was entered nobody can prove that a second attempt is harmless.

An object or an immediate callback needs a port for identity. Check worker permission for the whole table before loading if any member needs a reply worker, including a joined module or generated stream read. Only the first valid delayed submission needs to start it. The port owns that worker through shutdown. If access disappears before startup, refuse before Rust can run. Losing a worker after submission leaves effects uncertain.

An addon supplied by the caller can still need its file on the thread waiting for events. Losing that thread ends the port. Fail submitted calls as uncertain, refuse queued calls before entry and release the port once. Reopening for another call cannot recover an earlier reply.

Port numbers are local to a loaded library. Before waiting, compare the pinned function address on Node FFI. Addons hide that address, so compare a port fingerprint from the native registry. A replacement can export identical signatures and use the same port number for unrelated work. Older addons return only the type fingerprint and need a stable file through shutdown.

An offer may include a host API absent from this process. Keep that route in the attempt list with its reason. Requiring its loader just to describe the offer would prevent the selector from reaching Wasm.

- macOS examines a library when anybody first maps it for execution and remembers the result. The mapping thread waits. Map one page on another thread while opening still looks at files: that runs no initializer, so nothing was entered and the caller can still withdraw. Never load the library there. Its initializers belong to the thread that opens it and an addon would register twice. Infer a new file from its access time, because asking the kernel costs every later opening an FFI library.
- Advance on a missing file, permission or interface only when the host can establish that before loading. A host may grant loading without file inspection. Opening an addon also leaves immediate callbacks unavailable. Check the actual operation when judging a route.
- Whatever fails afterwards stops with `effect: "uncertain"`: a missing symbol, another fingerprint, a trap or a throw.
- Check the grant again before dispatch, including on objects and stream readers. An object can outlive the grant, and conversion or a queue can separate the first check from entry. Keep cleanup independent of admission. A cached service can answer again when the grant returns.

A stateless service checks the selected instance before reading arguments. A trap retires all its lanes, including reserve and collect. Replace that instance on the next call. Never restart on the strength of a thrown error. A getter can throw another instance's refusal after doing work.

Each stateless route owns its last opening result. A previous refusal can save a disk lookup while another route answers. Before failing, refresh only refusals carried over from an earlier call. A fresh failure gives no reason to repeat the same lookup or run a caller's loader twice. A failed initializer remains terminal.

## What an error promises

Scope the effect to the public operation. A caller-defined Wasm method can run several exports or do its own work. Its owner must treat a thrown inner refusal as uncertain for the outer call and keep the original cause. Only the direct export knows that its own argument check prevented entry.

Every failure says `effect: "none"` or `"uncertain"`. `"none"` is promised only where this library knows that the function was not entered: a refused argument, a full queue, a closed service, a cancellation before the start. Everything else is uncertain, also when the answer was merely lost. Whoever sees `"uncertain"` decides whether repeating is safe. The library never repeats by itself.

A loader's own error can name private paths. It stays in `error.causes`, and the message contains only words of this library.

## Who owns what

- **The library** stays loaded once its own threads run. A host unloads libraries when a worker ends, and a thread that wakes up afterwards would continue in code that is gone.
- **A service** refuses new calls, answers accepted ones and drops the objects. The generated service counts admissions through both the service and its objects. Let it start closing immediately. Waiting for promises on the outer view first would leave detached methods usable during shutdown.
- **A Wasm opening** owns its instance, projection and release hook together. The reusable binding holds the compiled module and supplied imports. An imported memory can therefore outlive every opening.
- **Service lifetime.** One phase per instance controls admission, dispatch and cached reuse. Open accepts calls. Closing drains admitted work. Stopped rejects submitted calls as uncertain and queued calls before entry. Any Wasm trap must notify the service immediately, even in a direct call. A pending callback may never wake it again.
- **An object** belongs to the service that made it. JavaScript holds a counted reference. Rust frees it on `close()`, after garbage collection, or when the service or its thread ends, whichever comes first. An answer that never arrives frees the objects inside it.
- **Queued events.** Keep the payload and its handle grants in one queue entry. Answers, callback questions and stop receipts have different withdrawal rules. Only the reader writes the wire header, after releasing the queue lock. Otherwise every producer copies its payload while all peers wait and cancellation can discard that whole copy.
- **Collection.** A size alone transfers no handles. Keep the payload, any event header and its grants together until the caller receives the bytes. Abandoning a reply or collecting into too little space releases the grants. Reserving Wasm storage must leave the reply intact.
- **Withdrawal.** Remove either end directly. For large bursts with interior cancellations, index live queue positions by the port's unique IDs. Leave empty slots in place until compaction costs at most one move per hole. Never retain a cancelled payload or count a hole as work when deciding to wake the reader.
- **Memory** lent to a call is borrowed until the call returns. Whatever Rust keeps is copied first, and so is whatever JavaScript receives. A caller may reuse or transfer its buffer as soon as the call was made.
- **A generated callback** lives as long as the call that received it. Clear the function and port together when the call ends. A promise kept by the caller can stay pending forever. Its late answer or failure must not run a printer after cancellation.
- **Immediate arguments.** Collect into the reply room at the current depth and decode before invoking JS. Check the producer's byte count before reading reused memory. A nested call can overwrite the room once its arguments have become independent values.
- **A C registration** with `keep: true` lives until the library closes. C can distinguish registrations by address even for the same function. Register once and multiplex subscriptions by context where C allows it. Withdrawal in C does not notify the binding. Bound registrations per opening and wait for C to stop using them before closing.
- **A synchronous callback failure** belongs to the innermost active C call on this JS thread. Save the first cause until C returns and restore the enclosing call on every exit. A queued delivery has no waiting caller and must report separately.
- **Generated callbacks** prepare either an answer or a failure before sending. Send once. A failed send cannot establish that the producer received nothing. A nested trap stops the service, so preserve the original error for the enclosing caller and never send into the stopped instance.

## Work that takes time

- **Lost cancellation reply.** Only a recognized producer reply distinguishes released capacity from work that still owns it. If that reply is lost or invalid, stop the port before its queue can dispatch again. Waiting for a receipt could strand the queue because completed work owes none.
- **Limits.** Charge encoded input and a per-call allowance per open module, even without a concurrency limit. Waiting calls keep their order and their own copy of the arguments. A single oversized call may run alone and stream reads bypass admission to let a producer make progress. Once submitted, a cancelled future can hold input even before its first poll. Use the task's first-poll flag to report effects and its drop receipt to return capacity. A JS-only waiter has no Rust owner and needs no receipt.
- **Turns.** Measure from the same start across ports on the JS thread. Check before polling, since a callback can spend the remaining time after waking another service. Where the host can resume without a timer, starting column decoding shortens the rest of the turn for every port. Otherwise a sibling can start a long poll while a ready reply waits. Limit steps too, since a clock can stand still until I/O. Idle ports collect cancellation receipts before admission. A synchronous call, JSON parse or Wasm poll can still exceed the [frame goal](measurements.md#turns-of-about-2-ms).
- **Large replies.** Keep one suspended column reader at the head of each port. Its event owns its bytes after collection. Columns carry no handles, so cancellation can drop partial rows without calling Rust to free them. Shared lane storage expires on the next call. Consume it before yielding. The same decoder finishes inline on direct calls.
- **Before enqueue.** A JS reader cannot give a small reply priority over a complete event ahead of it. Let other futures run during long Wasm list encoding. Keep unfinished columns private to the producing future so a cancellation drops them and a JSON fallback replaces the whole attempt.
- **Cancelling** rejects at once and drops the Rust future at its next `.await`. A function that must clean up takes a `Cancellation` and still delivers its answer.
- **Cancellation compatibility.** The first flag requests a receipt for running work. A second flag allows `discarding` for an unpolled task. Either old peer preserves the earlier `false` reply without a receipt for that task. Upgrade both ends before relying on accounting through executor delay.
- **Streams** reserve the service when JavaScript asks for an item. Only one poll runs at a time. Waiting until the poll to reserve would let shutdown drop queued reads. A reader can drain a delivered batch after shutdown without touching Rust. Each outstanding request retains a promise, so await one before asking for the next to bound the queue.
- **Waking.** Bun FFI can signal the main thread directly. A worker can disappear with a signal in flight, so use a message there. Its waiter binds the pinned entry without reopening the file. Node FFI and addons without a native wait use a worker that waits in Rust and sends only a wakeup. A getter can queue work before that worker exists. Keep the host alive for submitted calls and for stop receipts blocking admission. A queue position alone cannot own a listener.
- **Deno.** A nonblocking wait needs only a file grant. For an addon loaded here, supplied from the exact file's module cache or already loaded according to the system, use the generated entry for wakeups only after matching the live port fingerprint. Opening a file that is not loaded would run its initializers. A missing symbol or legacy signature needs the worker. A mismatch must stop submission. Keep the wait binding through the last wakeup and never start a wait after close, even when a drain still sees stop receipts.
- **Wasm polling.** An empty reply lets JS sleep. A poll that leaves runnable work but no event must instead ask JS to poll again. Only mode 2 accepts that one-byte continuation. Older hosts use mode 0 and need Rust to drain the queue. Older producers treat mode 2 as mode 0. Closing still drops queued cancellations before the last driver disappears.

Apply the shared turn budget to stream reads that can settle without another poll. Returning an iterator must cancel the poll immediately. The promises already queued behind it can otherwise occupy the whole thread even after Rust has stopped.

## Refuse, never guess

Print the checked fields and list elements from an owned snapshot. Printing the original after checking it reads getters twice, and a later field can change an earlier one. Isolate the encoder's lists from inherited printers. Capture byte spans per occurrence because two fields can share storage yet show different bytes. A `Map` or `NaN` in JSON is refused. Missing fields are omitted and missing list elements mean `null`.

Reserve the call allowance before conversion. Grow the same reservation before allocating numeric arrays and copying nested spans, and while walking JSON. Use a lower bound until encoding settles the exact length. A worst-case UTF-8 estimate would reject valid calls. A check only after encoding would let a getter spend the same budget again. Temporary memory still scales with the JSON structure and copied spans.

## Revealing less

`withhold` keeps the module name out of the C symbol and producer failure text out of JS replies. Check the [combined exposure](measurements.md#consumer-trials) of the generated client, native and Wasm builds. The installed check rejects internal names in these fixtures. It cannot hide public JS names, shared identifiers, panic literals, stderr or source paths. Keep sensitive data out of diagnostics on the producer side.

## Checks

Use these checks for the cases their drivers generate:

- [Each value](../scripts/every-value.mts) arrives as itself or is refused. The kinds of value come from the host's own list of classes.
- [Lifetimes](../scripts/every-ending.mts) exercise sequences of calls and endings. Add a direct race test when a sequence needs to stop inside a call.
- [Build choices](../scripts/every-choice.mts) check availability and order for a stateless word service and require a callback answer without FFI. The [service client](../scripts/service-client.mts) checks a joined service under a file grant.

Add a kind of value, a route, an owner or a way to end to the law first and plant the defect it must catch. The other [clients](../scripts) hold what a law cannot derive: permissions, workers, browsers and foreign libraries. They run against the packed archive in an outside folder, because an import inside the repository hides packaging errors.
