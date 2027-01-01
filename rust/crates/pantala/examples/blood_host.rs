//! A Rust program that calls a library written in Blood, `scripts/blood-library`.
//! `scripts/check-blood.ts` runs it with the path of that library.
#![allow(missing_docs)] // Names that explain themselves stay readable here.
#![allow(unsafe_code)] // C functions need it on both sides, and that is what this shows.

use std::{
    ffi::{CStr, CString, c_char, c_void},
    panic::catch_unwind,
    ptr,
    sync::atomic::{AtomicU32, Ordering::SeqCst},
    thread,
};

#[repr(C)]
struct Pair {
    x: f64,
    y: i32,
}

#[repr(C, u32)]
#[derive(Debug, PartialEq)]
enum Verdict {
    Fine(u32),
    Bad(i64),
}

/// An object of Blood inside a record.
#[repr(C)]
struct Named {
    count: u64,
    weight: u32,
}

/// An object of Rust with several functions.
#[repr(C)]
struct Book {
    context: *const c_void,
    add: extern "C" fn(*const c_void, u32) -> u32,
    length: extern "C" fn(*const c_void) -> u32,
    free: extern "C" fn(*const c_void),
}

type Listener = extern "C" fn(*const c_void, u32) -> u32;

// The program is told where the library is, so nothing links it.
#[cfg(unix)]
unsafe extern "C" {
    fn dlopen(file: *const c_char, flags: std::ffi::c_int) -> *mut c_void;
    fn dlsym(library: *mut c_void, symbol: *const c_char) -> *mut c_void;
}

#[cfg(windows)]
#[link(name = "kernel32")]
unsafe extern "system" {
    fn LoadLibraryA(file: *const c_char) -> *mut c_void;
    #[link_name = "GetProcAddress"]
    fn dlsym(library: *mut c_void, symbol: *const c_char) -> *mut c_void;
}

fn load(file: &CStr) -> *mut c_void {
    // SAFETY: the text lives through the call. Two is RTLD_NOW on macOS and Linux.
    #[cfg(unix)]
    let library = unsafe { dlopen(file.as_ptr(), 2) };
    // SAFETY: the text lives through the call.
    #[cfg(windows)]
    let library = unsafe { LoadLibraryA(file.as_ptr()) };
    library
}

macro_rules! library {
    ($(fn $name:ident($($argument:ty),*) $(-> $answer:ty)?;)*) => {
        #[derive(Clone, Copy)]
        struct Library {
            $($name: unsafe extern "C" fn($($argument),*) $(-> $answer)?,)*
        }

        impl Library {
            fn open(file: &str) -> Self {
                let file = CString::new(file).expect("a path");
                let library = load(&file);
                assert!(!library.is_null(), "no library at {file:?}");
                Self {
                    $($name: {
                        let symbol = CString::new(stringify!($name)).expect("a name");
                        // SAFETY: the library stays open.
                        let address = unsafe { dlsym(library, symbol.as_ptr()) };
                        assert!(!address.is_null(), "no {symbol:?}");
                        // SAFETY: the Blood source declares these types.
                        unsafe { std::mem::transmute::<*mut c_void, unsafe extern "C" fn($($argument),*) $(-> $answer)?>(address) }
                    },)*
                }
            }
        }
    };
}

library! {
    fn bl_sum(*const u8, usize) -> u64;
    fn bl_upper(*const u8, usize, *mut u8, usize) -> u64;
    fn bl_swap(*const Pair) -> Pair;
    fn bl_verdict(bool) -> Verdict;
    fn bl_divide(u32, u32) -> u32;
    fn bl_twice(u32, Listener, *const c_void) -> u32;
    fn bl_open(u64) -> u64;
    fn bl_next(u64) -> u64;
    fn bl_close(u64) -> bool;
    fn bl_total(*const u64, usize) -> u64;
    fn bl_weigh(*const Named) -> u64;
    fn bl_name(u64) -> Named;
    fn bl_keep(*const Book) -> u64;
    fn bl_use_kept(u64, u32) -> u32;
    fn bl_drop_kept(u64);
    fn blood_thread_enter() -> i32;
    fn blood_thread_leave();
    fn blood_last_trap_code() -> i32;
    fn blood_last_trap_msg() -> *const c_char;
}

static FREED: AtomicU32 = AtomicU32::new(0);

struct Shelf {
    sum: AtomicU32,
}

impl Drop for Shelf {
    fn drop(&mut self) {
        FREED.fetch_add(1, SeqCst);
    }
}

fn shelf<'a>(at: *const c_void) -> &'a Shelf {
    // SAFETY: Blood gives back the address it was given, before it frees it.
    unsafe { &*at.cast() }
}

extern "C" fn add(at: *const c_void, value: u32) -> u32 {
    shelf(at).sum.fetch_add(value, SeqCst) + value
}

extern "C" fn length(_: *const c_void) -> u32 {
    1000
}

extern "C" fn free(at: *const c_void) {
    // SAFETY: Blood calls this once, last.
    drop(unsafe { Box::from_raw(at.cast::<Shelf>().cast_mut()) });
}

extern "C" fn double(calls: *const c_void, value: u32) -> u32 {
    // SAFETY: the caller below passes this counter.
    unsafe { &*calls.cast::<AtomicU32>() }.fetch_add(1, SeqCst);
    value * 2
}

