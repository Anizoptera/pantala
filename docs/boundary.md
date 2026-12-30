# How the boundary works

The [HLD](../HLD.md) says what the library is for. This page says how the shipped parts meet it and why they are built this way. The [README](../README.md) and the guides it links show how to use them.

## The parts

One Rust attribute describes a service. Everything else is derived from it.

| Part | Job | Code |
|---|---|---|
| Declaration | `#[calls::export]` reads the functions of a module and emits one C symbol, a TypeScript interface and a table of calls. For Kotlin and Java it prints classes from [a tree of the types](#kotlin-and-java) | `native-boundary-derive`, `src/types/service.rs`, `types/tree.rs`, `types/classes.rs` |
| Crossing | One native signature for every service: request bytes in, reply bytes out. A function of numbers alone has a symbol of its own for JavaScript. Numbers, truth values, text and lists of numbers cross as memory. The rest crosses as JSON or columns to JavaScript and [packed](#kotlin-and-java) to every other language | `src/calls.rs`, `calls/numbers.rs`, `calls/columns.rs`, `calls/packed.rs`, and `calls-input.ts`, `calls-values.ts` |
| Port | Whatever outlives one call: objects, later answers, streams and questions to JavaScript. One opened service has one port | `calls/port.rs`, `calls-port.ts` |
| Host | How bytes and wake-ups move on Bun FFI, Node FFI, Deno FFI, Node-API and WebAssembly | `calls-hosts.ts`, `calls-lanes.ts`, `native.ts`, `wasm.ts` |
| Opening | Which build answers, and who releases it | `acquire.ts`, `first-use.ts`, `ownership.ts` |
| Kotlin and Java | The same crossing, port and errors, with threads | `java/src`, `java/kotlin`, `calls/java.rs` |
| Libraries we did not write | Declared C functions and Blood | `c.ts`, `c-hosts.ts`, `layout.ts`, `blood.ts` |

All hosts share the crossing, the port protocol, the queue and the errors. A host adds only how it calls and how it is woken. A rule fixed once is therefore fixed on every route.

When a fallback copies borrowed memory, check what the callee sees through overlapping views and what the caller gets back after success and failure. Equal bytes at entry alone miss lost writes. Exercise allocation and release failures separately from a trap in the requested function.

**Blood memory.** Native calls borrow views. Wasm must preserve their overlap during the call and through copy-back. A call owns each connected range of borrowed bytes once. Each argument refers to its offset in that range. Separate disjoint ranges so a gap never lends unrelated caller data. The instance owns the allocator. A trap there makes further use unsafe even if the requested function never began.

**One signature that serves every function** is why the hosts need no table per function and why WebAssembly runs the same code. The symbol carries a fingerprint of all signatures and of the names of the module and its package, and the library answers one of all types inside them. A build from other source is refused while opening. That check comes before any call, because a changed field deep inside a type leaves every signature the same.

**Single values.** A number costs far less to pass than to print. If a function takes only numbers and truth values, each crosses as an `f64` of eight bytes, and so does an answer of one. This holds for the number of an object, a stream or a later call too. `f32` stays with the other values, because widening turns 0.1 into 0.10000000149011612. A 64-bit integer that an `f64` cannot hold is refused on either side.

**Registers.** A function that takes only such numbers and at once answers one, or nothing, also gets a symbol of its own, `<service>_<number>`, and JavaScript calls that with no buffer at all. This is a shortcut and never a second set of rules. Whatever is unusual goes through the general call: a wrong kind or number of arguments, a closed service or object, or a library that keeps an object of the caller, whose code could otherwise run inside with no bookkeeping around it. A refusal therefore reads the same on both ways. `NaN` means "ask why", because it cannot say whether Rust panicked, returned an `Err` or really answered `NaN`. JavaScript then sends `WHY_NAN`, and the thread that ran the call still holds the outcome. Every argument is an `f64`, the port and the object included: Node wraps a function with any integer argument in JavaScript code that costs more than the call. Kotlin and Java use the general call.

**Node passes addresses.** It looks up the address of a buffer anew in every call, which takes about 250 ns. Each lane therefore asks once for the addresses of its two buffers and calls `<service>_by_address`. A request over 16 KB, which does not fit them, still crosses as a view.

**The direct path is flat.** It runs in one frame without rest arguments, closures or views cut to size, since each costs more than the whole native call. Rust gets the full request buffer and its length. An addon gets the low 52 bits of the fingerprint as a number, because reading a text through Node-API takes longer than the call. A Wasm call skips the check of its arguments but never the guard around its imports. Without that guard a failed import, such as a stack overflow in a callback, makes later callbacks answer as if they had said no.

**An object costs the same whatever it can do.** Its methods are getters on one prototype that bind on first use. A bound method keeps the object alive when it is taken off.

**A C call** prepares its converters once, while opening, and calls with written out arguments. Building a list of them per call added about 110 ns on Node. Before each call Bun is asked for the buffer of a small array, since asking for it later moves the array while C still writes to the old place. Functions from the built-in compiler of Bun go through `CFunction`, because [a direct call reads integers wrongly](measurements.md).

**Text.** Bun stores a joined text in pieces and `TextEncoder.encode` is then up to 25 times slower, so the pieces are joined first. Deno decodes text of up to 1 MB 2 to 7 times faster when it may replace damage, so only an answer holding U+FFFD is decoded strictly as well.

**Only one version is spoken.** The library and each runtime carry the number of the protocol and compare it while opening. Fingerprints cannot replace that: the Rust crate writes both the library and the table, so the two agree even beside an older npm package or jar, which would then misread bytes in silence. Raise the number with the protocol instead of supporting both sides of a change.

**Every number with a meaning on both sides stands once, in `calls/wire.rs`.** `cargo test` writes the lists of the TypeScript and Java runtimes from it and fails when one was out of date, so commit what it wrote and build the runtimes again. Never type such a number in a runtime: a wrong one can cost nothing but speed, and then no call fails. A second test ties the protocol to these numbers and to the bytes of columns and packed values. It cannot see a change in JSON with something beside it or in what a generated table means.

## Choosing a build

Before asking about a trade-off, run the operation on the permitted builds. A successful open can hide a refused callback. Where one build preserves the operation and another loses it, the [HLD](../HLD.md#who-decides) already decides. Respect explicit caller order.

A build is ruled out **before** it loads, or it ends the search. Loading runs initializers, so once a library was entered nobody can prove that a second attempt is harmless.

An object or an immediate callback needs a port for identity. Check worker permission for the whole table before loading if any member needs a reply worker, including a joined module or generated stream read. Only the first valid delayed submission needs to start it. The port owns that worker through shutdown. If access disappears before startup, refuse before Rust can run. Losing a worker after submission leaves effects uncertain.

An addon supplied by the caller can still need its file on the thread waiting for events. Losing that thread ends the port. Fail submitted calls as uncertain, refuse queued calls before entry and release the port once. Reopening for another call cannot recover an earlier reply.

Port numbers are local to a loaded library. Before waiting, compare the pinned function address on Node FFI. Addons hide that address, so compare a port fingerprint from the native registry. A replaced file can export identical signatures and use the same port number for unrelated work, and a waiter would then wait there forever.

An offer may include a host API absent from this process. Keep that route in the attempt list with its reason. Requiring its loader just to describe the offer would prevent the selector from reaching Wasm.

- macOS examines a library when anybody first maps it for execution and remembers the result. The mapping thread waits. Map one page on another thread while opening still looks at files: that runs no initializer, so nothing was entered and the caller can still withdraw. Never load the library there. Its initializers belong to the thread that opens it and an addon would register twice. Infer a new file from its access time, because asking the kernel costs every later opening an FFI library.
- Give other work a turn between checking a file and loading it, and pass the timers too: an answer about a file is an I/O event, and immediates after one run before any timer. In a cold process checking, loading and binding each take a few milliseconds and otherwise join. Loading and binding stay together, because only then can a failure still give the library back.
- Advance on a missing file, permission or interface only when the host can establish that before loading. A host may grant loading without file inspection. Opening an addon also leaves immediate callbacks unavailable. Check the actual operation when judging a route.
- Whatever fails afterwards stops with `effect: "uncertain"`: a missing symbol, another fingerprint, a trap or a throw.
- Check the grant right before dispatch, including on objects and stream readers. A generated service does this itself, so nothing around it asks a second time: on Deno the question costs more than a small call. Node is asked only when it runs under its permission model, since nothing can take the grant away otherwise. An object can outlive the grant, and conversion or a queue can separate the first check from entry. Keep cleanup independent of admission. A cached service can answer again when the grant returns.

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
- **An object on its way to Rust** has no owner there until Rust reads the message, and that can be long after JavaScript closed or forgot it. For a call JavaScript puts off the release until the call ended. An answer to a callback has no such end, so it lists the objects it names and Rust takes hold of them while it arrives.
- **Queued events.** Keep the payload and its handle grants in one queue entry. Answers, callback questions and stop receipts have different withdrawal rules. Only the reader writes the wire header, after releasing the queue lock. Otherwise every producer copies its payload while all peers wait and cancellation can discard that whole copy.
- **Collection.** A size alone transfers no handles. The payload and its grants stay together until the bytes are collected, and the next call on that thread drops them if nobody did.
- **Withdrawal.** The queue keeps the order as numbers and the events by number. A cancelled event goes at once with its payload. Its number stays until the queue passes it.
- **Memory** lent to a call is borrowed until the call returns. Whatever Rust keeps is copied first, and so is whatever JavaScript receives. A caller may reuse or transfer its buffer as soon as the call was made.
- **A generated callback** lives as long as the call that received it. Clear the function and port together when the call ends. A promise kept by the caller can stay pending forever. Its late answer or failure must not run a printer after cancellation.
- **An object of the caller** that Rust keeps takes one number per function, in the order of the trait. Its table in JavaScript or Java holds the object until Rust drops its side and says so, or the service closes. If the call that brings it is refused before Rust runs, the table forgets it again. Its failures belong to Rust alone, because the call that runs around a question need not know the object. Do not rethrow them there, unlike those of a callback.
- **A question nobody waits for** is withdrawn. Rust sends that only for a question the host already took, and takes the others out of the queue. The host then fires the signal, cancels the coroutine or interrupts the thread, and drops the late answer.
- **Hearing Rust while no call runs.** A host listens as long as Rust keeps something, without keeping the process alive for it. It must also stop listening by itself once the program gave up native access.
- **Immediate arguments.** Collect into the reply room at the current depth and decode before invoking JS. A nested call can overwrite the room once its arguments have become independent values.
- **A C registration** with `keep: true` lives until the library closes, and each has another address even for the same function. A caller that adds and removes by address, or makes one per subscription, needs `cCallback`, which owns its address until it is closed. Freeing waits for a turn of the event loop, because C can still be inside that very function. Withdrawal in C does not notify the binding. Bound registrations per opening and wait for C to stop using them before closing.
- **What a C struct points to** lives as long as the memory of the struct, or until the field is written again. C reads the text long after `write` returned, and an address keeps nothing alive.
- **A synchronous callback failure** belongs to the innermost active C call on this JS thread. Save the first cause until C returns and restore the enclosing call on every exit. A queued delivery has no waiting caller and must report separately.
- **Generated callbacks** prepare either an answer or a failure before sending. Send once. A failed send cannot establish that the producer received nothing. A nested trap stops the service, so preserve the original error for the enclosing caller and never send into the stopped instance.

## Work that takes time

- **Limits.** Encoded input and an allowance per call count against the budget of an open module, even without a concurrency limit. Numbers that cannot fit are refused before they are copied, everything else once it is encoded. Waiting calls keep their order and their own copy of the arguments. A single oversized call may run alone, and stream reads pass so a producer can make progress. Once submitted, a cancelled future can hold input even before its first poll. The first-poll flag of the task tells the effect, and the receipt for its drop returns the capacity.
- **Turns.** Measure from the same start across ports on the JS thread. Check before polling, since a callback can spend the remaining time after waking another service. Where the host can resume without a timer, starting column decoding shortens the rest of the turn for every port. Otherwise a sibling can start a long poll while a ready reply waits. Limit steps too, since a clock can stand still until I/O. Idle ports collect cancellation receipts before admission. A synchronous call, JSON parse or Wasm poll can still exceed the [frame goal](measurements.md#turns-of-about-2-ms).
- **Large replies.** Keep one suspended column reader at the head of each port. Its event owns its bytes after collection. Columns carry no handles, so cancellation can drop partial rows without calling Rust to free them. Shared lane storage expires on the next call. Consume it before yielding. The same decoder finishes inline on direct calls.
- **Before enqueue.** A JS reader cannot give a small reply priority over a complete event ahead of it. Let other futures run during long Wasm list encoding. Keep unfinished columns private to the producing future so a cancellation drops them and a JSON fallback replaces the whole attempt.
- **Cancelling** rejects at once and drops the Rust future at its next `.await`. A function that must clean up takes a `Cancellation` and still delivers its answer.
- **Streams** reserve the service when JavaScript asks for an item. Only one poll runs at a time. Waiting until the poll to reserve would let shutdown drop queued reads. A reader can drain a delivered batch after shutdown without touching Rust. Each outstanding request retains a promise, so await one before asking for the next to bound the queue. Reads grow only while JavaScript takes everything, because a reader who leaves after one item must not make Rust produce a thousand. They shrink when a reply passes 64 KB, since one JSON parse cannot yield. Wasm has no clock of its own and borrows `performance.now()` through an import, because a poll there holds up the event loop. Where a host stops that clock during a call, only the number of items bounds a read.
- **Waking.** Bun FFI can signal the main thread directly. A worker can disappear with a signal in flight, so use a message there. Its waiter binds the pinned entry without reopening the file. Node FFI and addons without a native wait use a worker that waits in Rust and sends only a wakeup. A getter can queue work before that worker exists. Keep the host alive for submitted calls and for stop receipts blocking admission. A queue position alone cannot own a listener.
- **Questions.** Rust usually reacts to an answer within a microsecond, by asking again or by finishing. Two threads that sleep in between pay for waking each other every time. So an answer from JavaScript also takes the next event, and its thread stays up to 10 µs for one. No signal is sent meanwhile. Mark it as staying before Rust learns of the answer, or a fast reaction still sends one. Repeated misses make it stay ever more rarely. The worker watches up to 50 µs for the answer to its question, but only if that is the only one. More watching workers made eight chains slower and cost three times the CPU. With one core nobody watches. Do not let idle workers watch for new calls either: it saved a third of the latency and cost up to 60 % more CPU for every call.
- **Workers.** Only one is on its way to the queue at a time. When it arrives and more is waiting, it calls the next before it starts its own work, which may block. Waking one for every call made many short calls fight over the lock of the queue, at [four times the CPU](measurements.md#how-answers-cross). Wake it after unlocking, or it only waits for that lock.
- **Deno.** A nonblocking wait needs only a file grant. For an addon loaded here or supplied from the exact file's module cache, use the generated entry for wakeups only after matching the live port fingerprint. Opening a file that is not loaded would run its initializers, so wrapped exports take the worker. A mismatch must stop submission. Keep the wait binding through the last wakeup and never start a wait after close.
- **Wasm polling.** An empty reply lets JS sleep. A poll that leaves runnable work but no event answers with one byte, which asks JS to poll again. Closing still drops queued cancellations before the last driver disappears.

Apply the shared turn budget to stream reads that can settle without another poll. Returning an iterator must cancel the poll immediately. The promises already queued behind it can otherwise occupy the whole thread even after Rust has stopped.

## Kotlin and Java

Only `Carrier` knows how a call reaches Rust: a number, a request, room for the reply and its length. JNI, `java.lang.foreign` and JNA each implement that and nothing else, so a rule about values, objects or endings exists once.

- **Memory.** Requests and replies lie outside the collector's reach and each thread keeps its own. Copying Java arrays through JNI cost [several times a small call](measurements.md#ways-into-rust-from-java), and lending them, or a call marked critical on Android, stops the collector until Rust returns. A reply that does not fit is collected before the thread does anything else, because a virtual thread can wake up on another native thread.
- **Port.** It has no home thread. The library closes it once the last admitted call has left, so any thread may call and close.
- **Later answers.** The thread of Rust that finished the work carries its answer into Java, because waking another for that took a third of the whole call. It does so only while the waiting thread sleeps and nobody else is carrying one: awake, that thread takes many answers faster than many threads that meet at one lock. The waiting thread also brings questions and whatever Java did not take from a thread it turned away. A thread of Rust starts without the class loader of the program, so it gets the one that its library was first used with.
- **Java classes from Rust.** The types of a declared method write its JNI descriptor, so the call and the lookup cannot disagree. All members of a class are looked up together before the first call. Duchess reads the class files while it compiles, which needs a JDK there, and still meets another version of the class at the call. A thread of Rust sees only the classes of the system on Android, so the first call through JNI leaves the class loader of its generated class.
- **JNI names** hold the fingerprint of the service. A library built from other source fails to link, and nobody lists the services. A Rust program that starts Java registers them itself, because Java looks for names only in libraries it loaded.
- **Packed values.** Only JavaScript has a JSON parser in its engine. Every other language would spend most of a call printing and reading digits, so a port for all threads sends each value as its kind and its bytes. The name of a field crosses once and is a number after that. It stays readable without a schema, so flattened, skipped and untagged fields work as in JSON, and both forms follow the same serde types. Raw JSON inside an answer becomes such values too, so a client needs one reader. A client with two kept the second for this alone, and every answer with raw JSON was written twice. In a list, records of nothing but numbers and truth values stand as rows: names and kinds once, then the bare values. serde still sees each field, so a hand-written `Deserialize` keeps its checks, where a layout made by the derive would pass them by. The first element that is no such record ends the rows and crosses as any other value, after its `Serialize` ran a second time. In Java only the list of the matching class reads rows as they are. For every other reader `ValueReader` first turns them back into ordinary records. Half a surrogate pair, which JavaScript can store as an escape, arrives as U+FFFD, because a text of Rust cannot hold it.
- **Types.** The tree says what JSON holds: records, choices with serde's tagging, lists and widths. TypeScript keeps its own printer, because it prints generic types and what the author wrote in `ts(type)`, while a reader in Java needs each filling with its fields. Both ask the same functions for serde's rules.
- **One Java object per Rust object.** Two would close one number twice.
- **Shrinking.** R8 moves classes to other packages. Whatever is found by name needs a rule in `java/META-INF` and may not rely on sharing a package. Only the shrunk run of `check:android` can show it.
- **A Rust thread that calls Java** stays attached until it ends, as a daemon wherever a program waits for its other threads. Attaching takes far longer than a call, and Android ends the program if a thread ends attached. Something the thread keeps can be dropped after that and still call. It gets an error, because nothing would detach the thread again. The GNU build for Windows drops it earlier, and Java still answers.

## Refuse, never guess

Print the checked fields and list elements from an owned copy. Printing the original would read getters twice and could send what was never checked. A `Map` or `NaN` in JSON is refused. Missing fields are omitted and missing list elements mean `null`.

## Revealing less

`withhold` keeps the module name out of the C symbol and producer failure text out of JS replies. Check the [combined exposure](measurements.md#consumer-trials) of the generated client, native and Wasm builds. The installed check rejects internal names in these fixtures. It cannot hide public JS names, shared identifiers, panic literals, stderr or source paths. Keep sensitive data out of diagnostics on the producer side.

## Checks

Use these checks for the cases their drivers generate:

- [Each value](../scripts/every-value.mts) arrives as itself or is refused. The kinds of value come from the host's own list of classes.
- [Lifetimes](../scripts/every-ending.mts) exercise sequences of calls and endings. Add a direct race test when a sequence needs to stop inside a call.
- [Build choices](../scripts/every-choice.mts) check availability and order for a stateless word service and require a callback answer without FFI. The [service client](../scripts/service-client.mts) checks a joined service under a file grant.

[Kotlin and Java](../java) have the same two laws in their clients: drawn values that must come back equal, and threads that call, cancel and close in random order.

Add a kind of value, a route, an owner or a way to end to the law first and plant the defect it must catch. The other [clients](../scripts) hold what a law cannot derive: permissions, workers, browsers and foreign libraries. They run against the packed archive in an outside folder, because an import inside the repository hides packaging errors.
