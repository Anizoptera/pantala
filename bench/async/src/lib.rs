// Async boundary probe: one persistent Rust worker thread; JS submits jobs through a cheap
// synchronous call and learns of completions through one of several routes.
#![allow(clippy::missing_safety_doc)]
use core::ffi::{c_char, c_void};
use std::sync::{Mutex, OnceLock, mpsc};
use std::sync::atomic::{AtomicI32, AtomicUsize, Ordering::*};

type Env = *mut c_void;
type Js = *mut c_void;
type Info = *mut c_void;
type Ptr = *mut c_void;
type CallJs = unsafe extern "C" fn(Env, Js, Ptr, Ptr);
type Execute = unsafe extern "C" fn(Env, Ptr);
type Complete = unsafe extern "C" fn(Env, i32, Ptr);
unsafe extern "C" {
    fn napi_get_cb_info(e: Env, i: Info, argc: *mut usize, argv: *mut Js, this: *mut Js, d: *mut Ptr) -> i32;
    fn napi_get_value_double(e: Env, v: Js, r: *mut f64) -> i32;
    fn napi_create_double(e: Env, d: f64, r: *mut Js) -> i32;
    fn napi_get_undefined(e: Env, r: *mut Js) -> i32;
    fn napi_create_promise(e: Env, d: *mut Ptr, p: *mut Js) -> i32;
    fn napi_resolve_deferred(e: Env, d: Ptr, v: Js) -> i32;
    fn napi_create_string_utf8(e: Env, s: *const c_char, n: usize, r: *mut Js) -> i32;
    fn napi_create_threadsafe_function(e: Env, f: Js, res: Js, name: Js, max_q: usize, threads: usize, fin_data: Ptr, fin: Ptr, ctx: Ptr, call: Option<CallJs>, r: *mut Ptr) -> i32;
    fn napi_call_threadsafe_function(t: Ptr, data: Ptr, blocking: i32) -> i32;
    fn napi_unref_threadsafe_function(e: Env, t: Ptr) -> i32;
    fn napi_ref_threadsafe_function(e: Env, t: Ptr) -> i32;
    fn napi_call_function(e: Env, recv: Js, f: Js, argc: usize, argv: *const Js, r: *mut Js) -> i32;
    fn napi_create_async_work(e: Env, res: Js, name: Js, exec: Execute, done: Complete, data: Ptr, r: *mut Ptr) -> i32;
    fn napi_queue_async_work(e: Env, w: Ptr) -> i32;
    fn napi_delete_async_work(e: Env, w: Ptr) -> i32;
    fn napi_get_typedarray_info(e: Env, v: Js, t: *mut i32, len: *mut usize, data: *mut Ptr, ab: *mut Js, off: *mut usize) -> i32;
    fn napi_create_function(e: Env, n: *const c_char, l: usize, cb: unsafe extern "C" fn(Env, Info) -> Js, d: Ptr, r: *mut Js) -> i32;
    fn napi_set_named_property(e: Env, o: Js, n: *const c_char, v: Js) -> i32;
    fn napi_create_object(e: Env, r: *mut Js) -> i32;
    fn napi_create_string_latin1(e: Env, s: *const u8, n: usize, r: *mut Js) -> i32;
    fn pipe(fds: *mut i32) -> i32;
    fn write(fd: i32, buf: *const c_void, n: usize) -> isize;
}

// Completion routes. 0: FFI threadsafe JSCallback per completion. 1: FFI threadsafe JSCallback doorbell.
// 2: napi threadsafe function resolving a promise per job. 3: napi threadsafe function doorbell.
// 4: pipe doorbell. 5: no doorbell (JS polls).
struct Job { route: u8, id: f64, x: f64, deferred: usize }
static TX: OnceLock<Mutex<mpsc::Sender<Job>>> = OnceLock::new();
static DONE: Mutex<Vec<f64>> = Mutex::new(Vec::new());
static CB: AtomicUsize = AtomicUsize::new(0);
static BELL: AtomicUsize = AtomicUsize::new(0);
static TSFN_PROMISE: AtomicUsize = AtomicUsize::new(0);
static TSFN_BELL: AtomicUsize = AtomicUsize::new(0);
static PIPE_W: AtomicI32 = AtomicI32::new(-1);

