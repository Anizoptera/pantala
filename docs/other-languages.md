# Bindings between other languages

Check any binding between Rust and another language against this page, so that no job a caller needs is missed. The [HLD](../HLD.md) requires Rust with Kotlin and Java, on the JVM and on Android. It names Rust with Blood, in both directions, and with others as a possible direction.

The list of jobs comes from [Diplomat at `17161af9`](https://github.com/rust-diplomat/diplomat/tree/17161af9), read from its code on 2026-12-29, with the APIs in `feature_tests/src/`, which show the odd cases. Of the steps in `core/src/hir/` that turn a module into the description, what they refuse was read. It generates bindings to one Rust library for many languages. It shows what callers need and never prescribes an interface.

**What runs here today:** Rust with JavaScript, [Kotlin and Java](compatibility.md#kotlin-and-java) in both directions, [Blood calling Rust](blood.md) with generated types, and JavaScript calling [Blood](compatibility.md#blood), both as experiments. [Rust calls Blood](blood.md#call-blood-from-rust) through the C header that Blood writes.

**Another generator for Blood exists.** [uniffi-bindgen-blood `42ef303e`](https://github.com/sorinirimies/uniffi-bindgen-blood/tree/42ef303e) writes Blood that calls a UniFFI library, read from its manual on 2026-12-31. It takes numbers, text, bytes, records, enums with data, maps, errors with data, and objects as `linear` types, so the compiler refuses a forgotten close. An `async fn` blocks its caller, and with a time limit it is cancelled. It refuses functions passed to Rust, objects inside records, and streams, and was tested with Blood 0.0.23 on Linux x64 only. Blood calling Rust is its only direction.

## How Diplomat works

1. The author writes a module marked `#[diplomat::bridge]` that holds the whole public API: thin types and methods around the real library.
2. A macro turns each method into an `extern "C"` function named `Type_method`.
3. A separate tool reads only those modules, checks them against the rules below and hands one description of the API to a generator per language.

Every language therefore shares one C interface, and a generator adds only what is natural in its language. The price is that the author repeats the API in the bridge module. A type or method that a language cannot express is refused during generation or switched off for that language by an attribute.

Calls start on one side only. The other language calls Rust, and Rust reaches back only through a function or an object passed to it.

## The jobs

"Here" is what a [generated service](../README.md#call-rust-from-javascript) does for JavaScript, and unless a cell says otherwise for Kotlin and Java too.

| Job | How Diplomat does it | Limits there | Here |
|---|---|---|---|
| Numbers, truth values, characters | As themselves, up to 64 bits | 128-bit integers are refused for C, .NET, Kotlin and Dart. JavaScript takes one alone but never a list of them | Also 128 bits, through `calls::BigInt` |
| Text as an argument | Address and length. The author chooses checked UTF-8, unchecked UTF-8 or [UTF-16](https://github.com/rust-diplomat/diplomat/blob/17161af9/book/src/types/slices.md), so a language with UTF-16 strings can skip a conversion | Checked UTF-8 trusts the caller. Wrong bytes are undefined behaviour | UTF-8, checked |
| Text as an answer | Rust writes into a [growing buffer of the caller](https://github.com/rust-diplomat/diplomat/blob/17161af9/book/src/types/write.md), such as a C++ `std::string`, without a string of its own in between | C and C++ alone get this for lists of numbers | An owned copy |
| Lists | Address and length for numbers, texts, flat records and objects | .NET takes no lists of texts. An answer cannot borrow from a list of objects. Only .NET takes back an owned list, and only of bytes | Any depth. Lists of numbers cross as memory |
| Records | Passed by value with a fixed C layout | Only fields of the kinds in this table. A record that owns an object can only be an answer | Whatever serde writes |
| Enums | A number | No enum with data in it | With data |
| Missing values and errors | A union of both values and a flag. An object uses the null address. Becomes an exception, a result type or `null`, as the language prefers | `Result` only as the whole answer | `null`, and `{ ok, value }` or `{ ok, error }` |
| Objects | Stay in Rust behind an address. The language's collector frees them, and in C and C++ their owner does | [An object cannot be given back](https://github.com/rust-diplomat/diplomat/blob/17161af9/book/src/types/opaque.md#boxes-are-return-only) for Rust to own, because a collector cannot prove that nobody else holds it. Among the languages with a collector only .NET can close one early, as an option | Counted, so Rust can keep one. `close()`, `using` and collection |
| An answer that borrows | The answer holds [a reference to everything it may borrow from](https://github.com/rust-diplomat/diplomat/blob/17161af9/core/src/hir/methods/borrowing_param.rs), found from the lifetimes in the signature. Borrowed text is copied into memory that lives as long | Lifetimes must be written out. C and C++ get only a sentence in the documentation | The child owns a `Held` of its parent |
| Changing an object while others read it | The author must mark a type as changeable. .NET counts changes and refuses a view made before one | [Not checked elsewhere](https://github.com/rust-diplomat/diplomat/blob/17161af9/book/src/safety.md), and neither is use from several threads | Methods take `&self`, and Rust requires `Send` and `Sync` |
| Functions passed to Rust | Three addresses: the data, the function and [what frees the data](https://github.com/rust-diplomat/diplomat/blob/17161af9/runtime/src/callback.rs). Rust frees it when it drops the function, so it may keep one marked `'static` | Not inside records. Not in Dart or JavaScript. References as arguments need an unsafe setting, because the function could keep them | One per argument, for the length of the call. One that Rust keeps is an object, as below |
| An object that implements a Rust trait | The same with a table of functions. Rust may keep it | Argument only | The same, and [Rust may keep it](javascript.md#let-rust-keep-your-object). Argument only |
| A passed function that fails | In .NET and Python it [must return a `Result`](https://github.com/rust-diplomat/diplomat/blob/17161af9/book/src/attrs/fallible_callback_returns.md) whose error has a case reserved for this. An exception or a wrong type becomes that case | Kotlin does not require it, and the wrapper it generates catches nothing | Rust gets an error and the caller gets the original exception. A method of a trait must return a `Result` |
| What feels natural in the language | Attributes for constructors, properties, iterators, `[]`, operators, comparison, conversion to text, namespaces, default values and tuples. The author can add [code of their own](https://github.com/rust-diplomat/diplomat/blob/17161af9/book/src/attrs/custom_extra_code.md) in C++ and Python | Differs widely, see below | Functions, methods and `for await`. In Kotlin and Java also `equals`, `hashCode`, `toString`, `use` and `suspend` |
| An API that a macro writes | `#[diplomat::macro_rules]` lets a macro of the bridge module write methods in it | One form without repetition | `macro_rules!` writes [the whole module](javascript.md#arrange-modules), in any form |
| A different API per language | Rename, switch off or replace a method by language or by what the language supports | The author keeps the variants in step | None |
| Old clients of a new library | A method can [keep its old C name](https://github.com/rust-diplomat/diplomat/blob/17161af9/book/src/abi.md) beside a new one | By hand | A stale build is refused |
| Replacing an object in tests | Kotlin can get an interface for each object | Kotlin only | The generated TypeScript interface. Classes in Kotlin and Java |
| Documentation | Rust comments reach the generated code | | Rust comments and `#[deprecated]` reach every language |
| Trying a library out | A [web page with a form](https://github.com/rust-diplomat/diplomat/blob/17161af9/docs/demo_gen.md) for each function that returns text. It asks for simple values and makes the objects the function needs from them | The author marks how each object is made | Nothing |

## What each language gets

These are the switches each generator sets for itself in `attr_support()`. A switch says that the generator accepts the feature, not that every type works with it.

| | C | C++ | Python | .NET | Kotlin | Dart | JavaScript |
|---|---|---|---|---|---|---|---|
| Passed functions and traits | yes | yes | yes | yes | yes | | |
| Failure of a passed function required in its type | | | yes | yes | | | |
| Constructors | | | yes | | | yes | yes |
| Properties | | | yes | yes | | yes | yes |
| Iterators | | yes | yes | | yes | yes | yes |
| `[]` | | yes | yes | | yes | yes | |
| Conversion to text | | | yes | | yes | yes | |
| Comparison | | yes | yes | | | yes | |
| Arithmetic | | yes | yes | | | | |
| Functions without a type | yes | yes | yes | | | | |
| Records lent to Rust instead of copied | yes | yes | yes | | | yes | |
| Lent records Rust may change | yes | yes | yes | | | | |
| Lists Rust may change | yes | yes | | yes | | | |
| Lists of objects | yes | yes | yes | | | | yes |
| Lists given to Rust for good | | | | | yes | yes | yes |
| UTF-16 text written by Rust | yes | yes | | | yes | yes | yes |

The other switches cover smaller matters: overloading, default values of arguments (a literal, or `None` for one that may be missing), tuples, records that may gain fields, properties of a type, partial comparison and text or lists that live as long as the program.

The switches leave out what a generator still refuses while it runs. .NET has the longest list, mostly about answers that borrow. Kotlin, Dart and JavaScript stop with a panic of the generator for some types instead of naming the method. Search `push_error` and `panic!` under `tool/src` for the language in question.

A generator for [Rust itself](https://github.com/rust-diplomat/diplomat/blob/17161af9/tool/src/rust/mod.rs) calls the C interface from another Rust program and expresses borrowing as real lifetimes. It is experimental and silently leaves out methods it cannot express.

## What Diplomat does not answer

Its core, runtime, macro and tool contain nothing for these. Take them from elsewhere.

| Job | Why a binding needs it | Where to look |
|---|---|---|
| Work that takes time, streams, cancelling | A long call blocks the caller's thread | [Here](boundary.md#work-that-takes-time). [UniFFI](https://github.com/mozilla/uniffi-rs/blob/3c41e07/docs/manual/src/futures.md) turns an `async fn` into a Kotlin `suspend fun` but does not cancel it |
| A panic | [Rust ends the process](https://blog.rust-lang.org/2024/09/05/Rust-1.81.0/) when a panic reaches the edge of an `extern "C"` function. A whole JVM would end with it | [Here](boundary.md#what-an-error-promises) it is caught, and the error says what may have happened |
| A library built from other source | Changed types are then read as the old ones | Fingerprints [here](boundary.md#the-parts), [checksums](https://github.com/mozilla/uniffi-rs/blob/3c41e07/docs/manual/src/kotlin/configuration.md) in UniFFI |
| Enums with data, maps, lists in lists | Ordinary Rust types have them | Here they cross as serde writes them |
| Rust calling a library in the other language | Half of each pair below | The next sections |

## Two designs for the C side

Diplomat gives each method its own C function. A service here has [one C function for everything](boundary.md#the-parts), which takes bytes and returns bytes. Both are plain C, so any language that can call C can use either.

| | A C function per method | One entry for a service |
|---|---|---|
| Records, enums, lists | Fixed C layouts. Maps and lists in lists do not fit | [Packed values](boundary.md#kotlin-and-java), with lone numbers, text and lists of numbers as memory |
| A panic | Ends the whole program | An answer with the message, and the caller goes on |
| Long work, streams, cancelling, questions from Rust | Each language needs its own solution | Included |
| Another build of the library | Changed types are read as the old ones | Refused by name and fingerprint |
| What a new language needs | A declaration and a conversion for every method | One declaration, a reader and writer of packed values, a reader for events, and types |
| Cost | The least. Java can even lend its own array without a copy | An addition from Java took three to five times as long, and still far less than a microsecond. [Records](measurements.md#java-against-boltffi) take 2 to 5 times as long as with a fixed layout |

Both ran on macOS arm64 with Java 25 and Kotlin, read 2026-12-28, and with Blood in both directions. The service was built as for JavaScript, without a change.

**Settle these before a generator for another language builds on the entry.** Kotlin and Java [solve all of them](boundary.md#kotlin-and-java), so start from their code:

- **A reply that did not fit waits on the native thread.** Fetch it at once. A virtual thread of Java that sleeps between the two calls wakes up on another native thread and gets no reply or a wrong length.
- **A port belongs to the thread that opened it,** closes with it and runs immediate callbacks there alone, as JavaScript needs. The byte after the signal address opens one for every thread, and then the other side must close it.
- **A lone `u64` above 2^53 is refused.** `calls::BigInt` crosses, as digits in text. Inside another value a port for every thread writes the exact number.
- **Values arrive [packed](boundary.md#kotlin-and-java).** Another language needs one reader, as `ValueReader` in `java/src` is. Arguments may cross packed or as JSON.
- **The table of calls** comes from `types/service.rs` and the types from `types/tree.rs`. A printer such as `types/classes/kotlin.rs` never reads the text of another language.

Generate from the single entry, because it already does the jobs that Diplomat leaves out. Add C functions of their own only for calls where a measurement shows that packed values cost too much.

## Every job in each direction

**Ran** means a program did it, in the setup above. **Read** comes from the manual. **Open** means that neither is known. "Entry" and "C" name the design used.

`bun run check:blood` repeats both columns on Blood with the pinned release: a [Blood program](../scripts/blood-program/program.blood) that calls [Rust](../rust/crates/native-boundary/examples/blood_calls.rs), and a [Rust program](../rust/crates/native-boundary/examples/blood_host.rs) that calls [Blood](../scripts/blood-library/library.blood). A [second client](../scripts/blood-client) asks the generated code everything that the Java client asks of the same library. `check:linux` runs all of it on ARM and x64 too. **By hand** marks what ran once on an older release.

| Job | Java calls Rust | Blood calls Rust | Rust calls Blood |
|---|---|---|---|
| Numbers | Ran, both | Ran, both | Ran |
| Text and lists as arguments | Ran, both. C can use Java's own array for a short call that never calls back | Ran, both. Two parameters, `[u8]`. Text without a zero byte also as `std.ffi.CStr` | Ran. Two parameters. A list Blood may change must not overlap another |
| Text and lists as answers | Ran, entry | Ran, entry | Ran. No list can be returned. Pass a buffer and return the size it needs |
| Records | Ran. Packed, or by value | Ran. Generated structs, or by value with `move` | Ran. By address as an argument, by value as the answer |
| Enums with data | Ran, both | Ran. Generated for every way serde tags one, or by value with `@repr(C, u32)` | Ran as the answer |
| Errors | Ran, entry | Ran, entry. Raised as a type of its own, also one that holds an object. A negative C number can become `Errno` (read) | An export cannot fail in its type. Return an enum, or a status and filled buffers as [Blood's Swift generator](https://github.com/anomalyco/blood/blob/36b4d640/tools/blood-swift/README.md#wire-convention-the-c_apiblood-side) does |
| A crash in the called code | Entry: ran, an answer with the message. C: ran, the JVM ends | The same, ran | Ran. The call returns zero. Ask `blood_last_trap_code()` at once on the same thread |
| Objects | Ran, entry. Used after closing it is refused | Ran, both. A `linear struct` makes the compiler refuse a forgotten and a second close. The entry also refuses one that is closed or belongs to another library. With C take it apart in a Blood function that closes it, because handing it to C does not count as using it up | Ran. A `u64` from `std.hot.box_new_shared` works on any thread. A second drop answers false. Later use is a crash as above |
| Release by the collector | Ran, entry, with a `Cleaner` that sends the release | Blood has no collector | Implement `Drop` |
| Objects inside records and lists | Ran, entry, both ways | Ran, both. As a copy of its number, so the compiler no longer sees a forgotten close | Ran, as `u64`, in a list and in a record both ways. A closed one in a list is a crash as above |
| Answers that borrow | None. `Held` replaces them with counted objects | Ran, C, as a `Ptr<u8>` that needs `std.Unsafe`. Nothing ties it to its owner | None. The compiler refuses an export that returns a view (by hand) |
| Functions for the length of a call | Ran, both, also on a Rust thread with C | Ran, both. `@c_fn` gives the function, `@c_symbol` its address. On a Rust thread too. With the entry it can call Rust again | Ran. Blood calls it through `@indirect` |
| Functions the other side keeps | Ran, entry, as an object with several functions. Ran, C, with the three addresses Diplomat uses. Never close the memory of the function inside its own call: the JVM crashes. Close it afterwards on another thread | Ran, entry, as the object below. Ran, C. State goes into `std.hot`, and the last address frees it | Ran, as the object below |
| Objects with several functions | Ran, entry. Rust asks them from any thread until it drops the object, and says so. With C a table of functions, not run | Ran, entry. A `layer` for each trait, and Rust hears its answers while a call of that service runs. Ran, C. A `@repr(C)` struct of addresses with a `std.hot` handle as the data. Rust called it from another thread and freed it once | Ran. The same struct, kept in `std.hot`. It worked from another thread, and use after release is a crash as above |
| A passed function that fails | Entry: ran, Rust gets an error. C: ran, an exception ends the JVM | C: ran, a crash ends the program. Entry: ran, a layer that declines gives Rust an error, and a failure of a lent function ends the call and comes back to the program | A panic ends the program. Ran with `catch_unwind` inside the function |
| Long work | Ran, entry | Ran, entry, with questions from Rust | Nothing. Call it on a thread of its own |
| Streams, cancelling | Ran, entry | Ran, entry | Nothing |
| Another build of the library | Ran, entry. The symbol is missing, and the fingerprint can be compared | Ran, entry. The program does not link | A missing symbol does not link. Blood has no fingerprint, so link it statically and [generate the declarations in the same build](blood.md#call-blood-from-rust). For a library you open while running, export the text of `abi.c_header` and compare it, as [JavaScript does](foreign-libraries.md#call-a-blood-library-experimental) |
| Threads | Ran, entry, from any thread and with virtual ones | Rust checks its side only | Ran on eight threads. [Blood's example](https://github.com/anomalyco/blood/tree/v0.0.25/examples/c-host) says that `blood_thread_enter()` is optional, while the emitted header describes it as registering the thread |
| Constructors, properties, operators, documentation, renaming, tests, trying out | Records, documentation and renaming ran, entry. A constructor is an ordinary function. No operators and nothing to try out | The same, ran, entry | The compiler writes a C header, and `bindgen` turns that into Rust (by hand) |

Kotlin ran every job of the entry through the same runtime as Java.

**Rust calls Java or Kotlin** once Java has passed a function in, as above. [`calls::java::Machine`](kotlin-and-java.md#start-java-from-rust) starts Java inside a Rust program first. Nothing generates Rust from a Java class: the caller writes a service that takes the functions.

**For Blood,** an `extern service` names each C symbol and the package lists them under `ffi`. Read [its guide](https://github.com/anomalyco/blood/blob/v0.0.25/docs/guide/ffi.md) for the version in use, because the language changes often. A crash in a Blood program itself ends it, so a function it passes must not crash. If Rust keeps an address, Blood may free the memory after its last use. `defer keep(v)` holds it to the end of the block. A callback of a dependency must be allowed under `allow_callbacks`. [`blood.ts`](../src/blood.ts) handles crash records and threads for JavaScript, long calls included. A callback may enter the library again: the record then belongs to the call that ends last.

## Ways to call from Kotlin or Java

A generated service [uses all three](kotlin-and-java.md) and picks one. [The figures](measurements.md#ways-into-rust-from-java) decide the order.

| Way | What it brings | Cost |
|---|---|---|
| [`java.lang.foreign`](https://openjdk.org/jeps/454), final since Java 22 | Calls in both directions without other libraries, and memory that refuses use after it was freed. The runs above that name C used it | Newer Java only. Native access gives a warning until it is allowed for the module |
| [JNA](https://github.com/rust-diplomat/diplomat/blob/17161af9/book/src/backends/kotlin.md), used by Diplomat | Plain C functions, declared as Kotlin interfaces | One more dependency. Diplomat copies every text and list |
| JNI | Works on older versions and lets native code call any Java method | Native code written for Java. Blood has [bindings for it](https://github.com/anomalyco/blood/tree/v0.0.25/pkg/jni) |

Diplomat plans a Java generator and has none. Its Kotlin generator is experimental. Take these lessons from [its code](https://github.com/rust-diplomat/diplomat/tree/17161af9/tool/src/kotlin):

- **Freeing.** A `Cleaner` frees an object once nobody holds it, or a finalizer on Java 8. Nobody can close one early, so large native memory waits for the collector.
- **Keeping a passed function alive.** The collector does not see that Rust holds it. The runtime crate therefore makes a JNI global reference and drops it when Rust drops the function. The reference has to point at an ordinary object, because one to a JNA struct passed by value comes out null.
- **What a passed function may exchange.** Numbers, enums, flat records and lists of numbers. Text and objects as arguments and `Result` or `Option` as answers are switched off in its own tests.
- **Threads.** The generator declares every passed trait safe to use from any thread. Nothing checks the Kotlin object behind it.
- **Do not copy** [reading a list of texts](https://github.com/rust-diplomat/diplomat/blob/17161af9/tool/templates/kotlin/init.kt.jinja#L516-L536): it counts from 0 to the length inclusive and reads one entry past the end. Making an iterator also takes its first item at once.

Android lacks `java.lang.foreign`, so only JNA or JNI reach Rust there. Apps on Android already do this through UniFFI, which uses JNA, and through JNI written by hand.
