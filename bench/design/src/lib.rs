//! Probes for the API-shape questions of the JS <-> Rust boundary guide (`../../native-boundary.md`, "Designing the API"):
//! what a misuse-proof handle costs per call, what delivering a long batch in chunks costs against one doorbell at the
//! end, and how long a cancel takes to stop a running batch. FFI (`bun:ffi`), the default carrier, except the dual-load probe at the end, which also exports a napi module.
use core::cell::UnsafeCell;
use core::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering::*};
use std::sync::Mutex;

// ---- Handles: a raw pointer against two generation-checked slab forms ----
// A raw pointer handle is UB after free (a stale or double-closed handle reads freed memory). A slot index plus a
// generation turns that misuse into a typed error: the slot's generation moves on close, so a stale handle no longer
// matches. The question is what the check costs per call, with and without a lock.
struct Obj { x: f64 }
#[unsafe(no_mangle)] pub extern "C" fn ptr_new(x: f64) -> usize { Box::into_raw(Box::new(Obj { x })) as usize }
/// # Safety: `p` must come from `ptr_new` and not be freed; nothing can check that, which is the point of the slab.
#[unsafe(no_mangle)] pub unsafe extern "C" fn ptr_get(p: usize) -> f64 { unsafe { (*(p as *const Obj)).x } }

const CAP: usize = 1024;
/// Lock-free slab: one writer (the JS thread that opens and closes handles), readers on the same thread. The generation
/// is atomic so a check from another thread would see a consistent value; the payload is only touched by the JS thread.
struct Slot { generation: AtomicU32, x: UnsafeCell<f64> }
// SAFETY: the payload is written and read only by the JS thread in this probe (single-threaded use, stated above).
unsafe impl Sync for Slot {}
static SLOTS: [Slot; CAP] = [const { Slot { generation: AtomicU32::new(0), x: UnsafeCell::new(0.0) } }; CAP];
static NEXT: AtomicUsize = AtomicUsize::new(0);
/// Handle = generation * 2^20 + index, carried as an f64 (exact below 2^53), so it crosses at the plain-number cost.
fn pack(i: usize, g: u32) -> f64 { (g as f64) * 1048576.0 + i as f64 }
fn unpack(h: f64) -> (usize, u32) { let h = h as u64; ((h & 0xFFFFF) as usize, (h >> 20) as u32) }
#[unsafe(no_mangle)] pub extern "C" fn slab_new(x: f64) -> f64 {
    let i = NEXT.fetch_add(1, Relaxed) % CAP;
    let g = SLOTS[i].generation.fetch_add(1, AcqRel) + 1;
    unsafe { *SLOTS[i].x.get() = x };
    pack(i, g)
}
/// Returns the value, or NaN when the handle is stale (closed or from another generation): the typed-error path.
#[unsafe(no_mangle)] pub extern "C" fn slab_get(h: f64) -> f64 {
    let (i, g) = unpack(h);
    match SLOTS.get(i) { Some(s) if s.generation.load(Acquire) == g => unsafe { *s.x.get() }, _ => f64::NAN }
}
#[unsafe(no_mangle)] pub extern "C" fn slab_close(h: f64) -> i32 {
    let (i, g) = unpack(h);
    match SLOTS.get(i) { Some(s) => s.generation.compare_exchange(g, g + 1, AcqRel, Acquire).map_or(-1, |_| 0), None => -1 }
}
/// The same check behind a Mutex, the form code reaches for first when handles may be used from several threads.
static LOCKED: Mutex<Vec<(u32, f64)>> = Mutex::new(Vec::new());
#[unsafe(no_mangle)] pub extern "C" fn locked_new(x: f64) -> f64 {
    let mut v = LOCKED.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    v.push((1, x)); pack(v.len() - 1, 1)
}
#[unsafe(no_mangle)] pub extern "C" fn locked_get(h: f64) -> f64 {
    let (i, g) = unpack(h);
    let v = LOCKED.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    match v.get(i) { Some(&(sg, x)) if sg == g => x, _ => f64::NAN }
}