fn work(x: f64) -> f64 { x + 1.0 }
fn ring(route: u8) {
    match route {
        1 => { let f: extern "C" fn() = unsafe { core::mem::transmute(BELL.load(Acquire)) }; f() }
        3 => unsafe { napi_call_threadsafe_function(TSFN_BELL.load(Acquire) as Ptr, core::ptr::null_mut(), 0); },
        4 => unsafe { write(PIPE_W.load(Acquire), b"!".as_ptr().cast(), 1); },
        6 => ring_wait(),
        _ => {}
    }
}
fn worker(rx: mpsc::Receiver<Job>) { for j in rx { handle(j) } }
fn handle(j: Job) {
    {
        let r = work(j.x);
        match j.route {
            0 => { let f: extern "C" fn(f64, f64) = unsafe { core::mem::transmute(CB.load(Acquire)) }; f(j.id, r) }
            2 => unsafe { napi_call_threadsafe_function(TSFN_PROMISE.load(Acquire) as Ptr, Box::into_raw(Box::new((j.deferred, r))).cast(), 0); },
            _ => {
                // Ring only on the empty -> non-empty edge: one wake-up covers every completion queued before JS drains.
                let was_empty = { let mut d = DONE.lock().unwrap(); let e = d.is_empty(); d.push(j.id); d.push(r); e };
                if was_empty { ring(j.route) }
            }
        }
    }
}
fn send(j: Job) { TX.get_or_init(|| { let (tx, rx) = mpsc::channel(); std::thread::spawn(move || match (std::env::var_os("ASYNCX_SPIN"), std::env::var("ASYNCX_SPIN_US").ok().and_then(|v| v.parse().ok())) { (_, Some(us)) => spin_park_worker(rx, us), (Some(_), _) => spin_worker(rx), _ => worker(rx) }); Mutex::new(tx) }).lock().unwrap().send(j).unwrap(); }
fn drain_into(out: &mut [f64]) -> u32 {
    let mut d = DONE.lock().unwrap();
    let n = d.len().min(out.len() & !1);
    out[..n].copy_from_slice(&d[..n]);
    d.drain(..n);
    (n / 2) as u32
}

// Plain FFI surface (Bun dlopen).
#[unsafe(no_mangle)] pub extern "C" fn submit(route: u32, id: f64, x: f64) { send(Job { route: route as u8, id, x, deferred: 0 }) }
/// Many jobs in one call: `n` pairs (id, x) at `p`.
#[unsafe(no_mangle)] pub unsafe extern "C" fn submit_batch(route: u32, p: *const f64, n: u32) {
    let s = unsafe { core::slice::from_raw_parts(p, n as usize * 2) };
    for c in s.chunks_exact(2) { send(Job { route: route as u8, id: c[0], x: c[1], deferred: 0 }) }
}
#[unsafe(no_mangle)] pub unsafe extern "C" fn drain(p: *mut f64, cap_f64: u32) -> u32 { drain_into(unsafe { core::slice::from_raw_parts_mut(p, cap_f64 as usize) }) }
#[unsafe(no_mangle)] pub extern "C" fn set_cb(f: usize) { CB.store(f, Release) }
#[unsafe(no_mangle)] pub extern "C" fn set_bell(f: usize) { BELL.store(f, Release) }
#[unsafe(no_mangle)] pub extern "C" fn pipe_open() -> i32 { let mut fds = [0i32; 2]; unsafe { pipe(fds.as_mut_ptr()) }; PIPE_W.store(fds[1], Release); fds[0] }
/// Synchronous work, for the Worker route.
#[unsafe(no_mangle)] pub extern "C" fn work_sync(x: f64) -> f64 { work(x) }

// napi surface (Bun and Node).
unsafe fn args<const N: usize>(e: Env, i: Info) -> [Js; N] { let mut a = [core::ptr::null_mut(); N]; let mut n = N; unsafe { napi_get_cb_info(e, i, &mut n, a.as_mut_ptr(), core::ptr::null_mut(), core::ptr::null_mut()) }; a }
unsafe fn num(e: Env, v: Js) -> f64 { let mut d = 0.0; unsafe { napi_get_value_double(e, v, &mut d) }; d }
unsafe fn dbl(e: Env, d: f64) -> Js { let mut r = core::ptr::null_mut(); unsafe { napi_create_double(e, d, &mut r) }; r }
unsafe fn undef(e: Env) -> Js { let mut r = core::ptr::null_mut(); unsafe { napi_get_undefined(e, &mut r) }; r }
unsafe fn name(e: Env) -> Js { let mut r = core::ptr::null_mut(); unsafe { napi_create_string_utf8(e, c"asyncx".as_ptr(), 6, &mut r) }; r }