/// A panic must not leave a function that Blood calls.
extern "C" fn failing(_: *const c_void, value: u32) -> u32 {
    catch_unwind(|| {
        assert!(value != 5, "stopped on purpose");
        value
    })
    .unwrap_or(u32::MAX)
}

fn main() {
    let file = std::env::args().nth(1).expect("the path of the library");
    let blood = Library::open(&file);
    // SAFETY: each call passes what the Blood source declares.
    unsafe {
        values(&blood);
        crashes(&blood);
        objects(&blood);
        functions(&blood);
        for thread in [(); 8].map(|()| {
            thread::spawn(move || {
                (blood.blood_thread_enter)();
                assert_eq!((blood.bl_divide)(1, 0), 0);
                assert_eq!((blood.blood_last_trap_code)(), 2);
                values(&blood);
                (blood.blood_thread_leave)();
            })
        }) {
            thread.join().expect("a thread failed");
        }
    }
    println!("Rust called Blood.");
}

unsafe fn values(blood: &Library) {
    unsafe {
        assert_eq!((blood.bl_sum)([1, 2, 250].as_ptr(), 3), 253);
        assert_eq!((blood.bl_sum)(ptr::null(), 0), 0);
        // An answer of any length: ask with too little room, and again with enough.
        let mut room = [0; 2];
        assert_eq!(
            (blood.bl_upper)(b"abc".as_ptr(), 3, room.as_mut_ptr(), 2),
            3
        );
        let mut room = [0; 3];
        assert_eq!(
            (blood.bl_upper)(b"abc".as_ptr(), 3, room.as_mut_ptr(), 3),
            3
        );
        assert_eq!(&room, b"ABC");
        let swapped = (blood.bl_swap)(&Pair { x: 7.0, y: 8 });
        assert_eq!((swapped.x, swapped.y), (8.0, 7));
        assert_eq!((blood.bl_verdict)(true), Verdict::Bad(-7));
        assert_eq!((blood.bl_verdict)(false), Verdict::Fine(7));
    }
}

unsafe fn crashes(blood: &Library) {
    unsafe {
        assert_eq!((blood.bl_divide)(1, 0), 0);
        assert_eq!((blood.blood_last_trap_code)(), 2);
        let message = CStr::from_ptr((blood.blood_last_trap_msg)());
        assert!(message.to_string_lossy().contains("division_by_zero"));
        // The next call works and erases the record.
        assert_eq!((blood.bl_divide)(0, 3), 0);
        assert_eq!((blood.blood_last_trap_code)(), 0);
        // A list that Blood may change must not overlap another.
        let mut both = *b"abc";
        let at = both.as_mut_ptr();
        assert_eq!((blood.bl_upper)(at, 3, at, 3), 0);
        assert_ne!((blood.blood_last_trap_code)(), 0);
    }
}

unsafe fn objects(blood: &Library) {
    unsafe {
        let all = [4, 5, 6].map(|n| (blood.bl_open)(n));
        assert_eq!((blood.bl_next)(all[0]), 5);
        assert_eq!((blood.bl_total)(all.as_ptr(), 3), 16);
        let named = (blood.bl_name)(7);
        assert_eq!((blood.bl_weigh)(&named), 21);
        // Any thread may use one.
        let next = blood.bl_next;
        let from_thread = thread::spawn(move || next(all[1])).join();
        assert_eq!(from_thread.expect("no panic"), 6);
        for count in all.into_iter().chain([named.count]) {
            assert!((blood.bl_close)(count));
            assert!(!(blood.bl_close)(count), "closed twice");
        }
        // A closed one is a crash, never the memory of another.
        assert_eq!((blood.bl_next)(all[0]), 0);
        assert_ne!((blood.blood_last_trap_code)(), 0);
        assert_eq!((blood.bl_total)(all.as_ptr(), 3), 0);
        assert_ne!((blood.blood_last_trap_code)(), 0);
    }
}

unsafe fn functions(blood: &Library) {
    unsafe {
        let calls = AtomicU32::new(0);
        assert_eq!(
            (blood.bl_twice)(5, double, ptr::from_ref(&calls).cast()),
            20
        );
        assert_eq!(calls.load(SeqCst), 2);
        assert_eq!((blood.bl_twice)(5, failing, ptr::null()), u32::MAX);

        let kept = {
            let shelf = Box::new(Shelf {
                sum: AtomicU32::new(0),
            });
            let book = Book {
                context: Box::into_raw(shelf).cast(),
                add,
                length,
                free,
            };
            (blood.bl_keep)(&book)
        };
        assert_eq!((blood.bl_use_kept)(kept, 2), 1002);
        let use_kept = blood.bl_use_kept;
        let from_thread = thread::spawn(move || use_kept(kept, 3)).join();
        assert_eq!(from_thread.expect("no panic"), 1005);
        assert_eq!(FREED.load(SeqCst), 0);
        (blood.bl_drop_kept)(kept);
        assert_eq!(FREED.load(SeqCst), 1);
        assert_eq!((blood.bl_use_kept)(kept, 1), 0);
        assert_ne!((blood.blood_last_trap_code)(), 0);
        (blood.bl_drop_kept)(kept);
        assert_eq!(FREED.load(SeqCst), 1);
    }
}
