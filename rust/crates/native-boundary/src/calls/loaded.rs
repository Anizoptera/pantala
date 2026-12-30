//! Keeps this library in memory once its own threads run. A host unloads libraries when a worker or
//! the process ends, and a thread that then wakes up would continue in code that is gone.

use std::sync::Once;

/// Any address inside this library identifies it.
static HERE: u8 = 0;

pub(super) fn keep() {
    static PINNED: Once = Once::new();
    PINNED.call_once(pin);
}

#[cfg(all(unix, not(miri)))]
fn pin() {
    use std::ffi::{c_char, c_int, c_void};

    #[repr(C)]
    struct Found {
        file: *const c_char,
        base: *mut c_void,
        name: *const c_char,
        address: *mut c_void,
    }
    unsafe extern "C" {
        fn dladdr(address: *const c_void, found: *mut Found) -> c_int;
        fn dlopen(file: *const c_char, mode: c_int) -> *mut c_void;
    }
    const LAZY: c_int = 1;
    #[cfg(target_vendor = "apple")]
    const NEVER_UNLOAD: c_int = 0x80;
    #[cfg(not(target_vendor = "apple"))]
    const NEVER_UNLOAD: c_int = 0x1000;
    let mut found = Found {
        file: std::ptr::null(),
        base: std::ptr::null_mut(),
        name: std::ptr::null(),
        address: std::ptr::null_mut(),
    };
    // SAFETY: `found` has the layout of `Dl_info` and lives through the call. The file name belongs to
    // the loader and stays valid while this library is loaded, which it is while this runs. Opening a
    // loaded library again runs none of its code.
    unsafe {
        if dladdr((&raw const HERE).cast(), &raw mut found) != 0 && !found.file.is_null() {
            dlopen(found.file, LAZY | NEVER_UNLOAD);
        }
    }
}

#[cfg(windows)]
fn pin() {
    use std::ffi::c_void;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetModuleHandleExW(flags: u32, address: *const u16, module: *mut *mut c_void) -> i32;
    }
    const PIN: u32 = 1;
    const FROM_ADDRESS: u32 = 4;
    let mut module = std::ptr::null_mut();
    // SAFETY: with FROM_ADDRESS the second argument is any address inside the library.
    unsafe {
        GetModuleHandleExW(
            PIN | FROM_ADDRESS,
            (&raw const HERE).cast(),
            &raw mut module,
        )
    };
}

// Miri cannot ask the system about this library.
#[cfg(any(miri, not(any(unix, windows))))]
fn pin() {
    let _ = HERE;
}