unsafe extern "C" fn call_resolve(e: Env, _f: Js, _c: Ptr, data: Ptr) {
    let b = unsafe { Box::from_raw(data.cast::<(usize, f64)>()) };
    unsafe { napi_resolve_deferred(e, b.0 as Ptr, result_value(e, b.1)) };
}
/// Result kind under test (env ASYNCX_RESULT): 0 number, 1 a 1 KB string, 2 an object {a, b, c}.
fn result_kind() -> u8 { static K: OnceLock<u8> = OnceLock::new(); *K.get_or_init(|| std::env::var("ASYNCX_RESULT").ok().and_then(|v| v.parse().ok()).unwrap_or(0)) }
/// 1 KB of ASCII, the string result every route returns.
pub static PAYLOAD: [u8; 1024] = [b'x'; 1024];
#[unsafe(no_mangle)] pub extern "C" fn payload_ptr() -> *const u8 { PAYLOAD.as_ptr() }
/// Builds the result as a JS value on the JS thread (napi routes): the value is made here, never copied again.
unsafe fn result_value(e: Env, r: f64) -> Js { unsafe {
    match result_kind() {
        1 => { let mut v = core::ptr::null_mut(); napi_create_string_latin1(e, PAYLOAD.as_ptr(), PAYLOAD.len(), &mut v); v }
        2 => { let mut o = core::ptr::null_mut(); napi_create_object(e, &mut o); for k in [c"a", c"b", c"c"] { napi_set_named_property(e, o, k.as_ptr(), dbl(e, r)); } o }
        _ => dbl(e, r),
    }
} }
unsafe extern "C" fn call_bell(e: Env, f: Js, _c: Ptr, _d: Ptr) {
    unsafe { napi_call_function(e, undef(e), f, 0, core::ptr::null(), core::ptr::null_mut()) };
}
/// init(bellFn): creates both threadsafe functions, unreferenced so they never hold the process open.
unsafe extern "C" fn m_init(e: Env, i: Info) -> Js { unsafe {
    let [bell] = args::<1>(e, i);
    let mut t = core::ptr::null_mut();
    napi_create_threadsafe_function(e, core::ptr::null_mut(), core::ptr::null_mut(), name(e), 0, 1, core::ptr::null_mut(), core::ptr::null_mut(), core::ptr::null_mut(), Some(call_resolve), &mut t);
    napi_unref_threadsafe_function(e, t); TSFN_PROMISE.store(t as usize, Release);
    let mut b = core::ptr::null_mut();
    napi_create_threadsafe_function(e, bell, core::ptr::null_mut(), name(e), 0, 1, core::ptr::null_mut(), core::ptr::null_mut(), core::ptr::null_mut(), Some(call_bell), &mut b);
    napi_unref_threadsafe_function(e, b); TSFN_BELL.store(b as usize, Release);
    undef(e)
} }
/// ref(flag): hold (1) or release (0) the process open while jobs are outstanding.
unsafe extern "C" fn m_ref(e: Env, i: Info) -> Js { unsafe {
    let [v] = args::<1>(e, i);
    for t in [TSFN_PROMISE.load(Acquire), TSFN_BELL.load(Acquire)] { if num(e, v) != 0.0 { napi_ref_threadsafe_function(e, t as Ptr); } else { napi_unref_threadsafe_function(e, t as Ptr); } }
    undef(e)
} }
unsafe extern "C" fn m_promise(e: Env, i: Info) -> Js { unsafe {
    let [x] = args::<1>(e, i);
    let (mut d, mut p) = (core::ptr::null_mut(), core::ptr::null_mut());
    napi_create_promise(e, &mut d, &mut p);
    send(Job { route: 2, id: 0.0, x: num(e, x), deferred: d as usize });
    p
} }
unsafe extern "C" fn m_submit(e: Env, i: Info) -> Js { unsafe {
    let [r, id, x] = args::<3>(e, i);
    send(Job { route: num(e, r) as u8, id: num(e, id), x: num(e, x), deferred: 0 });
    undef(e)
} }
unsafe extern "C" fn m_drain(e: Env, i: Info) -> Js { unsafe {
    let [ta] = args::<1>(e, i);
    let (mut t, mut len, mut data, mut ab, mut off) = (0, 0usize, core::ptr::null_mut(), core::ptr::null_mut(), 0usize);
    napi_get_typedarray_info(e, ta, &mut t, &mut len, &mut data, &mut ab, &mut off);
    dbl(e, f64::from(drain_into(core::slice::from_raw_parts_mut(data.cast::<f64>(), len))))
} }
struct WorkData { deferred: Ptr, x: f64, r: f64, work: Ptr }
unsafe extern "C" fn aw_exec(_e: Env, d: Ptr) { let w = unsafe { &mut *d.cast::<WorkData>() }; w.r = work(w.x); }
unsafe extern "C" fn aw_done(e: Env, _s: i32, d: Ptr) { unsafe {
    let w = Box::from_raw(d.cast::<WorkData>());
    napi_resolve_deferred(e, w.deferred, result_value(e, w.r));
    napi_delete_async_work(e, w.work);
} }
unsafe extern "C" fn m_async_work(e: Env, i: Info) -> Js { unsafe {
    let [x] = args::<1>(e, i);
    let (mut d, mut p) = (core::ptr::null_mut(), core::ptr::null_mut());
    napi_create_promise(e, &mut d, &mut p);
    let w = Box::into_raw(Box::new(WorkData { deferred: d, x: num(e, x), r: 0.0, work: core::ptr::null_mut() }));
    napi_create_async_work(e, core::ptr::null_mut(), name(e), aw_exec, aw_done, w.cast(), &mut (*w).work);
    napi_queue_async_work(e, (*w).work);
    p
} }
unsafe extern "C" fn m_pipe(e: Env, _i: Info) -> Js { unsafe { dbl(e, f64::from(pipe_open())) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn napi_register_module_v1(e: Env, exports: Js) -> Js { unsafe {
    let fns: [(&core::ffi::CStr, unsafe extern "C" fn(Env, Info) -> Js); 17] = [(c"cancel", m_cancel), (c"initStrings", m_init_str), (c"strings", m_strings), (c"bulk", m_bulk), (c"initBulk", m_init_bulk), (c"payloadView", m_payload_view), (c"slowPromise", m_slow_promise), (c"napiFromThread", m_napi_from_thread), (c"staticAddr", m_static_addr), (c"envAddr", m_env_addr), (c"init", m_init), (c"ref", m_ref), (c"promise", m_promise), (c"submit", m_submit), (c"drain", m_drain), (c"asyncWork", m_async_work), (c"pipe", m_pipe)];
    for (n, f) in fns { let mut v = core::ptr::null_mut(); napi_create_function(e, n.as_ptr(), n.to_bytes().len(), f, core::ptr::null_mut(), &mut v); napi_set_named_property(e, exports, n.as_ptr(), v); }
    exports
} }

// ---- Corner-case and floor probes ----
use std::sync::Condvar;
static WAIT: (Mutex<u64>, Condvar) = (Mutex::new(0), Condvar::new());
/// Route 6 doorbell: wakes a JS thread blocked in `wait_done`.
fn ring_wait() { let (m, c) = &WAIT; *m.lock().unwrap() += 1; c.notify_one(); }
/// Blocks the calling (Worker) thread until a completion is queued; returns the doorbell count.
#[unsafe(no_mangle)] pub extern "C" fn wait_done() -> f64 { let (m, c) = &WAIT; let mut g = m.lock().unwrap(); while *g == 0 { g = c.wait(g).unwrap(); } let n = *g; *g = 0; n as f64 }
/// Rust thread to Rust thread round trip through the same channel kind the worker uses (ns per trip).
#[unsafe(no_mangle)] pub extern "C" fn rust_pingpong(n: u32) -> f64 {
    let (tx, rx) = mpsc::channel::<u32>(); let (tx2, rx2) = mpsc::channel::<u32>();
    let h = std::thread::spawn(move || for v in rx { tx2.send(v).unwrap(); });
    let t = std::time::Instant::now(); for i in 0..n { tx.send(i).unwrap(); rx2.recv().unwrap(); } let ns = t.elapsed().as_nanos() as f64 / f64::from(n);
    drop(tx); h.join().unwrap(); ns
}
/// Calls a plain (not threadsafe) JS callback from a new Rust thread.
#[unsafe(no_mangle)] pub extern "C" fn call_from_thread(f: usize) { std::thread::spawn(move || { let f: extern "C" fn(f64, f64) = unsafe { core::mem::transmute(f) }; f(1.0, 2.0) }).join().ok(); }
/// Calls a JS callback on the calling thread n times.
#[unsafe(no_mangle)] pub extern "C" fn call_here(f: usize, n: u32) -> f64 { let f: extern "C" fn(f64, f64) -> f64 = unsafe { core::mem::transmute(f) }; (0..n).map(|i| f(f64::from(i), 0.0)).sum() }
static HELD: AtomicUsize = AtomicUsize::new(0);
static HELD_N: AtomicUsize = AtomicUsize::new(0);
/// Keeps a pointer to JS memory past the call.
#[unsafe(no_mangle)] pub extern "C" fn hold(p: usize, n: usize) { HELD.store(p, Release); HELD_N.store(n, Release); }
#[unsafe(no_mangle)] pub extern "C" fn read_held() -> f64 { let s = unsafe { core::slice::from_raw_parts(HELD.load(Acquire) as *const u8, HELD_N.load(Acquire)) }; s.iter().map(|&b| f64::from(b)).sum() }
#[unsafe(no_mangle)] pub extern "C" fn panic_now() -> f64 { panic!("probe") }
/// The same panic caught at the boundary.
#[unsafe(no_mangle)] pub extern "C" fn panic_caught() -> f64 { std::panic::catch_unwind(|| -> f64 { panic!("probe") }).unwrap_or(-1.0) }
/// Writes 1 into an i32 slot from another thread after `ms`, without any wake-up call.
#[unsafe(no_mangle)] pub extern "C" fn store_later(p: usize, ms: u32) { std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(u64::from(ms))); unsafe { (*(p as *const core::sync::atomic::AtomicI32)).store(1, SeqCst) } }); }
/// Address of a static, to tell whether two loads share one library instance.
#[unsafe(no_mangle)] pub extern "C" fn static_addr() -> f64 { (&raw const DONE) as usize as f64 }
static COUNTER: AtomicUsize = AtomicUsize::new(0);
#[unsafe(no_mangle)] pub extern "C" fn bump() -> f64 { COUNTER.fetch_add(1, SeqCst) as f64 + 1.0 }
/// Calls back into JS from a Rust thread for `ms`, as fast as it can (exit/terminate probes).
#[unsafe(no_mangle)] pub extern "C" fn flood(f: usize, ms: u32) { std::thread::spawn(move || { let f: extern "C" fn(f64, f64) = unsafe { core::mem::transmute(f) }; let t = std::time::Instant::now(); while t.elapsed().as_millis() < u128::from(ms) { f(0.0, 0.0) } }); }
/// Stoppable flood for the shutdown handshake: flood_until_stopped starts one thread calling f until flood_stop, which
/// sets the flag and JOINS the thread, so when flood_stop returns no Rust thread can still call f and JS may close() it.
static FLOOD_STOP: core::sync::atomic::AtomicBool = core::sync::atomic::AtomicBool::new(false);
static FLOOD_THREAD: Mutex<Option<std::thread::JoinHandle<()>>> = Mutex::new(None);
#[unsafe(no_mangle)] pub extern "C" fn flood_until_stopped(f: usize) {
    FLOOD_STOP.store(false, SeqCst);
    let h = std::thread::spawn(move || { let f: extern "C" fn(f64, f64) = unsafe { core::mem::transmute(f) }; while !FLOOD_STOP.load(SeqCst) { f(0.0, 0.0) } });
    *FLOOD_THREAD.lock().unwrap() = Some(h);
}
#[unsafe(no_mangle)] pub extern "C" fn flood_stop() { FLOOD_STOP.store(true, SeqCst); if let Some(h) = FLOOD_THREAD.lock().unwrap().take() { let _joined = h.join(); } }
/// Spinning worker: same job routes, but the worker never parks (env ASYNCX_SPIN=1 read at start).
fn spin_worker(rx: mpsc::Receiver<Job>) { loop { match rx.try_recv() { Ok(j) => handle(j), Err(mpsc::TryRecvError::Empty) => core::hint::spin_loop(), Err(_) => return } } }
static ENV: AtomicUsize = AtomicUsize::new(0);
/// Uses the napi env from a Rust thread that is not the JS thread.
unsafe extern "C" fn m_napi_from_thread(e: Env, _i: Info) -> Js { unsafe {
    ENV.store(e as usize, Release);
    let r = std::thread::spawn(|| { let mut v = core::ptr::null_mut(); let s = napi_create_double(ENV.load(Acquire) as Env, 1.0, &mut v); s }).join();
    dbl(e, match r { Ok(s) => f64::from(s), Err(_) => -1.0 })
} }
unsafe extern "C" fn m_static_addr(e: Env, _i: Info) -> Js { unsafe { dbl(e, static_addr()) } }
unsafe extern "C" fn m_env_addr(e: Env, _i: Info) -> Js { unsafe { dbl(e, e as usize as f64) } }
/// Spin-then-park worker: polls for `ASYNCX_SPIN_US` after each job, then blocks. Back-to-back traffic never
/// pays the park/unpark wake (about 4 µs here); an idle worker costs no CPU after the spin window.
fn spin_park_worker(rx: mpsc::Receiver<Job>, us: u64) {
    loop {
        let until = std::time::Instant::now() + std::time::Duration::from_micros(us);
        let j = loop { match rx.try_recv() { Ok(j) => break Some(j), Err(mpsc::TryRecvError::Disconnected) => return, Err(_) if std::time::Instant::now() < until => core::hint::spin_loop(), Err(_) => break None } };
        match j { Some(j) => handle(j), None => match rx.recv() { Ok(j) => handle(j), Err(_) => return } }
    }
}

