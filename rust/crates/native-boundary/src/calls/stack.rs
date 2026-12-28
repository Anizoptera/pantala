//! Room below the caller for Java on Windows.
//!
//! Windows gives a stack its memory page by page: touching the page below the last one adds the
//! next. Compiled Java first touches a page 32 KB below itself. Where Rust called it through
//! `java.lang.foreign` nobody touched the pages between, and Java 22 to 27 repair that in a way that
//! leaves the stack broken. The program ends later, at any place that needs more of it
//! ([JDK-8394484](https://bugs.openjdk.org/browse/JDK-8394484), fixed in Java 28).

use std::{hint::black_box, mem::MaybeUninit};

/// What compiled Java reaches, and as much again for the frames in between.
const ROOM: usize = 64 * 1024;
/// Java guards the last pages of a stack. Touching one of those from Rust ends the program.
const GUARDED: usize = 64 * 1024;

/// Add the pages Java is about to reach. False if the stack has too few left.
pub(super) fn make_room_for_java() -> bool {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentThreadStackLimits(low: *mut usize, high: *mut usize);
    }
    let (mut low, mut high) = (0, 0);
    // SAFETY: it writes both numbers and nothing else.
    unsafe { GetCurrentThreadStackLimits(&raw mut low, &raw mut high) };
    let left = (&raw const low).addr() - low;
    if left < ROOM + GUARDED {
        return false;
    }
    touch();
    true
}

/// A function with this much of its own touches every page in order before it starts, because every
/// compiler for Windows has to do that.
#[inline(never)]
fn touch() {
    black_box(&mut MaybeUninit::<[u8; ROOM]>::uninit());
}
