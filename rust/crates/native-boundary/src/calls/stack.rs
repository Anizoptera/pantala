//! How much stack is left. Both clients ask before they begin what must not stop half way, and Rust
//! before it calls into Java or writes one more level of a value.
//!
//! Java that runs out of stack in a function called through `java.lang.foreign` ends the program,
//! because nothing can be thrown through Rust. So Rust looks first, and a function that cannot run
//! becomes an error of the call. JNI and JNA survive it and are never asked.
//!
//! Windows needs one thing more. It gives a stack its memory page by page: touching the page below
//! the last one adds the next. Compiled Java first touches a page 32 KB below itself. Where Rust
//! called it through `java.lang.foreign` nobody touched the pages between, and Java 22 to 27 repair
//! that in a way that leaves the stack broken. The program ends later, at any place that needs more
//! of it ([JDK-8394484](https://bugs.openjdk.org/browse/JDK-8394484), fixed in Java 28).

use std::cell::Cell;

/// What compiled Java reaches at once, and as much again for the frames in between.
#[cfg(all(feature = "java", not(target_family = "wasm")))]
const ROOM: usize = 64 * 1024;
/// Java guards the last pages of a stack and throws well before them. With pages of 16 KB 128 KB were
/// enough and 112 were not. A program can give its threads as little as 256 KB, so ask for no more.
/// Touching a guarded page in Rust ends the program, and any library can be called from Java.
const GUARDED: usize = 80 * 1024;

/// What the deepest place of one value needs: a function of the caller's type, the writer and a number
/// that becomes text. An optimized build takes far less.
const ROOM_FOR_A_VALUE: usize = 32 * 1024;

thread_local!(static LOWEST: Cell<Option<usize>> = const { Cell::new(None) });

/// How many bytes of the stack of this thread are left, where the system tells.
fn known() -> Option<usize> {
    // The system answers slowly for the first thread of a program, and a stack never moves.
    let low = LOWEST.get().unwrap_or_else(|| {
        let low = lowest();
        LOWEST.set(Some(low));
        low
    });
    let here = (&raw const low).addr();
    // Zero where the system does not say. Whoever runs on a stack of its own is outside this one.
    here.checked_sub(low).filter(|_| low != 0)
}

/// The same as a number for a client, `NaN` where nobody knows.
#[cfg(not(target_family = "wasm"))]
pub(super) fn left() -> f64 {
    known().map_or(f64::NAN, |left| left as f64)
}

/// Refuse to write a value that lies deeper than the stack reaches. Each level is a call, and Rust ends
/// the whole program where the stack ends. Both writers ask before they open a list, a record or a
/// variant: nothing else can hold another value of its own kind and still say something. WebAssembly
/// cannot ask. There the engine stops the module and the caller gets an error.
#[inline]
pub(super) fn deeper<E: serde_core::ser::Error>() -> Result<(), E> {
    if known().is_some_and(|left| left < ROOM_FOR_A_VALUE + GUARDED) {
        return Err(too_deep());
    }
    Ok(())
}

#[cold]
fn too_deep<E: serde_core::ser::Error>() -> E {
    E::custom(
        "this value goes too deep for the stack of the thread that writes it. Return a flat list",
    )
}

/// Whether Java can run here. On Windows this also adds the pages it is about to reach.
#[cfg(all(feature = "java", not(target_family = "wasm")))]
pub(super) fn make_room_for_java() -> bool {
    let enough = known().is_none_or(|left| left >= ROOM + GUARDED);
    #[cfg(windows)]
    if enough {
        touch();
    }
    enough
}

/// A function with this much of its own touches every page in order before it starts, because every
/// compiler for Windows has to do that.
#[cfg(all(windows, feature = "java"))]
#[inline(never)]
fn touch() {
    std::hint::black_box(&mut std::mem::MaybeUninit::<[u8; ROOM]>::uninit());
}

