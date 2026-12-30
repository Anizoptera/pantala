# Call Rust from Kotlin or Java

The [README](../README.md#call-rust-from-kotlin-or-java) shows how to generate the classes and call them. This page says what they promise.

- **Any thread may call,** and one library serves all of them. Open it once and keep it.
- **Failures** throw `CallFailed` with the same `effect` as in JavaScript. An exception in a function you passed comes back as its cause. So does an `Error`, such as too little stack or memory. A listener of a `Later` that throws reaches the uncaught exception handler of its thread, which on Android normally ends the app, and the other listeners still run. If its executor refuses it, it runs on the thread that brings the answer, which can be one of Rust.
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

## Start Java from Rust

A Rust program can run Java 9 or newer inside itself. Java passes in a function, and Rust calls it from any thread:

```rust
use native_boundary::calls::java::Machine;

let java = Machine::start(java_home, &["-Djava.class.path=app.jar"], &[phrase_book::JAVA])?;
java.main("app.Main", &[])?; // there: new PhraseBook(Library.inProgram()).translateWith(text -> ..)
```

[The example](../rust/crates/native-boundary/examples/java_program.rs) shows both halves. A process can start Java only once. On Android Java always runs first, so load the library there and pass the function in.
