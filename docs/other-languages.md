# Bindings between other languages

Check any binding between Rust and another language against this page, so that no job a caller needs is missed. The [HLD](../HLD.md) names Rust with Blood, in both directions, and Rust with Kotlin, Java and others as a possible direction.

The list of jobs comes from [Diplomat at `20f6243e`](https://github.com/rust-diplomat/diplomat/tree/20f6243e), read from its code on 2026-12-28. It generates bindings to one Rust library for many languages. It shows what callers need and never prescribes an interface.

**What runs here today:** Rust with JavaScript in both directions, and JavaScript calling [Blood](compatibility.md#blood) as an experiment. Nothing here generates Blood, Kotlin or Java.

## How Diplomat works

1. The author writes a module marked `#[diplomat::bridge]` that holds the whole public API: thin types and methods around the real library.
2. A macro turns each method into an `extern "C"` function named `Type_method`.
3. A separate tool reads only those modules, checks them against the rules below and hands one description of the API to a generator per language.

Every language therefore shares one C interface, and a generator adds only what is natural in its language. The price is that the author repeats the API in the bridge module. A type or method that a language cannot express is refused during generation or switched off for that language by an attribute.

Calls start on one side only. The other language calls Rust, and Rust reaches back only through a function or an object passed to it.

## The jobs

"Here" is what a [generated service](../README.md#call-rust-from-javascript) does for JavaScript.

| Job | How Diplomat does it | Limits there | Here |
|---|---|---|---|
| Numbers, truth values, characters | As themselves, up to 64 bits | The C and Kotlin generators refuse 128-bit integers | Also 128 bits, through `calls::BigInt` |
| Text as an argument | Address and length. The author chooses checked UTF-8, unchecked UTF-8 or [UTF-16](https://github.com/rust-diplomat/diplomat/blob/20f6243e/book/src/types/slices.md), so a language with UTF-16 strings can skip a conversion | Checked UTF-8 trusts the caller. Wrong bytes are undefined behaviour | UTF-8, checked |
| Text as an answer | Rust writes into a [growing buffer of the caller](https://github.com/rust-diplomat/diplomat/blob/20f6243e/book/src/types/write.md), such as a C++ `std::string`, without a string of its own in between | C and C++ alone get this for lists of numbers | An owned copy |
| Lists | Address and length for numbers, texts, flat records and objects | An answer cannot borrow from a list of objects. Only .NET takes back an owned list, and only of bytes | Any depth. Lists of numbers cross as memory |
| Records | Passed by value with a fixed C layout | Only fields of the kinds in this table. A record that owns an object can only be an answer | Whatever serde writes |
| Enums | A number | No enum with data in it | With data |
| Missing values and errors | A union of both values and a flag. An object uses the null address. Becomes an exception, a result type or `null`, as the language prefers | `Result` only as the whole answer | `null`, and `{ ok, value }` or `{ ok, error }` |
| Objects | Stay in Rust behind an address. The language's collector frees them, and in C and C++ their owner does | [An object cannot be given back](https://github.com/rust-diplomat/diplomat/blob/20f6243e/book/src/types/opaque.md#boxes-are-return-only) for Rust to own, because a collector cannot prove that nobody else holds it. Among the languages with a collector only .NET can close one early, as an option | Counted, so Rust can keep one. `close()`, `using` and collection |
| An answer that borrows | The answer holds [a reference to everything it may borrow from](https://github.com/rust-diplomat/diplomat/blob/20f6243e/core/src/hir/methods/borrowing_param.rs), found from the lifetimes in the signature. Borrowed text is copied into memory that lives as long | Lifetimes must be written out. C and C++ get only a sentence in the documentation | The child owns a `Held` of its parent |
| Changing an object while others read it | The author must mark a type as changeable. .NET counts changes and refuses a view made before one | [Not checked elsewhere](https://github.com/rust-diplomat/diplomat/blob/20f6243e/book/src/safety.md), and neither is use from several threads | Methods take `&self`, and Rust requires `Send` and `Sync` |
| Functions passed to Rust | Three addresses: the data, the function and [what frees the data](https://github.com/rust-diplomat/diplomat/blob/20f6243e/runtime/src/callback.rs). Rust frees it when it drops the function, so it may keep one marked `'static` | Not inside records. Not in Dart or JavaScript. References as arguments need an unsafe setting, because the function could keep them | One per argument, for the length of the call |
| An object that implements a Rust trait | The same with a table of functions. Rust may keep it | Argument only | One `Callback` per function |
| A passed function that fails | In .NET and Python it [must return a `Result`](https://github.com/rust-diplomat/diplomat/blob/20f6243e/book/src/attrs/fallible_callback_returns.md) whose error has a case reserved for this. An exception or a wrong type becomes that case | Kotlin does not require it, and the wrapper it generates catches nothing | Rust gets an error and the caller gets the original exception |
| What feels natural in the language | Attributes for constructors, properties, iterators, `[]`, operators, comparison, conversion to text, namespaces, default values and tuples. The author can add [code of their own](https://github.com/rust-diplomat/diplomat/blob/20f6243e/book/src/attrs/custom_extra_code.md) in C++ and Python | Differs widely, see below | Functions, methods and `for await` |
| A different API per language | Rename, switch off or replace a method by language or by what the language supports | The author keeps the variants in step | One language |
| Old clients of a new library | A method can [keep its old C name](https://github.com/rust-diplomat/diplomat/blob/20f6243e/book/src/abi.md) beside a new one | By hand | A stale build is refused |
| Replacing an object in tests | Kotlin can get an interface for each object | Kotlin only | The generated TypeScript interface |
| Documentation | Rust comments reach the generated code | | Rust comments reach TypeScript |
| Trying a library out | A [web page with a form](https://github.com/rust-diplomat/diplomat/blob/20f6243e/docs/demo_gen.md) for each function that returns text. It asks for simple values and makes the objects the function needs from them | The author marks how each object is made | Nothing |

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

A generator for [Rust itself](https://github.com/rust-diplomat/diplomat/blob/20f6243e/tool/src/rust/mod.rs) calls the C interface from another Rust program and expresses borrowing as real lifetimes. It is experimental and silently leaves out methods it cannot express.

## What Diplomat does not answer

Its core, runtime, macro and tool contain nothing for these. Take them from elsewhere.

| Job | Why a binding needs it | Where to look |
|---|---|---|
| Work that takes time, streams, cancelling | A long call blocks the caller's thread | [Here](boundary.md#work-that-takes-time). [UniFFI](https://github.com/mozilla/uniffi-rs/blob/3c41e07/docs/manual/src/futures.md) turns an `async fn` into a Kotlin `suspend fun` but does not cancel it |
| A panic | [Rust ends the process](https://blog.rust-lang.org/2024/09/05/Rust-1.81.0/) when a panic reaches the edge of an `extern "C"` function. A whole JVM would end with it | [Here](boundary.md#what-an-error-promises) it is caught, and the error says what may have happened |
| A library built from other source | Changed types are then read as the old ones | Fingerprints [here](boundary.md#the-parts), [checksums](https://github.com/mozilla/uniffi-rs/blob/3c41e07/docs/manual/src/kotlin/configuration.md) in UniFFI |
| Enums with data, maps, lists in lists | Ordinary Rust types have them | Here they cross as serde writes them |
| Rust calling a library in the other language | Half of each pair below | The next sections |

## Rust and Blood

Both sides speak C. The facts are from [Blood's guide at `36b4d640`](https://github.com/anomalyco/blood/blob/36b4d640/docs/guide/ffi.md), read 2026-12-28. It changes often, so read it again first.

**Lists are the first trap.** Blood passes a list as two parameters, an address and a `size_t`. Diplomat passes one struct that holds both. These are different C signatures, so its C interface cannot be declared in Blood with Blood's own list type.

| Job | Blood calls Rust | Rust calls Blood |
|---|---|---|
| Declare | An `extern service` names each C symbol, and the package must list them under `ffi` | `@export` functions, built with `--emit cdylib` or `staticlib`. The compiler writes the header |
| Text and lists | Lent as two parameters. If Rust keeps the address, Blood may already have freed the memory after its last use. `defer keep(v)` holds it to the end of the block | Taken as two parameters. A list Blood may change must not overlap another. No list can be returned: pass a buffer to fill |
| Records and enums with data | Flat ones marked `@repr(C)`. By address as arguments unless marked `move`, by value as answers | By value as answers. Read the emitted header for arguments |
| Errors | A negative number can become `Errno`. Anything else needs a result of its own | An export cannot fail in its type. Blood's Swift generator [returns a status and fills buffers](https://github.com/anomalyco/blood/blob/36b4d640/tools/blood-swift/README.md#wire-convention-the-c_apiblood-side) for the answer and the message |
| A crash | Rust must catch its panic | The call returns zero. Ask `blood_last_trap_code()` at once on the same thread, before reading the answer |
| Objects | The address in a struct with a private field | A `u64` that stands for state in `std.hot`. It is tied to its thread or can be used by one thread at a time, depending on how it was made |
| Functions passed across | A `@c_fn`. One from a dependency must be allowed under `allow_callbacks` | An address Blood calls through `@indirect` |
| Threads | Nothing stated | Call `blood_thread_enter()` before the first call and `blood_thread_leave()` before the thread ends |

[`blood.ts`](../src/blood.ts) already handles the crash record and the threads for JavaScript. It refuses callbacks, because a callback that enters the library again can erase the record of a crash.

Open: how a Rust object is closed exactly once in Blood. A `linear` type, which the compiler makes the caller use up, looks fitting and is untested.

## Rust and Kotlin or Java

| Way to call | What it brings | Cost |
|---|---|---|
| [JNA](https://github.com/rust-diplomat/diplomat/blob/20f6243e/book/src/backends/kotlin.md), used by Diplomat | Plain C functions, declared as Kotlin interfaces | One more dependency. Diplomat copies every text and list |
| [`java.lang.foreign`](https://openjdk.org/jeps/454), final since Java 22 | Calls in both directions without other libraries, and memory that refuses use after it was freed | Newer Java only. Native access gives a warning until it is allowed for the module |
| JNI | Works on older versions and lets native code call any Java method | Native code written for Java. Blood has [bindings for it](https://github.com/anomalyco/blood/tree/36b4d640/pkg/jni) |

Diplomat plans a Java generator and has none. Its Kotlin generator is experimental. Take these lessons from [its code](https://github.com/rust-diplomat/diplomat/tree/20f6243e/tool/src/kotlin):

- **Freeing.** A `Cleaner` frees an object once nobody holds it, or a finalizer on Java 8. Nobody can close one early, so large native memory waits for the collector.
- **Keeping a passed function alive.** The collector does not see that Rust holds it. The runtime crate therefore makes a JNI global reference and drops it when Rust drops the function. The reference has to point at an ordinary object, because one to a JNA struct passed by value comes out null.
- **What a passed function may exchange.** Numbers, enums, flat records and lists of numbers. Text and objects as arguments and `Result` or `Option` as answers are switched off in its own tests.
- **Threads.** The generator declares every passed trait safe to use from any thread. Nothing checks the Kotlin object behind it.
- **Do not copy** [reading a list of texts](https://github.com/rust-diplomat/diplomat/blob/20f6243e/tool/templates/kotlin/init.kt.jinja#L516-L536): it counts from 0 to the length inclusive and reads one entry past the end. Making an iterator also takes its first item at once.

**Rust calling Kotlin or Java** is covered only as far as Kotlin passes a function or an object in. Starting from Rust needs JNI, or a function address that Java hands over first.

Open: which of the three ways to use, and whether one description can serve Kotlin and Java alike.

## Before you call a pair covered

1. Take every row of [the jobs](#the-jobs) and of [what Diplomat does not answer](#what-diplomat-does-not-answer), once for each direction. Write what the caller gets, or that it is refused and why.
2. Run each row against a real library in both languages, including the failure: a panic, an exception in a passed function, an object used after it was closed, a stale library.
3. Follow the [coverage rules](compatibility.md#before-you-call-something-covered). They apply to every language.

When Diplomat moves, compare `BackendAttrSupport` in `core/src/hir/attrs.rs` and each `attr_support()` under `tool/src` with the table above, then the chapters of its book. A new switch is a job this page lacks. Update the revision only after that.
