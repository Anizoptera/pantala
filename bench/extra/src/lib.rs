// Second probe library: the routes the first matrix left out (Bun FFI docs, read 2026-12-11).
#![allow(clippy::missing_safety_doc)]
use core::ffi::c_void;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

// Every remaining scalar type, identity plus one so a dropped conversion shows.
#[unsafe(no_mangle)] pub extern "C" fn id_i8(a: i8) -> i8 { a.wrapping_add(1) }
#[unsafe(no_mangle)] pub extern "C" fn id_u8(a: u8) -> u8 { a.wrapping_add(1) }
#[unsafe(no_mangle)] pub extern "C" fn id_i16(a: i16) -> i16 { a.wrapping_add(1) }
#[unsafe(no_mangle)] pub extern "C" fn id_u16(a: u16) -> u16 { a.wrapping_add(1) }
#[unsafe(no_mangle)] pub extern "C" fn id_u32(a: u32) -> u32 { a.wrapping_add(1) }
#[unsafe(no_mangle)] pub extern "C" fn id_u64(a: u64) -> u64 { a.wrapping_add(1) }
#[unsafe(no_mangle)] pub extern "C" fn id_f32(a: f32) -> f32 { a + 1.0 }
#[unsafe(no_mangle)] pub extern "C" fn id_char(a: i8) -> i8 { a.wrapping_add(1) }
#[unsafe(no_mangle)] pub extern "C" fn nop() {}
#[unsafe(no_mangle)] pub extern "C" fn args8(a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, g: f64, h: f64) -> f64 { a + b + c + d + e + f + g + h }

// Byte input: pointer + length, whichever way JS passes them.
#[unsafe(no_mangle)] pub unsafe extern "C" fn sum_len(p: *const u8, n: usize) -> f64 { unsafe { core::slice::from_raw_parts(p, n) }.iter().map(|&x| u64::from(x)).sum::<u64>() as f64 }

// Byte output, three ownership models.
static FREED: AtomicU64 = AtomicU64::new(0);
thread_local! { static KEEP: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) }; }
fn fill(n: usize) -> Vec<u8> { (0..n).map(|i| i as u8).collect() }
/// A fresh heap buffer JS will own; freed by `dealloc` when the GC drops the ArrayBuffer.
#[unsafe(no_mangle)] pub extern "C" fn give(n: usize) -> *mut u8 { Box::into_raw(fill(n).into_boxed_slice()).cast() }
/// JSTypedArrayBytesDeallocator(bytes, ctx); ctx carries the length.
pub unsafe extern "C" fn dealloc(bytes: *mut c_void, ctx: *mut c_void) { unsafe { drop(Box::from_raw(core::ptr::slice_from_raw_parts_mut(bytes.cast::<u8>(), ctx as usize))) }; FREED.fetch_add(1, Relaxed); }
#[unsafe(no_mangle)] pub extern "C" fn dealloc_ptr() -> *const c_void { dealloc as *const c_void }
#[unsafe(no_mangle)] pub extern "C" fn freed() -> f64 { FREED.load(Relaxed) as f64 }
/// Writes n bytes into a buffer Rust keeps and reuses; JS must copy before the next call.
#[unsafe(no_mangle)] pub extern "C" fn lend(n: usize) -> *const u8 { KEEP.with(|k| { let mut k = k.borrow_mut(); *k = fill(n); k.as_ptr() }) }
/// Writes n bytes into a JS-provided buffer.
#[unsafe(no_mangle)] pub unsafe extern "C" fn into(p: *mut u8, n: usize) { unsafe { core::slice::from_raw_parts_mut(p, n) }.iter_mut().enumerate().for_each(|(i, b)| *b = i as u8) }

// Fixed-shape struct out: 4 f64 + 4 u8.
#[repr(C)] pub struct Opts { a: f64, b: f64, c: f64, d: f64, e: u8, f: u8, g: u8, h: u8 }
#[unsafe(no_mangle)] pub unsafe extern "C" fn out_struct(p: *mut Opts) { unsafe { *p = Opts { a: 64.0, b: 100.0, c: 1e6, d: 4096.0, e: 1, f: 0, g: 1, h: 0 } } }