// ---- Bulk route: one call in, one doorbell out, no per-job bookkeeping ----
static BULK_BELL: AtomicUsize = AtomicUsize::new(0);
#[unsafe(no_mangle)] pub extern "C" fn set_bulk_bell(f: usize) { BULK_BELL.store(f, Release) }
/// `refs`: napi references that keep both arrays alive while the worker uses their memory (napi route only).
struct Bulk { xs: usize, out: usize, n: usize, tag: f64, refs: Option<(usize, usize)> }
static BULK_TX: OnceLock<Mutex<mpsc::Sender<Bulk>>> = OnceLock::new();
/// Submits `n` inputs at `xs`; the worker writes every result into `out` (JS-owned, kept referenced by JS until the
/// doorbell) and rings once with `tag`. Uses the spin-then-park wait so back-to-back batches skip the thread wake.
#[unsafe(no_mangle)] pub extern "C" fn submit_bulk(xs: usize, out: usize, n: u32, tag: f64) {
    BULK_TX.get_or_init(|| { let (tx, rx) = mpsc::channel::<Bulk>(); std::thread::spawn(move || {
        loop {
            let until = std::time::Instant::now() + std::time::Duration::from_micros(50);
            let b = loop { match rx.try_recv() { Ok(b) => break Some(b), Err(mpsc::TryRecvError::Disconnected) => return, Err(_) if std::time::Instant::now() < until => core::hint::spin_loop(), Err(_) => break None } };
            let b = match b { Some(b) => b, None => match rx.recv() { Ok(b) => b, Err(_) => return } };
            // Test delay for real batches only: the empty start-up batch (tag < 0) must not sleep, or a drain that
            // awaits the first real batch measures two sleeps (a 300 ms delay read as 554 ms).
            if b.tag >= 0.0 && let Some(ms) = bulk_sleep_ms() { std::thread::sleep(std::time::Duration::from_millis(ms)) }
            let (xs, out) = unsafe { (core::slice::from_raw_parts(b.xs as *const f64, b.n), core::slice::from_raw_parts_mut(b.out as *mut f64, b.n)) };
            // Cancellation is checked every 1024 jobs so the atomic load is amortised over the batch. The delay before a
            // stop is up to 1024 jobs' work (not measured: in every run the flag was set before the first check), so scale
            // the interval to the job cost. `CANCEL` is one global flag that stops every batch; real code keeps one per batch.
            let mut done = 0usize;
            for (k, (o, &x)) in out.iter_mut().zip(xs).enumerate() { if k % 1024 == 0 && CANCEL.load(Relaxed) { break } *o = work(x); done = k + 1 }
            // tag < 0: the empty batch `bulk_tx` sends only to start this thread; it has no doorbell to ring.
            if b.tag < 0.0 { continue }
            match b.refs {
                None => { let f: extern "C" fn(f64) = unsafe { core::mem::transmute(BULK_BELL.load(Acquire)) }; f(b.tag) }
                Some(r) => unsafe { napi_call_threadsafe_function(TSFN_BULK.load(Acquire) as Ptr, Box::into_raw(Box::new((b.tag, r, done as f64))).cast(), 0); },
            }
        }
    }); Mutex::new(tx) }).lock().unwrap().send(Bulk { xs, out, n: n as usize, tag, refs: None }).unwrap();
}
fn bulk_tx() -> std::sync::MutexGuard<'static, mpsc::Sender<Bulk>> { if BULK_TX.get().is_none() { submit_bulk(0, 0, 0, -1.0) } BULK_TX.get().unwrap().lock().unwrap() }
/// A job that takes `ms` milliseconds, then completes through the threadsafe JSCallback (route 0 style).
#[unsafe(no_mangle)] pub extern "C" fn submit_slow(ms: u32) { std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(u64::from(ms))); let f: extern "C" fn(f64, f64) = unsafe { core::mem::transmute(CB.load(Acquire)) }; f(0.0, 1.0) }); }
unsafe extern "C" fn m_slow_promise(e: Env, i: Info) -> Js { unsafe {
    let [ms] = args::<1>(e, i);
    let (mut d, mut p) = (core::ptr::null_mut(), core::ptr::null_mut());
    napi_create_promise(e, &mut d, &mut p);
    let (d, ms) = (d as usize, num(e, ms) as u64);
    std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(ms)); napi_call_threadsafe_function(TSFN_PROMISE.load(Acquire) as Ptr, Box::into_raw(Box::new((d, 1.0f64))).cast(), 0); });
    p
} }
/// The 1 KB payload as an external ArrayBuffer (no copy), so Node's drain routes decode the same bytes Bun's do.
unsafe extern "C" fn m_payload_view(e: Env, _i: Info) -> Js { unsafe {
    unsafe extern "C" { fn napi_create_external_arraybuffer(e: Env, data: Ptr, n: usize, fin: Ptr, hint: Ptr, r: *mut Js) -> i32; }
    let mut r = core::ptr::null_mut(); napi_create_external_arraybuffer(e, PAYLOAD.as_ptr() as Ptr, PAYLOAD.len(), core::ptr::null_mut(), core::ptr::null_mut(), &mut r); r
} }

