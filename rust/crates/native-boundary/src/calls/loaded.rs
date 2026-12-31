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

    unsafe extern "C" {
        fn dlopen(file: *const c_char, mode: c_int) -> *mut c_void;
    }
    const LAZY: c_int = 1;
    #[cfg(target_vendor = "apple")]
    const NEVER_UNLOAD: c_int = 0x80;
    #[cfg(not(target_vendor = "apple"))]
    const NEVER_UNLOAD: c_int = 0x1000;
    if let Some(file) = file() {
        // SAFETY: the text ends with a zero. Opening a loaded library again runs none of its code.
        unsafe { dlopen(file, LAZY | NEVER_UNLOAD) };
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

/// The file this library was loaded from. The text belongs to the loader.
#[cfg(all(unix, not(miri)))]
fn file() -> Option<*const std::ffi::c_char> {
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
    }
    let mut found = Found {
        file: std::ptr::null(),
        base: std::ptr::null_mut(),
        name: std::ptr::null(),
        address: std::ptr::null_mut(),
    };
    // SAFETY: `found` has the layout of `Dl_info` and lives through the call. The name stays valid
    // while this library is loaded, which it is while this runs.
    let known = unsafe { dladdr((&raw const HERE).cast(), &raw mut found) } != 0;
    (known && !found.file.is_null()).then_some(found.file)
}

/// A function of the program itself or of a library that shows its functions to every other.
#[cfg(all(unix, any(feature = "node-addon", feature = "java")))]
pub(super) fn of_program(name: &std::ffi::CStr) -> Option<*mut std::ffi::c_void> {
    use std::ffi::{c_char, c_void};

    unsafe extern "C" {
        fn dlsym(library: *mut c_void, name: *const c_char) -> *mut c_void;
    }
    // `RTLD_DEFAULT`
    let everywhere: isize = if cfg!(all(target_os = "android", target_pointer_width = "32")) {
        -1
    } else if cfg!(any(target_os = "linux", target_os = "android")) {
        0
    } else {
        -2
    };
    // SAFETY: the text ends with a zero.
    let found = unsafe {
        dlsym(
            std::ptr::without_provenance_mut(everywhere.cast_unsigned()),
            name.as_ptr(),
        )
    };
    (!found.is_null()).then_some(found)
}

/// A function this library exports.
#[cfg(all(unix, not(miri), feature = "node-addon"))]
pub(super) fn of_library(name: &std::ffi::CStr) -> Option<*mut std::ffi::c_void> {
    use std::ffi::{c_char, c_int, c_void};

    unsafe extern "C" {
        fn dlopen(file: *const c_char, mode: c_int) -> *mut c_void;
        fn dlsym(library: *mut c_void, name: *const c_char) -> *mut c_void;
        fn dlclose(library: *mut c_void) -> c_int;
    }
    const LAZY: c_int = 1;
    /// Never load another file that took the place of this one.
    #[cfg(target_vendor = "apple")]
    const ONLY_LOADED: c_int = 0x10;
    #[cfg(not(target_vendor = "apple"))]
    const ONLY_LOADED: c_int = 4;
    // SAFETY: both texts end with a zero. Closing takes back only what this opened.
    unsafe {
        let library = dlopen(file()?, LAZY | ONLY_LOADED);
        if library.is_null() {
            return None;
        }
        let found = dlsym(library, name.as_ptr());
        dlclose(library);
        (!found.is_null()).then_some(found)
    }
}

// Miri cannot ask the system about this library.
#[cfg(all(miri, feature = "node-addon"))]
pub(super) fn of_library(_: &std::ffi::CStr) -> Option<*mut std::ffi::c_void> {
    None
}

#[cfg(all(windows, feature = "node-addon"))]
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetModuleHandleExW(
        flags: u32,
        address: *const u16,
        module: *mut *mut std::ffi::c_void,
    ) -> i32;
    fn GetProcAddress(
        module: *mut std::ffi::c_void,
        name: *const std::ffi::c_char,
    ) -> *mut std::ffi::c_void;
}

/// Without an address the system answers with the program.
#[cfg(all(windows, feature = "node-addon"))]
fn of_module(
    flags: u32,
    address: *const u16,
    name: &std::ffi::CStr,
) -> Option<*mut std::ffi::c_void> {
    /// Asking alone keeps nothing loaded.
    const ONLY_ASK: u32 = 2;
    let mut module = std::ptr::null_mut();
    // SAFETY: the text ends with a zero, and the system writes one address.
    let found = unsafe {
        if GetModuleHandleExW(flags | ONLY_ASK, address, &raw mut module) == 0 {
            return None;
        }
        GetProcAddress(module, name.as_ptr())
    };
    (!found.is_null()).then_some(found)
}

/// A function of the program itself.
#[cfg(all(windows, feature = "node-addon"))]
pub(super) fn of_program(name: &std::ffi::CStr) -> Option<*mut std::ffi::c_void> {
    of_module(0, std::ptr::null(), name)
}

/// A function this library exports.
#[cfg(all(windows, feature = "node-addon"))]
pub(super) fn of_library(name: &std::ffi::CStr) -> Option<*mut std::ffi::c_void> {
    const FROM_ADDRESS: u32 = 4;
    of_module(FROM_ADDRESS, (&raw const HERE).cast(), name)
}
