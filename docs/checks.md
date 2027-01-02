# How to show that something works

## Before you call something covered

For readiness start with each [HLD](../HLD.md) capability and search every consumer again for what it binds: `bun:ffi`, `node:ffi`, `Deno.dlopen`, `napi`, `wasm-bindgen`. NEVER start from a kept list or from this page, because both name only the callers somebody already met. For the same reason search for bridges that [the comparison](other-bridges.md) does not name, and read the faults that each named one fixed: one such list showed a program that never ended. Run the older host versions that callers still have, too. Check which code the caller actually loads before you replace it. Pair each promised operation with its failure path, actual dispatch and final release. A package pass cannot stand in for a consumer, or a generated service for a foreign call.

Record the consumer revision, library revision, packed artifact identity, host, operation, selected route and observed result together. Reproduce the failure when an operation is withheld. A previous comparison survives as evidence for those inputs alone.

- **Start from the caller, not from our tests.** List what its ordinary entry point needs, including generators that read the declarations. A case nobody wrote down stays invisible behind passing checks.
- **Follow the guide as a stranger.** Build an outside crate and program from the words of the guide alone, ship it as a bundle and as one file, and make the usual mistakes: a wrong path, a library for another processor, a forgotten generation, a missing derive. Every line you had to know already is missing from the guide, and every error has to name what to do. Our own clients know too much to find either.
- **Move a program that nobody here wrote** before you say that this library replaces something. Take one with the old answers beside its source, change only what the guide says, and account for every answer that differs.
- **Our tools are newer than those of a consumer.** What we ship must name the oldest version it needs, never the one that built it, and compile for that one: the crate, the Kotlin archive, the TypeScript declarations. Everybody here uses the same new tools, so nobody here ever sees a refusal.
- **Compare with its own binding.** Run the same real inputs through both and count the comparisons. A harness that skipped every row has also passed.
- **Support, use and removal are three claims.** The library can do it. The caller's ordinary command goes through it, which shows when you take the operation away and the command fails. The old crate is gone from the resolved build and test dependencies.
- **Change a shared type once** and check both directions: the type checker must reject the old client, and a stale library must be refused while opening.
- **A refusal proves a limit,** never that the job is done.
- **Test the promise at the point of loss.** A timer gap measures host availability. Thread CPU measures work charged to the thread. Neither proves which operation blocked it. Keep the original workload when testing a different delivery strategy.

## The laws

These generate their own cases:

- [Each value](../scripts/every-value.mts) arrives as itself or is refused. The kinds of value come from the host's own list of classes.
- [Lifetimes](../scripts/every-ending.mts) exercise sequences of calls and endings. Add a direct race test when a sequence needs to stop inside a call.
- [Build choices](../scripts/every-choice.mts) check availability and order for a stateless word service and require a callback answer without FFI. The [service client](../scripts/service-client.mts) checks a joined service under a file grant.

The [first client](../scripts/connect-client.mts) is the consumer of the README. It names files and calls functions, on every host. Any line it would need beyond that is a defect of the library, never of the client.

[Kotlin and Java](../java) have the same two laws in their clients: drawn values that must come back equal, and threads that call, cancel and close in random order.

Add a kind of value, a route, an owner or a way to end to the law first and plant the defect it must catch. The other [clients](../scripts) hold what a law cannot derive: permissions, workers, browsers and foreign libraries. They run against the packed archive in an outside folder, because an import inside the repository hides packaging errors.

## Other systems

`bun run check` [compiles the crate](../scripts/check-systems.ts) for Windows, Linux and Android, with `calls` alone and with all features. Code for one system or one feature is invisible on every other machine, so a whole system can stop building while each check passes. Compiling shows no wrong answer: `check:linux` and `check:android` run the clients, and [GitHub](../.github/workflows/check.yml) runs them on Windows for x64. After changing how a library is loaded, held or called, fill a folder with [client-folder.ts](../scripts/client-folder.ts) for [Windows on ARM](compatibility.md#windows) and run [the one list of clients](../scripts/installed-clients.ts) there. A second list goes stale and still reads as a pass.

## Memory and threads

A freed pointer or a race can still give the right answer, so tests alone do not show one.

- `bun run check:memory` runs the Rust unit tests in Miri with four orders of threads. One test is left out: it reads every damaged request, takes minutes there, and its module has no `unsafe`.
- Miri has no Bun, Node.js or Java. For those, build the example with nightly, `-Zbuild-std` and `-Zsanitizer=address` or `-Zsanitizer=thread`, add `-Cllvm-args=-asan-globals=0` for the first or the addon does not link on a Mac, and start the host with that toolchain's runtime from `lib/rustlib/<target>/lib` in `DYLD_INSERT_LIBRARIES`. The hosts use some signals themselves, so set `handle_segv=0:handle_sigbus=0` in `ASAN_OPTIONS` and `TSAN_OPTIONS`, with `detect_leaks=0:use_sigaltstack=0:detect_container_overflow=0` for the first and `report_thread_leaks=0` for the second, which otherwise stops at an idle thread of Tokio in the example. First plant a freed pointer and an unlocked counter and see both reported. Read the output, because Bun ends with 0 after a report of `tsan`.

Neither tool reported a fault of the library in these runs of the service, worker and Java clients:

| System | `address` | `thread` |
| --- | --- | --- |
| macOS, ARM | Bun, Node.js, Deno, Java 17 JNI, 21 JNA and 25 `java.lang.foreign`, Rust starting Java 25 | Bun, Node.js, Deno |
| Linux, ARM | Bun, Node.js, Deno, Java 25 by all three routes | Node.js, Deno, and Bun as below |
| Windows, x64 | Bun, Node.js, Deno, Java 21 JNI and JNA | No such tool |
| Android 11 | JNI and JNA | Rust has none for it |

What stops a run there without a fault of the library:

- **Linux** preloads `libasan.so.8` or `libtsan.so.2` of GCC. The second needs `setarch -R` and `ignore_noninstrumented_modules=1`, or it reports the locks of the hosts as races.
- **Bun on Linux.** `tsan` often stops it while it ends any worker, also without this library, so repeat the worker client. `asan` rejects its signal stack at the first panic, also from five lines of C. Preload an empty `__asan_handle_no_return` and set `verify_asan_link_order=0`.
- **Windows** needs the MSVC target, the runtime from the ASAN part of Visual Studio, `-Zexternal-clangrt` and that runtime beside the library. Frames grow, so Deno needs a larger stack than its 4 MB.
- **Android.** Java itself dies under `asan` on Android 12 and 17. Rust brings its own unwinder there and clears frames `asan` still marks, so add `-Cllvm-args=-asan-stack=0`. That leaves the heap checks.
- **Java 17 on macOS** cannot start inside a program built with `asan`, which takes the addresses it wants.

## Before you call another language covered

1. Take every row of [the jobs](other-languages.md#the-jobs) and of [what Diplomat does not answer](other-languages.md#what-diplomat-does-not-answer), once for each direction. Write what the caller gets, or that it is refused and why. Every "open" and "read" in [the table](other-languages.md#every-job-in-each-direction) still has to run.
2. Run each row against a real library in both languages, including the failure: a panic, an exception in a passed function, an object used after it was closed, a stale library, a call from a thread that did not open it.
3. Follow the [rules above](#before-you-call-something-covered). They apply to every language.

When Diplomat moves, compare `BackendAttrSupport` in `core/src/hir/attrs.rs` and each `attr_support()` under `tool/src` with [the switches](other-languages.md#what-each-language-gets), then the chapters of its book. A new switch is a job that page lacks. Update the revision only after that.