// ---- Bulk route over napi (Node, or Bun without bun:ffi) ----
static TSFN_BULK: AtomicUsize = AtomicUsize::new(0);
unsafe extern "C" { fn napi_create_reference(e: Env, v: Js, n: u32, r: *mut Ptr) -> i32; fn napi_delete_reference(e: Env, r: Ptr) -> i32; }
/// Runs on the JS thread: releases the arrays' references, then calls bell(tag, done). The worker has finished writing
/// by now, so the references are no longer needed; releasing them first lets `bell` hand the arrays to the next batch
/// or drop them. `done` is how many jobs ran before a cancel (all `n` otherwise).
unsafe extern "C" fn call_bulk(e: Env, f: Js, _c: Ptr, data: Ptr) { unsafe {
    let b = Box::from_raw(data.cast::<(f64, (usize, usize), f64)>());
    napi_delete_reference(e, (b.1).0 as Ptr); napi_delete_reference(e, (b.1).1 as Ptr);
    let a = [dbl(e, b.0), dbl(e, b.2)]; napi_call_function(e, undef(e), f, 2, a.as_ptr(), core::ptr::null_mut());
} }
/// init_bulk(bell): one threadsafe function serves every batch, so the per-job cost is only the work (measured 0.5–1.1 ns
/// per job against 150 ns for one promise per job; bulk drops all per-job JS bookkeeping, and which part of it costs
/// most was not isolated).
/// The function stays referenced, which holds the process open forever (`bulkn.ts` ends with `process.exit`); real code
/// refs it when the outstanding count goes 0 → 1 and unrefs it at 0 (`napi_ref_threadsafe_function`/`unref`).
unsafe extern "C" fn m_init_bulk(e: Env, i: Info) -> Js { unsafe {
    let [bell] = args::<1>(e, i); let mut t = core::ptr::null_mut();
    napi_create_threadsafe_function(e, bell, core::ptr::null_mut(), name(e), 0, 1, core::ptr::null_mut(), core::ptr::null_mut(), core::ptr::null_mut(), Some(call_bulk), &mut t);
    TSFN_BULK.store(t as usize, Release); undef(e)
} }
/// bulk(xs: Float64Array, out: Float64Array, tag): both arrays referenced until the completion releases them.
/// Why references: the worker reads and writes the arrays' memory after this call returns; without a reference, JS
/// dropping them lets GC free that memory while Rust still writes it (a held buffer read other data after GC: use
/// after free, no error). A reference does not stop JS from transferring or rewriting them; JS must not before bell.
unsafe extern "C" fn m_bulk(e: Env, i: Info) -> Js { unsafe {
    let [xs, out, tag] = args::<3>(e, i);
    let info = |v: Js| { let (mut t, mut len, mut d, mut ab, mut off) = (0, 0usize, core::ptr::null_mut(), core::ptr::null_mut(), 0usize); napi_get_typedarray_info(e, v, &mut t, &mut len, &mut d, &mut ab, &mut off); (d as usize, len) };
    let ((px, n), (po, _)) = (info(xs), info(out));
    let (mut r1, mut r2) = (core::ptr::null_mut(), core::ptr::null_mut()); napi_create_reference(e, xs, 1, &mut r1); napi_create_reference(e, out, 1, &mut r2);
    bulk_tx().send(Bulk { xs: px, out: po, n, tag: num(e, tag), refs: Some((r1 as usize, r2 as usize)) }).unwrap();
    undef(e)
} }