// Callbacks: n calls on this thread, or n calls from a spawned thread (threadsafe JSCallback).
type Cb = extern "C" fn(f64) -> bool;
#[unsafe(no_mangle)] pub extern "C" fn call_n(cb: Cb, n: u32) { for i in 0..n { cb(f64::from(i)); } }
#[unsafe(no_mangle)] pub extern "C" fn call_n_thread(cb: Cb, n: u32) { std::thread::spawn(move || for i in 0..n { cb(f64::from(i)); }); }

// A long call, to show what a synchronous FFI call does to the JS thread.
#[unsafe(no_mangle)] pub extern "C" fn busy(ms: u32) { std::thread::sleep(std::time::Duration::from_millis(u64::from(ms))); }
#[unsafe(no_mangle)] pub unsafe extern "C" fn sum_bl(p: *const u8, n: usize) -> f64 { unsafe { sum_len(p, n) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn sum_ptr(p: *const u8, n: usize) -> f64 { unsafe { sum_len(p, n) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn out_struct_p(p: *mut Opts) { unsafe { out_struct(p) } }

// Argument combinations: does cost grow per argument, and does it jump where arm64 runs out of
// registers (8 integer x0-x7, 8 float v0-v7; the 9th of a kind goes on the stack)?
#[unsafe(no_mangle)] pub extern "C" fn f1(a: f64) -> f64 { a }
#[unsafe(no_mangle)] pub extern "C" fn f2(a: f64, b: f64) -> f64 { a + b }
#[unsafe(no_mangle)] pub extern "C" fn f3(a: f64, b: f64, c: f64) -> f64 { a + b + c }
#[unsafe(no_mangle)] pub extern "C" fn f5(a: f64, b: f64, c: f64, d: f64, e: f64) -> f64 { a + b + c + d + e }
#[unsafe(no_mangle)] pub extern "C" fn f9(a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, g: f64, h: f64, i: f64) -> f64 { a + b + c + d + e + f + g + h + i }
#[unsafe(no_mangle)] pub extern "C" fn f10(a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, g: f64, h: f64, i: f64, j: f64) -> f64 { a + b + c + d + e + f + g + h + i + j }
#[unsafe(no_mangle)] pub extern "C" fn i10(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32, g: i32, h: i32, i: i32, j: i32) -> i32 { a + b + c + d + e + f + g + h + i + j }
#[unsafe(no_mangle)] pub extern "C" fn i8x(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32, g: i32, h: i32) -> i32 { a + b + c + d + e + f + g + h }
/// 8 float + 8 integer: 16 arguments, all still in registers.
#[unsafe(no_mangle)] pub extern "C" fn m16(a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, g: f64, h: f64, i: i32, j: i32, k: i32, l: i32, m: i32, n: i32, o: i32, p: i32) -> f64 { a + b + c + d + e + f + g + h + f64::from(i + j + k + l + m + n + o + p) }
// Mixed types: each one alone, then all together, to see whether the parts add up.
#[unsafe(no_mangle)] pub extern "C" fn one_bool(a: bool) -> i32 { i32::from(a) }
#[unsafe(no_mangle)] pub extern "C" fn one_i64(a: i64) -> i64 { a + 1 }
#[unsafe(no_mangle)] pub extern "C" fn one_ptr(p: *const u8) -> i32 { unsafe { i32::from(*p) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn one_cstr(s: *const core::ffi::c_char) -> i32 { unsafe { core::ffi::CStr::from_ptr(s) }.to_bytes().len() as i32 }
#[unsafe(no_mangle)] pub unsafe extern "C" fn mix(a: i32, b: f64, c: bool, p: *const u8, n: usize, s: *const core::ffi::c_char, x: i64) -> f64 {
  let first = if n > 0 { f64::from(unsafe { *p }) } else { 0.0 };
  f64::from(a) + b + f64::from(u8::from(c)) + first + n as f64 + unsafe { core::ffi::CStr::from_ptr(s) }.to_bytes().len() as f64 + x as f64
}
/// Ten f64 fields read from one JS-filled buffer: the alternative to ten arguments.
#[unsafe(no_mangle)] pub unsafe extern "C" fn packed10(p: *const f64) -> f64 { unsafe { core::slice::from_raw_parts(p, 10) }.iter().sum() }
#[unsafe(no_mangle)] pub extern "C" fn one_buf(p: *const u8) -> i32 { one_ptr(p) }
#[unsafe(no_mangle)] pub unsafe extern "C" fn mixp(a: i32, b: f64, c: bool, p: *const u8, n: usize, s: *const core::ffi::c_char, x: i64) -> f64 { unsafe { mix(a, b, c, p, n, s, x) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn packed10b(p: *const f64) -> f64 { unsafe { packed10(p) } }

