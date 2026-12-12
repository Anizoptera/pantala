// Shutdown probe: arms every native cleanup hook a library can register, each printing one marker line to fd 2,
// so the driver can see which ones run for each way a process ends (normal end, exit, throw, signals, terminate).
// Markers go through raw write(2): it is async-signal-safe and unbuffered, so a marker cannot be lost in a buffer
// that the ending never flushes, and the signal handler below may call it.
#![allow(clippy::missing_safety_doc)]
use core::ffi::{c_char, c_void};
use std::cell::RefCell;
type Env = *mut c_void;
type Js = *mut c_void;
type Info = *mut c_void;
type Ptr = *mut c_void;
type Fin = unsafe extern "C" fn(Env, Ptr, Ptr);
unsafe extern "C" {
    fn napi_get_cb_info(e: Env, i: Info, argc: *mut usize, argv: *mut Js, this: *mut Js, d: *mut Ptr) -> i32;
    fn napi_get_value_double(e: Env, v: Js, r: *mut f64) -> i32;
    fn napi_get_undefined(e: Env, r: *mut Js) -> i32;
    fn napi_create_double(e: Env, d: f64, r: *mut Js) -> i32;
    fn napi_create_string_utf8(e: Env, s: *const c_char, n: usize, r: *mut Js) -> i32;
    fn napi_create_threadsafe_function(e: Env, f: Js, res: Js, name: Js, max_q: usize, threads: usize, fin_data: Ptr, fin: Option<Fin>, ctx: Ptr, call: Ptr, r: *mut Ptr) -> i32;
    fn napi_unref_threadsafe_function(e: Env, t: Ptr) -> i32;
    fn napi_add_env_cleanup_hook(e: Env, f: unsafe extern "C" fn(Ptr), arg: Ptr) -> i32;
    fn napi_set_instance_data(e: Env, data: Ptr, fin: Option<Fin>, hint: Ptr) -> i32;
    fn napi_create_external_arraybuffer(e: Env, data: Ptr, n: usize, fin: Option<Fin>, hint: Ptr, r: *mut Js) -> i32;
    fn napi_create_function(e: Env, n: *const c_char, l: usize, cb: unsafe extern "C" fn(Env, Info) -> Js, d: Ptr, r: *mut Js) -> i32;
    fn napi_set_named_property(e: Env, o: Js, n: *const c_char, v: Js) -> i32;
    fn atexit(f: extern "C" fn()) -> i32;
    fn signal(sig: i32, h: usize) -> usize;
    fn write(fd: i32, b: *const c_void, n: usize) -> isize;
    fn pipe(fds: *mut i32) -> i32;
    fn close(fd: i32) -> i32;
    fn exit(code: i32) -> !;
    fn napi_call_threadsafe_function(t: Ptr, data: Ptr, blocking: i32) -> i32;
}
fn mark(s: &[u8]) { unsafe { write(2, s.as_ptr().cast(), s.len()); } }
/// Marker text per JS environment: index 0 is the main thread, 1 a Worker, so one run shows whose hook ran.
fn by_env(w: bool, main: &'static [u8], worker: &'static [u8]) -> &'static [u8] { if w { worker } else { main } }

extern "C" fn on_atexit() { mark(b"MARK atexit\n") }
unsafe extern "C" fn on_env_cleanup(arg: Ptr) { mark(by_env(!arg.is_null(), b"MARK env-cleanup\n", b"MARK env-cleanup-worker\n")) }
unsafe extern "C" fn on_tsfn_fin(_e: Env, d: Ptr, _h: Ptr) { mark(by_env(!d.is_null(), b"MARK tsfn-finalize\n", b"MARK tsfn-finalize-worker\n")) }
unsafe extern "C" fn on_instance_fin(_e: Env, _d: Ptr, h: Ptr) { mark(by_env(!h.is_null(), b"MARK instance-data-finalize\n", b"MARK instance-data-finalize-worker\n")) }
unsafe extern "C" fn on_ab_fin(_e: Env, _d: Ptr, h: Ptr) { mark(by_env(!h.is_null(), b"MARK external-ab-finalize\n", b"MARK external-ab-finalize-worker\n")) }
/// Deallocator for Bun's `toArrayBuffer(ptr, 0, len, ctx, dealloc)`: reports whether Bun frees a still-live buffer at exit.
#[unsafe(no_mangle)] pub extern "C" fn dealloc_mark(_b: Ptr, _c: Ptr) { mark(b"MARK bun-dealloc\n") }
/// Returns from the handler without exiting, as a library that "just logs" SIGTERM would: shows whether the
/// process still dies and whether the runtime's own SIGTERM listener still runs once native code replaced it.
extern "C" fn on_native_sigterm(_s: i32) { mark(b"MARK native-sigterm\n") }

