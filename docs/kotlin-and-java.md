# Call Rust from Kotlin or Java

The [README](../README.md#call-rust-from-kotlin-or-java) shows how to generate the classes and call them. This page says what they promise.

- **Any thread may call,** and one library serves all of them. Open it once and keep it.
- **Failures** throw `CallFailed` with the same `effect` as in JavaScript. An exception in a function you passed comes back as its cause. So does an `Error`, such as too little stack or memory. The library goes on after either. Lending a function, any call while Rust keeps an object of yours, starting or cancelling a `Later`, and closing need 192 KB of stack and throw a `StackOverflowError` otherwise, before anything has changed. So close or cancel again further up. Through `java.lang.foreign` a function that Rust calls is refused below 144 KB, because Java would end the program there. Give such threads at least 256 KB. A listener of a `Later` that throws reaches the uncaught exception handler of its thread, which on Android normally ends the app, and the other listeners still run. If its executor refuses it, it runs on the thread that brings the answer, which can be one of Rust.
- **Objects and streams** are `AutoCloseable`. The collector closes a forgotten one, but only when it runs.
- **A function you pass** works until the Rust function ends. Rust calls it from any of its threads.
- **An object Rust may keep** implements the interface that [the Rust trait](javascript.md#let-rust-keep-your-object) became. Rust asks it on its own threads, so make it safe for several at once. An `async fn` is a `suspend fun` in Kotlin and an ordinary method in Java. When Rust stops waiting, the coroutine is cancelled or the thread interrupted. What it throws becomes an error in Rust.
- **Coroutines.** Cancelling the coroutine cancels the call and waits until Rust has let go.

There are three ways into the library, tried in this order. `library.through(Route.JNA)` picks one.

| Route | Where | Needs |
|---|---|---|
| `JNI` | Everywhere, and the fastest | Nothing |
| `FOREIGN` (`java.lang.foreign`) | Java 22 and newer | `--enable-native-access` to avoid a warning |
| `JNA` | Everywhere | The `net.java.dev.jna:jna` library, on Android as `@aar` |

The archive brings its own rules for R8 and ProGuard, and what GraalVM needs to build a native image. There `JNI` and `FOREIGN` work and JNA refuses.

**Crates that ask for the Java machine or the Android `Context`,** such as those that use `ndk-context`, get it from you. Define `JNI_OnLoad` in the crate that builds the library. This library defines none. Java runs yours when `JNI` loads the file, and the other two routes do not.

**What crosses differently.** `i8` and `i16` are `Byte` and `Short`. `u8`, `u16` and `i32` are `Int`, `u32` and the 64-bit types are `Long`, and `calls::BigInt` is a `BigInteger`. A lone 64-bit number above 2^53 is refused, while one inside a record or list is exact. A `u64` from 2^63 on needs `calls::BigInt`. A generic type becomes one class per filling, such as `AroundCorner`. A type that Rust reads and writes with different fields becomes `Query` and `QueryInput`. A name Java already uses gets a `_`. Give each set of services a package of its own.

## Use Java classes from Rust

Rust can call a class that exists already, of the system or of your program, without being handed anything. Declare what you use of it as a trait without bodies:

```rust
use native_boundary::calls::java::{self, Object};

#[java::class("java.util.ArrayList")]
pub trait ArrayList {
    #[java(new)]
    fn new() -> java::Result<ArrayList>;
    fn add(&self, value: Option<&Object>) -> java::Result<bool>;
    fn get(&self, index: i32) -> java::Result<Option<Object>>;
}

let list = ArrayList::new()?;
list.add(Some(&Object::from_text("a")?))?;
```

- **Names.** `get_language` calls `getLanguage`. A function without `self` is static. `#[java(field)]` reads a field, `#[java(name = "..")]` gives any other name, and a nested class is `java.util.Map$Entry`.
- **Types** choose the overload, so they must be exactly those Java declares: `i32` is `int`, `u16` is `char`, `&str` and `String` are `String`, `&[u8]` and `Vec<u8>` are `byte[]`. Whatever may be null is an `Option`. Null where you declared none is an error. So is a text with half of a surrogate pair, which a `String` of Rust cannot hold. Where such texts occur, as in some file names on Windows, declare `java.lang.String` as a class and read its `toCharArray` as `Vec<u16>`.
- **Java forgets type parameters** before it runs, so take and answer `Object`. `object.cast::<ArrayList>()` turns an object into another of its classes or interfaces.
- **Another version of the class** is refused whole at its first use, with everything it lacks, before any method ran. `ArrayList::check()` asks earlier, for example for something only a newer Android has.
- **Failures.** Any method can throw, so each returns `java::Result`. `ran()` says whether the method started, and `thrown()` holds the exception, which `cast` tells apart.
- **Threads.** Any thread of Rust may call and keep an object. It waits until Java returns, so in an `async fn` use a thread that may block.
- **Which classes.** Rust finds those of your program once Java called the library through `JNI`. Through the other two routes it finds them on the JVM if they are on the class path, and none on Android.
- **R8, ProGuard and GraalVM** cannot see what Rust uses. Keep it yourself: `-keep class com.example.Used { *; }`, or an entry in the `reachability-metadata.json` of your native image.

Rust cannot set a field, implement a Java interface or extend a class this way. For an interface, let Java [pass in an object](javascript.md#let-rust-keep-your-object).

## Start Java from Rust

A Rust program can run Java 9 or newer inside itself. Java passes in a function, and Rust calls it from any thread:

```rust
use native_boundary::calls::java::Machine;

let java = Machine::start(java_home, &["-Djava.class.path=app.jar"], &[phrase_book::JAVA])?;
java.main("app.Main", &[])?; // there: new PhraseBook(Library.inProgram()).translateWith(text -> ..)
```

[The example](../rust/crates/native-boundary/examples/java_program.rs) shows both halves. A process can start Java only once. On Android Java always runs first, so load the library there and pass the function in.