/// Where the stack of this thread ends.
#[cfg(windows)]
fn lowest() -> usize {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentThreadStackLimits(low: *mut usize, high: *mut usize);
    }
    let (mut low, mut high) = (0, 0);
    // SAFETY: it writes both numbers and nothing else.
    unsafe { GetCurrentThreadStackLimits(&raw mut low, &raw mut high) };
    low
}

#[cfg(target_vendor = "apple")]
fn lowest() -> usize {
    unsafe extern "C" {
        fn pthread_self() -> usize;
        fn pthread_get_stackaddr_np(thread: usize) -> *mut std::ffi::c_void;
        fn pthread_get_stacksize_np(thread: usize) -> usize;
    }
    // SAFETY: both only read what the system noted about this running thread.
    unsafe {
        let thread = pthread_self();
        let high = pthread_get_stackaddr_np(thread).addr();
        high.saturating_sub(pthread_get_stacksize_np(thread))
    }
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn lowest() -> usize {
    use std::ffi::{c_int, c_void};
    /// Larger than `pthread_attr_t` of glibc, musl and Android, which need 32 to 64 bytes.
    type Attributes = [u64; 16];
    unsafe extern "C" {
        fn pthread_self() -> usize;
        fn pthread_getattr_np(thread: usize, attributes: *mut Attributes) -> c_int;
        fn pthread_attr_getstack(
            attributes: *const Attributes,
            low: *mut *mut c_void,
            size: *mut usize,
        ) -> c_int;
        fn pthread_attr_destroy(attributes: *mut Attributes) -> c_int;
    }
    #[cfg(target_env = "musl")]
    if let Some(low) = lowest_of_first_thread() {
        return low;
    }
    let mut attributes: Attributes = [0; 16];
    let (mut low, mut size) = (std::ptr::null_mut(), 0);
    // SAFETY: the first fills the attributes of this running thread, the others only use them, and
    // each has room for what it writes.
    unsafe {
        if pthread_getattr_np(pthread_self(), &raw mut attributes) != 0 {
            return 0;
        }
        let failed = pthread_attr_getstack(&raw const attributes, &raw mut low, &raw mut size);
        pthread_attr_destroy(&raw mut attributes);
        if failed == 0 { low.addr() } else { 0 }
    }
}

/// The stack of the first thread grows on demand up to the limit of the process, and musl names only
/// what it has reached so far. An answer of one level would already look too deep. The kernel puts the
/// file name of the program at the very top, so the limit counts from there. `None` on other threads,
/// and zero where the stack has no limit or nobody tells.
#[cfg(target_env = "musl")]
fn lowest_of_first_thread() -> Option<usize> {
    use std::ffi::{CStr, c_char, c_int, c_ulong};
    const FILE_NAME: c_ulong = 31; // AT_EXECFN
    const STACK: c_int = 3; // RLIMIT_STACK
    unsafe extern "C" {
        fn getpid() -> c_int;
        fn gettid() -> c_int;
        fn getauxval(kind: c_ulong) -> c_ulong;
        fn getrlimit(kind: c_int, limits: *mut [u64; 2]) -> c_int;
    }
    // SAFETY: all of them only read. The limits are two numbers of 64 bits on every processor, and the
    // name is a C string that lives as long as the program.
    unsafe {
        if getpid() != gettid() {
            return None;
        }
        let (name, mut limits) = (getauxval(FILE_NAME) as *const c_char, [u64::MAX; 2]);
        if name.is_null() || getrlimit(STACK, &raw mut limits) != 0 {
            return Some(0);
        }
        // One empty pointer stands above the name.
        let top = name.addr() + CStr::from_ptr(name).count_bytes() + 1 + size_of::<usize>();
        Some(usize::try_from(limits[0]).map_or(0, |limit| top.saturating_sub(limit)))
    }
}

#[cfg(not(any(
    windows,
    target_vendor = "apple",
    target_os = "linux",
    target_os = "android"
)))]
fn lowest() -> usize {
    0
}