struct Tls(&'static [u8]);
impl Drop for Tls { fn drop(&mut self) { mark(self.0) } }
thread_local! { static TL: RefCell<Option<Tls>> = const { RefCell::new(None) }; }
static BUF: [u8; 8] = [0; 8];

unsafe fn args<const N: usize>(e: Env, i: Info) -> [Js; N] { unsafe { let mut a = [core::ptr::null_mut(); N]; let mut n = N; napi_get_cb_info(e, i, &mut n, a.as_mut_ptr(), core::ptr::null_mut(), core::ptr::null_mut()); a } }
unsafe fn undef(e: Env) -> Js { unsafe { let mut r = core::ptr::null_mut(); napi_get_undefined(e, &mut r); r } }
unsafe fn dbl(e: Env, v: f64) -> Js { unsafe { let mut r = core::ptr::null_mut(); napi_create_double(e, v, &mut r); r } }

/// armAll(isWorker, noopFn) -> ArrayBuffer: registers atexit (main only: it is process-wide), an env cleanup hook,
/// an unreferenced threadsafe function with a finalizer, a Rust thread-local with Drop on this JS thread and on a
/// parked Rust thread, and returns an external ArrayBuffer with a finalizer that JS keeps reachable until the end.
unsafe extern "C" fn m_arm(e: Env, i: Info) -> Js { unsafe {
    let [w, f] = args::<2>(e, i); let mut v = 0.0; napi_get_value_double(e, w, &mut v); let wk = v != 0.0;
    let tag: Ptr = if wk { 1 as Ptr } else { core::ptr::null_mut() };
    if !wk { atexit(on_atexit); }
    napi_add_env_cleanup_hook(e, on_env_cleanup, tag);
    // Per-env library state lives in instance data; its finalizer is where per-env native state would be released.
    napi_set_instance_data(e, 1 as Ptr, Some(on_instance_fin), tag);
    let mut name = core::ptr::null_mut(); napi_create_string_utf8(e, c"x".as_ptr(), 1, &mut name);
    let mut t = core::ptr::null_mut();
    napi_create_threadsafe_function(e, f, core::ptr::null_mut(), name, 0, 1, tag, Some(on_tsfn_fin), core::ptr::null_mut(), core::ptr::null_mut(), &mut t);
    napi_unref_threadsafe_function(e, t);
    TL.with(|c| *c.borrow_mut() = Some(Tls(by_env(wk, b"MARK tls-js-thread\n", b"MARK tls-js-thread-worker\n"))));
    std::thread::spawn(|| { TL.with(|c| *c.borrow_mut() = Some(Tls(b"MARK tls-rust-thread\n"))); loop { std::thread::park() } });
    let mut ab = core::ptr::null_mut();
    napi_create_external_arraybuffer(e, BUF.as_ptr() as Ptr, BUF.len(), Some(on_ab_fin), tag, &mut ab);
    ab
} }
unsafe extern "C" fn m_native_sigterm(e: Env, _i: Info) -> Js { unsafe { signal(15, on_native_sigterm as *const () as usize); undef(e) } }
/// Stands for a library's explicit shutdown entry point, called from a JS signal listener.
unsafe extern "C" fn m_shutdown(e: Env, _i: Info) -> Js { unsafe { mark(b"MARK shutdown-call\n"); undef(e) } }
/// Crash inside native code (null write), the way a Rust bug or bad pointer ends the process.
unsafe extern "C" fn m_segv(_e: Env, _i: Info) -> Js { unsafe { core::ptr::write_volatile(core::ptr::null_mut::<u8>(), 1); core::ptr::null_mut() } }
/// A Rust thread calls exit() 50 ms later while the JS thread is idle in its event loop: shows which hooks run when
/// the ending starts outside JS (a library calling std::process::exit on a fatal error does this).
unsafe extern "C" fn m_thread_exit(e: Env, _i: Info) -> Js { unsafe { std::thread::spawn(|| { std::thread::sleep(std::time::Duration::from_millis(50)); exit(7) }); undef(e) } }
/// Writes to a pipe whose read end is closed, on the JS thread: a dead reader (stdout piped to head) gives SIGPIPE
/// unless the runtime ignores it; returns write()'s result so JS can print -1 (EPIPE) if the process survives.
unsafe extern "C" fn m_sigpipe(e: Env, _i: Info) -> Js { unsafe { let mut fds = [0i32; 2]; pipe(fds.as_mut_ptr()); close(fds[0]); dbl(e, write(fds[1], b"x".as_ptr().cast(), 1) as f64) } }
/// Panic inside a napi function body: the panic reaches the extern "C" boundary, where Rust aborts the process.
unsafe extern "C" fn m_panic_here(_e: Env, _i: Info) -> Js { panic!("boom") }
/// Panic on a Rust worker thread that never crosses into JS: shows whether the process dies or only that thread.
unsafe extern "C" fn m_panic_thread(e: Env, _i: Info) -> Js { unsafe { std::thread::spawn(|| -> () { panic!("worker boom") }); undef(e) } }
/// throwFromThread(fn): a Rust thread calls a napi threadsafe function whose JS function throws, the way a completion
/// callback with a bug fails. call_js is null, so napi calls the function itself and the throw is uncaught.
unsafe extern "C" fn m_throw_from_thread(e: Env, i: Info) -> Js { unsafe {
    let [f] = args::<1>(e, i); let mut name = core::ptr::null_mut(); napi_create_string_utf8(e, c"t".as_ptr(), 1, &mut name);
    let mut t = core::ptr::null_mut();
    napi_create_threadsafe_function(e, f, core::ptr::null_mut(), name, 0, 1, core::ptr::null_mut(), None, core::ptr::null_mut(), core::ptr::null_mut(), &mut t);
    // Unreferenced so a process that outlives the throw can still end on its own: a referenced one holds it open.
    napi_unref_threadsafe_function(e, t);
    let t = t as usize; std::thread::spawn(move || { napi_call_threadsafe_function(t as Ptr, core::ptr::null_mut(), 0); }); undef(e)
} }
/// FFI: calls a threadsafe JSCallback once from a new Rust thread (Bun only), to see where a throw in it goes.
#[unsafe(no_mangle)] pub extern "C" fn call_from_thread(f: usize) { std::thread::spawn(move || { let f: extern "C" fn() = unsafe { core::mem::transmute(f) }; f() }); }
unsafe extern "C" fn m_dealloc_addr(e: Env, _i: Info) -> Js { unsafe { dbl(e, dealloc_mark as *const () as usize as f64) } }
unsafe extern "C" fn m_static_ptr(e: Env, _i: Info) -> Js { unsafe { dbl(e, BUF.as_ptr() as usize as f64) } }

#[unsafe(no_mangle)] pub unsafe extern "C" fn napi_register_module_v1(e: Env, exports: Js) -> Js { unsafe {
    let fns: [(&core::ffi::CStr, unsafe extern "C" fn(Env, Info) -> Js); 11] = [(c"panicHere", m_panic_here), (c"panicThread", m_panic_thread), (c"throwFromThread", m_throw_from_thread), (c"segv", m_segv), (c"threadExit", m_thread_exit), (c"sigpipe", m_sigpipe), (c"armAll", m_arm), (c"armNativeSigterm", m_native_sigterm), (c"shutdown", m_shutdown), (c"deallocAddr", m_dealloc_addr), (c"staticPtr", m_static_ptr)];
    for (n, f) in fns { let mut v = core::ptr::null_mut(); napi_create_function(e, n.as_ptr(), n.to_bytes().len(), f, core::ptr::null_mut(), &mut v); napi_set_named_property(e, exports, n.as_ptr(), v); }
    exports
} }