// Text out: n ASCII bytes plus a NUL, in a buffer Rust keeps; for CString / TextDecoder / cstring-return cells.
thread_local! { static TEXT: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) }; }
#[unsafe(no_mangle)] pub extern "C" fn text(n: usize) -> *const u8 { TEXT.with(|t| { let mut t = t.borrow_mut(); if t.len() != n + 1 { *t = vec![b'a'; n]; t.push(0); } t.as_ptr() }) }
/// Address of `nop`, so JS can build a CFunction / linkSymbols entry for it.
#[unsafe(no_mangle)] pub extern "C" fn nop_addr() -> *const c_void { nop as *const () as *const c_void }
// Pointer stability: Rust keeps a pointer JS handed it, later reads through it.
static KEPT: AtomicU64 = AtomicU64::new(0);
#[unsafe(no_mangle)] pub extern "C" fn keep(p: *const u8) { KEPT.store(p as u64, Relaxed); }
#[unsafe(no_mangle)] pub unsafe extern "C" fn kept_byte(i: usize) -> u32 { unsafe { u32::from(*(KEPT.load(Relaxed) as *const u8).add(i)) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn first_byte(p: *const u8, n: usize) -> i32 { if p.is_null() { -1 } else if n == 0 { -2 } else { i32::from(unsafe { *p }) } }

// Falsifies "about 1 ns per call": if the JIT skipped or merged calls, CALLS would fall short of the loop count.
static CALLS: AtomicU64 = AtomicU64::new(0);
#[unsafe(no_mangle)] pub extern "C" fn count_call(x: f64) -> f64 { CALLS.fetch_add(1, Relaxed); x }
#[unsafe(no_mangle)] pub extern "C" fn calls() -> f64 { CALLS.swap(0, Relaxed) as f64 }
/// Non-ASCII text out: `n` bytes of "é" (2 bytes each) plus a NUL, kept by Rust like `text`.
thread_local! { static UTEXT: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) }; }
#[unsafe(no_mangle)] pub extern "C" fn utext(n: usize) -> *const u8 { UTEXT.with(|t| { let mut t = t.borrow_mut(); if t.len() != n + 1 { *t = "é".repeat(n / 2).into_bytes(); t.push(0); } t.as_ptr() }) }