static CANCEL: core::sync::atomic::AtomicBool = core::sync::atomic::AtomicBool::new(false);
fn bulk_sleep_ms() -> Option<u64> { static V: OnceLock<Option<u64>> = OnceLock::new(); *V.get_or_init(|| std::env::var("ASYNCX_BULK_SLEEP_MS").ok().and_then(|v| v.parse().ok())) }
unsafe extern "C" fn m_cancel(e: Env, i: Info) -> Js { unsafe { let [v] = args::<1>(e, i); CANCEL.store(num(e, v) != 0.0, Relaxed); undef(e) } }

// ---- String results in bulk ----
// (a) bytes: Rust writes n strings back to back into a JS-owned Uint8Array and their end offsets into a Uint32Array;
//     JS decodes only the strings it reads. (b) built: the completion builds a JS array of n strings with napi.
static TSFN_STR: AtomicUsize = AtomicUsize::new(0);
static STR_TX: OnceLock<Mutex<mpsc::Sender<(usize, usize, usize, f64, bool)>>> = OnceLock::new();
unsafe extern "C" fn call_str(e: Env, f: Js, _c: Ptr, data: Ptr) { unsafe {
    let b = Box::from_raw(data.cast::<(f64, usize, bool)>());
    let mut argv = [dbl(e, b.0), core::ptr::null_mut()];
    if b.2 { let mut arr = core::ptr::null_mut(); napi_create_array_with_length(e, b.1, &mut arr);
        for k in 0..b.1 { let mut s = core::ptr::null_mut(); napi_create_string_latin1(e, PAYLOAD.as_ptr(), PAYLOAD.len(), &mut s); napi_set_element(e, arr, k as u32, s); }
        argv[1] = arr; } else { argv[1] = undef(e); }
    napi_call_function(e, undef(e), f, 2, argv.as_ptr(), core::ptr::null_mut());
} }
unsafe extern "C" { fn napi_create_array_with_length(e: Env, n: usize, r: *mut Js) -> i32; fn napi_set_element(e: Env, a: Js, i: u32, v: Js) -> i32; }
unsafe extern "C" fn m_init_str(e: Env, i: Info) -> Js { unsafe {
    let [bell] = args::<1>(e, i); let mut t = core::ptr::null_mut();
    napi_create_threadsafe_function(e, bell, core::ptr::null_mut(), name(e), 0, 1, core::ptr::null_mut(), core::ptr::null_mut(), core::ptr::null_mut(), Some(call_str), &mut t);
    TSFN_STR.store(t as usize, Release);
    STR_TX.get_or_init(|| { let (tx, rx) = mpsc::channel::<(usize, usize, usize, f64, bool)>(); std::thread::spawn(move || for (bytes, offs, n, tag, built) in rx {
        if !built { let (b, o) = (core::slice::from_raw_parts_mut(bytes as *mut u8, n * PAYLOAD.len()), core::slice::from_raw_parts_mut(offs as *mut u32, n));
            for k in 0..n { b[k * PAYLOAD.len()..(k + 1) * PAYLOAD.len()].copy_from_slice(&PAYLOAD); o[k] = ((k + 1) * PAYLOAD.len()) as u32; } }
        napi_call_threadsafe_function(TSFN_STR.load(Acquire) as Ptr, Box::into_raw(Box::new((tag, n, built))).cast(), 0);
    }); Mutex::new(tx) });
    undef(e)
} }
/// strings(n, bytes: Uint8Array | null, offsets: Uint32Array | null, tag): null arrays select the napi-built array.
/// The caller keeps the arrays referenced until bell(tag, …): this probe holds no napi references on them.
unsafe extern "C" fn m_strings(e: Env, i: Info) -> Js { unsafe {
    let [n, bytes, offs, tag] = args::<4>(e, i);
    let ptr_of = |v: Js| { let (mut t, mut len, mut d, mut ab, mut off) = (0, 0usize, core::ptr::null_mut(), core::ptr::null_mut(), 0usize); if napi_get_typedarray_info(e, v, &mut t, &mut len, &mut d, &mut ab, &mut off) == 0 { d as usize } else { 0 } };
    let (pb, po) = (ptr_of(bytes), ptr_of(offs));
    STR_TX.get().unwrap().lock().unwrap().send((pb, po, num(e, n) as usize, num(e, tag), pb == 0)).unwrap();
    undef(e)
} }