// ---- Batches: one doorbell at the end against one per chunk, and cancel latency ----
static BELL: AtomicUsize = AtomicUsize::new(0);
static CANCEL: AtomicBool = AtomicBool::new(false);
#[unsafe(no_mangle)] pub extern "C" fn set_bell(f: usize) { BELL.store(f, Release) }
#[unsafe(no_mangle)] pub extern "C" fn cancel() { CANCEL.store(true, Release) }
fn spin_ns(ns: u64) -> f64 { let t = std::time::Instant::now(); let mut a = 0.0; while (t.elapsed().as_nanos() as u64) < ns { a += 1.0; core::hint::spin_loop() } a }
/// Runs `n` jobs on a new thread, writing job k's result into `out[k]`. Rings `bell(done, last)` after every `chunk`
/// jobs and once at the end (`last` = 1), so JS can use each finished prefix at once. `job_ns` > 0 makes each job spin
/// that long (a known per-job cost for the cancel probe); `check` is how many jobs run between cancel-flag loads.
/// # Safety: `out` must hold `n` f64 values and stay alive and unmoved until the bell with `last` = 1.
#[unsafe(no_mangle)] pub unsafe extern "C" fn run(out: usize, n: u32, chunk: u32, job_ns: u32, check: u32) {
    CANCEL.store(false, Release);
    let out = out;
    std::thread::spawn(move || {
        let bell: extern "C" fn(f64, f64) = unsafe { core::mem::transmute(BELL.load(Acquire)) };
        let o = unsafe { core::slice::from_raw_parts_mut(out as *mut f64, n as usize) };
        let (chunk, check) = (chunk.max(1) as usize, check.max(1) as usize);
        let mut done = 0usize;
        for k in 0..o.len() {
            if k % check == 0 && CANCEL.load(Relaxed) { break }
            o[k] = if job_ns > 0 { spin_ns(u64::from(job_ns)) } else { k as f64 + 1.0 };
            done = k + 1;
            if done % chunk == 0 && done < o.len() { bell(done as f64, 0.0) }
        }
        bell(done as f64, 1.0);
    });
}

// Dual load: one static reached through a `bun:ffi` export and through a napi export of the same file, to see
// whether `dlopen` and `process.dlopen` in one process share one library instance (and so its statics).
static SHARED: AtomicU64 = AtomicU64::new(0);
#[unsafe(no_mangle)] pub extern "C" fn shared_set(v: f64) { SHARED.store(v.to_bits(), SeqCst); }
#[unsafe(no_mangle)] pub extern "C" fn shared_get() -> f64 { f64::from_bits(SHARED.load(SeqCst)) }

type Env = *mut core::ffi::c_void; type Js = *mut core::ffi::c_void; type Info = *mut core::ffi::c_void;
unsafe extern "C" {
    fn napi_create_double(e: Env, d: f64, r: *mut Js) -> i32;
    fn napi_get_value_double(e: Env, v: Js, r: *mut f64) -> i32;
    fn napi_get_cb_info(e: Env, i: Info, argc: *mut usize, argv: *mut Js, this: *mut Js, data: *mut *mut core::ffi::c_void) -> i32;
    fn napi_create_function(e: Env, n: *const core::ffi::c_char, l: usize, cb: unsafe extern "C" fn(Env, Info) -> Js, d: *mut core::ffi::c_void, r: *mut Js) -> i32;
    fn napi_set_named_property(e: Env, o: Js, n: *const core::ffi::c_char, v: Js) -> i32;
}
unsafe extern "C" fn n_get(e: Env, _i: Info) -> Js { unsafe { let mut r = core::ptr::null_mut(); napi_create_double(e, shared_get(), &mut r); r } }
unsafe extern "C" fn n_set(e: Env, i: Info) -> Js { unsafe {
    let (mut argc, mut argv) = (1usize, [core::ptr::null_mut(); 1]);
    napi_get_cb_info(e, i, &mut argc, argv.as_mut_ptr(), core::ptr::null_mut(), core::ptr::null_mut());
    let mut v = 0.0; napi_get_value_double(e, argv[0], &mut v); shared_set(v); core::ptr::null_mut()
} }
#[unsafe(no_mangle)] pub unsafe extern "C" fn napi_register_module_v1(e: Env, exports: Js) -> Js { unsafe {
    for (name, cb) in [(c"get", n_get as unsafe extern "C" fn(Env, Info) -> Js), (c"set", n_set)] {
        let mut f = core::ptr::null_mut();
        napi_create_function(e, name.as_ptr(), usize::MAX, cb, core::ptr::null_mut(), &mut f);
        napi_set_named_property(e, exports, name.as_ptr(), f);
    }
    exports
} }

// libuv on POSIX Bun: `uvok` calls a polyfilled function (uv_hrtime), `uvstub` calls a crash stub
// (uv_loop_alive on the default loop), to see what a stub does to the process.
unsafe extern "C" { fn uv_hrtime() -> u64; fn uv_default_loop() -> *mut core::ffi::c_void; fn uv_loop_alive(l: *const core::ffi::c_void) -> i32; }
#[unsafe(no_mangle)] pub extern "C" fn uvok() -> f64 { unsafe { uv_hrtime() as f64 } }
#[unsafe(no_mangle)] pub extern "C" fn uvstub() -> f64 { unsafe { uv_loop_alive(uv_default_loop()) as f64 } }