// Mostly-ASCII text with some non-ASCII, as real prose: "hello wörld " (13 bytes) repeated to n bytes, cut at a
// character boundary, plus a NUL. Rankings of text routes inverted between pure ASCII and pure non-ASCII.
thread_local! { static MTEXT: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) }; }
#[unsafe(no_mangle)] pub extern "C" fn mtext(n: usize) -> *const u8 { MTEXT.with(|t| { let mut t = t.borrow_mut(); if t.len() != n + 1 { let mut s = String::new(); while s.len() < n { s.push_str("hello wörld "); } while s.len() > n { s.pop(); } let mut v = s.into_bytes(); v.resize(n, b' '); v.push(0); *t = v; } t.as_ptr() }) }
#[unsafe(no_mangle)] pub extern "C" fn u32_in(a: u32) -> f64 { f64::from(a) }
#[unsafe(no_mangle)] pub extern "C" fn ident(x: f64) -> f64 { x }
#[unsafe(no_mangle)] pub extern "C" fn f20(a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, g: f64, h: f64, i: f64, j: f64, k: f64, l: f64, m: f64, n: f64, o: f64, p: f64, q: f64, r: f64, s: f64, t: f64) -> f64 { a + b + c + d + e + f + g + h + i + j + k + l + m + n + o + p + q + r + s + t }
#[unsafe(no_mangle)] pub extern "C" fn i20(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32, g: i32, h: i32, i: i32, j: i32, k: i32, l: i32, m: i32, n: i32, o: i32, p: i32, q: i32, r: i32, s: i32, t: i32) -> i32 { a + b + c + d + e + f + g + h + i + j + k + l + m + n + o + p + q + r + s + t }

// Arity cliff: 16 args cost ~2 ns and 20 cost ~63 ns; these find the breakpoint.
#[unsafe(no_mangle)] pub extern "C" fn g15(a0: f64, a1: f64, a2: f64, a3: f64, a4: f64, a5: f64, a6: f64, a7: f64, a8: f64, a9: f64, a10: f64, a11: f64, a12: f64, a13: f64, a14: f64) -> f64 { a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9 + a10 + a11 + a12 + a13 + a14 }
#[unsafe(no_mangle)] pub extern "C" fn g16(a0: f64, a1: f64, a2: f64, a3: f64, a4: f64, a5: f64, a6: f64, a7: f64, a8: f64, a9: f64, a10: f64, a11: f64, a12: f64, a13: f64, a14: f64, a15: f64) -> f64 { a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9 + a10 + a11 + a12 + a13 + a14 + a15 }
#[unsafe(no_mangle)] pub extern "C" fn g17(a0: f64, a1: f64, a2: f64, a3: f64, a4: f64, a5: f64, a6: f64, a7: f64, a8: f64, a9: f64, a10: f64, a11: f64, a12: f64, a13: f64, a14: f64, a15: f64, a16: f64) -> f64 { a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9 + a10 + a11 + a12 + a13 + a14 + a15 + a16 }
#[unsafe(no_mangle)] pub extern "C" fn g18(a0: f64, a1: f64, a2: f64, a3: f64, a4: f64, a5: f64, a6: f64, a7: f64, a8: f64, a9: f64, a10: f64, a11: f64, a12: f64, a13: f64, a14: f64, a15: f64, a16: f64, a17: f64) -> f64 { a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9 + a10 + a11 + a12 + a13 + a14 + a15 + a16 + a17 }
#[unsafe(no_mangle)] pub extern "C" fn g19(a0: f64, a1: f64, a2: f64, a3: f64, a4: f64, a5: f64, a6: f64, a7: f64, a8: f64, a9: f64, a10: f64, a11: f64, a12: f64, a13: f64, a14: f64, a15: f64, a16: f64, a17: f64, a18: f64) -> f64 { a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9 + a10 + a11 + a12 + a13 + a14 + a15 + a16 + a17 + a18 }

// Pointer stability across GC, at scale: Rust keeps the address a `buffer` argument delivered (no ptr() call),
// then reads through it after GC churn; a moved typed array would show the old byte, not JS's new one.
static KEPT_MANY: std::sync::Mutex<Vec<usize>> = std::sync::Mutex::new(Vec::new());
#[unsafe(no_mangle)] pub extern "C" fn keep_many(p: *const u8) { KEPT_MANY.lock().unwrap().push(p as usize); }
#[unsafe(no_mangle)] pub unsafe extern "C" fn kept_many_byte(i: usize) -> u32 { let p = KEPT_MANY.lock().unwrap()[i]; unsafe { u32::from(*(p as *const u8)) } }
#[unsafe(no_mangle)] pub extern "C" fn kept_many_addr(i: usize) -> f64 { KEPT_MANY.lock().unwrap()[i] as f64 }