// ---- Layer-2/3 questions the guide left open (plain C ABI, for dlopen) ----
// A flush-only atexit beside live threads: a Rust thread keeps appending under LOG's lock while the process exits;
// the atexit handler reads LOG either by blocking on the lock (mode 0) or by try_lock (mode 1). With `start_holder`,
// a thread holds the lock for `ms` milliseconds at exit: a blocking flush then waits that long (or forever).
static LOG: std::sync::Mutex<Vec<u64>> = std::sync::Mutex::new(Vec::new());
static FLUSH_MODE: core::sync::atomic::AtomicU32 = core::sync::atomic::AtomicU32::new(0);
unsafe extern "C" { fn flock(fd: i32, op: i32) -> i32; }
extern "C" fn flush_at_exit() {
    let line = if FLUSH_MODE.load(core::sync::atomic::Ordering::Relaxed) == 0 {
        format!("MARK flush blocking len={}\n", LOG.lock().map_or(0, |l| l.len()))
    } else {
        match LOG.try_lock() { Ok(l) => format!("MARK flush try_lock len={}\n", l.len()), Err(_) => "MARK flush try_lock BUSY (skipped)\n".to_owned() }
    };
    mark(line.as_bytes());
}
#[unsafe(no_mangle)] pub extern "C" fn arm_flush(mode: u32) { FLUSH_MODE.store(mode, core::sync::atomic::Ordering::Relaxed); unsafe { atexit(flush_at_exit) }; }
#[unsafe(no_mangle)] pub extern "C" fn start_writer() { std::thread::spawn(|| { let mut i = 0u64; loop { LOG.lock().unwrap().push(i); i += 1; } }); }
#[unsafe(no_mangle)] pub extern "C" fn start_holder(ms: u32) { std::thread::spawn(move || { let _g = LOG.lock().unwrap(); mark(b"MARK holder has lock\n"); std::thread::sleep(std::time::Duration::from_millis(u64::from(ms))); }); }
// Layer 1: is an flock released when its holder is SIGKILLed? Returns 0 when the exclusive lock was taken, -1 when held.
#[unsafe(no_mangle)] pub unsafe extern "C" fn try_flock(path: *const core::ffi::c_char) -> i32 {
    use std::os::fd::IntoRawFd;
    let p = unsafe { core::ffi::CStr::from_ptr(path) }.to_string_lossy().into_owned();
    let Ok(f) = std::fs::OpenOptions::new().create(true).truncate(false).write(true).open(p) else { return -2 };
    let fd = f.into_raw_fd(); // kept open for the process's life: closing it would drop the lock
    unsafe { flock(fd, 2 | 4) } // LOCK_EX | LOCK_NB
}
