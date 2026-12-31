# Call Rust from Blood

[Blood](https://github.com/anomalyco/blood) is a pre-alpha language, so this is an experiment, tried with [one release](../.tool-versions). The compiler of Blood checks every type of your service. The other direction is [below](#call-blood-from-rust). JavaScript [calls a Blood library](foreign-libraries.md#call-a-blood-library-experimental) without Rust.

## Generate and link

Enable the `blood` feature and name a folder. `cargo test` then writes two packages into it, `bindings` with your types and functions and `native_boundary`, which moves them. `NATIVE_BOUNDARY_PACKAGE` gives the first another name.

```sh
NATIVE_BOUNDARY_BLOOD=app cargo test
cargo rustc --crate-type staticlib    # libtextlib.a, for app/program/vendor/lib
```

```blood
// app/workspace.blood
Workspace { members: ["program", "bindings", "native_boundary"] }

// app/program/package.blood
Package {
    name: "program"
    entry: "program.main"
    deps: [
        Dep { name: "bindings", caps: [], allow_ffi: true }
        Dep { name: "native_boundary", caps: [] }
    ]
    ffi: Ffi {
        symbols: ["nb_*"]
        common: Link { libs: ["textlib"], lib_dirs: ["vendor/lib"] }
        macos: Link { frameworks: ["CoreFoundation"] }
        windows: Link { libs: ["ntdll", "userenv", "ws2_32", "dbghelp"] }
    }
}

// app/program/program.blood
namespace program

pub fn main() fails { std.sys.IoError, native_boundary.Failed, bindings.SearchError } {
    provide { std.sys.Host, bindings.TextSearchEntry } {
        let library = bindings.TextSearch.open_library()?
        defer bindings.TextSearch.close_library(move library)

        let query = bindings.Query { text: "needle", limit: .Some(10) }
        let lines = bindings.TextSearch.find_lines(mut library, query, "hay\na needle")?
        std.sys.Stdio.write_out("$lines\n")?
    }
}
```

Start it with `blood run program` in `app`.

`cargo rustc --crate-type staticlib -- --print native-static-libs` names the system libraries that your crate needs on the system you build for. The standard library of Rust alone needs the four for Windows. There build for an `msvc` target, as Blood does, and the file is `textlib.lib`. Two static Rust libraries do not link into one program, so put all services into one crate. A program generated from other source does not link either, because the name of the entry holds the fingerprint of every signature.

## Call

An object and a function of yours, in the program above:

```blood
let document = bindings.TextSearch.open_document(mut library, text)?
defer document.close(mut library)
let kept = document.keep_lines(mut library, { library, line, index => index != 1 })?
```

Every service of one Rust library can use the same `library`. The [client of the check](../scripts/blood-client/calls_tests.blood) calls everything that a service can offer.

- **Failures.** An error that Rust returns is raised as its own type, or as `TextSearchFindLinesFailed { value }` where Rust fails with a text, a number or a list. Everything else raises `native_boundary.Failed`, whose `effect` is `Nothing` where the function was not entered and `Uncertain` otherwise. A panic is such a failure, and the library goes on.
- **Objects** are `linear`, so the compiler refuses a program that can forget one, on a failing path too. Write `defer object.close(mut library)` right after you got it.
- **An object inside another value** arrives as a `DocumentRef`. The compiler does not watch it, and it stays open in Rust until you call `take()` once and close what that returns. `reference()` names one of yours inside a value for Rust.
- **Streams.** `next` returns whatever is ready, at least one item, and `None` at the end. Close a stream as you close an object.
- **An `async fn`** blocks its caller. `library.time_limit` in milliseconds cancels one that takes longer.
- **A function you pass** gets the library as its first argument, so it can call Rust while Rust waits for it. A failure of your own ends the call and comes back to you as it is, after Rust has let go of the call. Rust therefore never sees it. Two functions of one call cannot change the same variable.
- **One call at a time.** A call borrows the library as `mut`. Open one for each task that calls at the same time. The generated services are `shareable`, so tasks can use them.

## Let Rust keep your object

A trait marked [`implemented_by_caller`](javascript.md#let-rust-keep-your-object) becomes a `service`, and your program writes a `layer` for it. Rust knows an object by a `u64` that you choose, such as a box from `std.hot`:

```blood
layer Ears: bindings.Listener {
    fn heard(mut library: native_boundary.Library, key: u64, number: u32) -> bool { number < 3 }
    fn forgotten(mut library: native_boundary.Library, key: u64) { std.hot.box_drop<State>(key) }
}

provide { bindings.RadioEntry, Ears } {
    let radio = bindings.Radio.tune(mut library, std.hot.box_new_shared(State { .. }), 1)?
}
```

- **Provide every trait of a service,** also for a call that passes no object, because Rust may ask one that it kept earlier.
- **Rust gets an answer only while a call of that service runs.** Its questions wait until then, and so does the news in `forgotten` that it dropped the object. A Blood program has no event loop that could answer in between.
- `fail native_boundary.declined(reason)` gives Rust an error instead of an answer, and Rust decides what becomes of its call.
- The layer can close what it was handed. It cannot call functions of its own service, because those need the layer itself.

## What crosses differently

- `u64` and `i64` keep all their digits inside a record or a list. One that is an argument or an answer of its own is refused above 2^53.
- `calls::BigInt`, `u128` and `i128` are `native_boundary.Digits`, a number written as text.
- A type without a fixed form, such as `serde_json::Value` or one described with `#[ts(type = "..")]`, is a `native_boundary.Value`. The fields of a record in one keep their order, and two of them are equal only in the same order.
- An answer deeper than 500 levels is refused, because each level takes stack of your program.
- `f32`, bytes, maps, tuples, `Result` inside a value and every way serde tags an enum have a type of their own. A name that Blood reserves gets a `_`.

## Call Blood from Rust

This needs nothing of this library. Blood writes a C header for every `@export` function and for the structs and enums it uses, and [`bindgen`](https://github.com/rust-lang/rust-bindgen) turns that into Rust. Do both in `build.rs`, so the declarations always belong to the library you link:

```sh
blood build library --emit staticlib --emit-header library.h -o liblibrary.a
bindgen library.h -o library.rs
```

A changed function or struct then stops the Rust program compiling (tried with bindgen 0.73.2, read 2026-12-31). Two things the header cannot say:

- **A crash looks like the answer 0.** Ask at once, on the same thread:

  ```rust
  fn checked<T>(call: impl FnOnce() -> T) -> Result<T, String> {
      let answer = call();
      // SAFETY: both read only what the last call on this thread left.
      match unsafe { blood::blood_last_trap_code() } {
          0 => Ok(answer),
          _ => Err(unsafe { CStr::from_ptr(blood::blood_last_trap_msg()) }.to_string_lossy().into()),
      }
  }
  ```

- **A function you pass** has the type `blood_cfn_t`, without its arguments. Nothing checks those, so convert it in one place.

An export cannot return a text, a list or an error. [The table](other-languages.md#every-job-in-each-direction) says what to do for each job, and [this program](../rust/crates/native-boundary/examples/blood_host.rs) does all of them.
