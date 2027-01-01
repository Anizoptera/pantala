//! The library as a Node-API addon, for a Node.js without FFI and for one whose FFI is still an
//! experiment. The same file serves both, so nobody writes a forwarding function or builds twice.
//!
//! The functions of Node-API are looked up while the library loads as an addon. A host that has none
//! never comes here, so there is nothing to link.

use std::{
    cell::RefCell,
    collections::HashMap,
    ffi::{CStr, c_char, c_int, c_void},
    ptr::{null, null_mut},
    sync::OnceLock,
};

use super::{
    loaded, names_code, port,
    wire::{CALL_BITS, CLOSE_PORT, CONNECT, LISTEN},
};

type Env = *mut c_void;
type Value = *mut c_void;
type CallInfo = *mut c_void;
type Kept = *mut c_void;
type Ringing = *mut c_void;
type Finalizer = unsafe extern "C" fn(Env, *mut c_void, *mut c_void);
type Status = c_int;
type Function = unsafe extern "C" fn(Env, CallInfo) -> Value;
/// The one signature of every exported module.
type Entry = unsafe extern "C" fn(u32, *const u8, u32, *mut u8, u32) -> f64;

const OK: Status = 0;
/// The number Node-API gives a `Uint8Array`.
const BYTES: c_int = 1;
/// A function that no other thread may call any more.
const CLOSING: Status = 16;
/// Drop what still waits to be called.
const ABORT: c_int = 1;

macro_rules! host {
    ($($name:ident: fn($($argument:ty),*);)*) => {
        #[allow(clippy::struct_field_names)] // Node-API calls them so.
        struct Host { $($name: unsafe extern "C" fn($($argument),*) -> Status,)* }

        impl Host {
            fn find() -> Option<Self> {
                Some(Self { $($name: {
                    let name = concat!(stringify!($name), "\0");
                    let name = CStr::from_bytes_with_nul(name.as_bytes()).ok()?;
                    let found = loaded::of_program(name)?;
                    // SAFETY: Node-API never changes the type of a function it has published.
                    unsafe { std::mem::transmute::<*mut c_void, unsafe extern "C" fn($($argument),*) -> Status>(found) }
                },)* })
            }
        }
    };
}

host! {
    napi_call_function: fn(Env, Value, Value, usize, *const Value, *mut Value);
    napi_close_handle_scope: fn(Env, *mut c_void);
    napi_create_double: fn(Env, f64, *mut Value);
    napi_create_function: fn(Env, *const c_char, usize, Function, *mut c_void, *mut Value);
    napi_create_reference: fn(Env, Value, u32, *mut Kept);
    napi_create_string_utf8: fn(Env, *const c_char, usize, *mut Value);
    napi_create_threadsafe_function: fn(Env, Value, Value, Value, usize, usize, *mut c_void, Option<Finalizer>, *mut c_void, *mut c_void, *mut Ringing);
    napi_call_threadsafe_function: fn(Ringing, *mut c_void, c_int);
    napi_create_uint32: fn(Env, u32, *mut Value);
    napi_delete_reference: fn(Env, Kept);
    napi_get_and_clear_last_exception: fn(Env, *mut Value);
    napi_get_cb_info: fn(Env, CallInfo, *mut usize, *mut Value, *mut Value, *mut *mut c_void);
    napi_get_reference_value: fn(Env, Kept, *mut Value);
    napi_get_typedarray_info: fn(Env, Value, *mut c_int, *mut usize, *mut *mut c_void, *mut Value, *mut usize);
    napi_get_value_double: fn(Env, Value, *mut f64);
    napi_get_value_string_utf8: fn(Env, Value, *mut c_char, usize, *mut usize);
    napi_get_undefined: fn(Env, *mut Value);
    napi_get_value_uint32: fn(Env, Value, *mut u32);
    napi_open_handle_scope: fn(Env, *mut *mut c_void);
    napi_ref_threadsafe_function: fn(Env, Ringing);
    napi_release_threadsafe_function: fn(Ringing, c_int);
    napi_unref_threadsafe_function: fn(Env, Ringing);
    napi_set_named_property: fn(Env, Value, *const c_char, Value);
}

// The function of each port of this thread that runs a function of its caller. Node takes them back by
// itself when the thread ends.
thread_local!(static LENT: RefCell<HashMap<u32, (Env, Kept)>> = RefCell::default());

fn host() -> Option<&'static Host> {
    static HOST: OnceLock<Option<Host>> = OnceLock::new();
    HOST.get_or_init(Host::find).as_ref()
}

/// Node.js looks for this name in every addon it loads, once for each of its threads.
///
/// # Safety
/// Only a host with Node-API may call it.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn napi_register_module_v1(env: Env, exports: Value) -> Value {
    if let Some(host) = host() {
        // SAFETY: Node passes its live environment and the exports of this module.
        unsafe {
            if let Some(open) = function(host, env, module, null_mut()) {
                (host.napi_set_named_property)(env, exports, c"pantala".as_ptr(), open);
            }
        }
    }
    exports
}

/// # Safety
/// `env` must be live, and `data` whatever `run` expects.
unsafe fn function(host: &Host, env: Env, run: Function, data: *mut c_void) -> Option<Value> {
    let mut made = null_mut();
    // SAFETY: a function without a name needs no text. The host writes one value.
    let status = unsafe { (host.napi_create_function)(env, null(), 0, run, data, &raw mut made) };
    (status == OK).then_some(made)
}

/// The arguments of a call and the address its function was made with. A missing argument is
/// `undefined`, which every conversion below refuses.
///
/// # Safety
/// Both must be what Node passed to the running function.
unsafe fn given<const COUNT: usize>(
    host: &Host,
    env: Env,
    info: CallInfo,
) -> Option<([Value; COUNT], *mut c_void)> {
    let (mut count, mut values, mut data) = (COUNT, [null_mut(); COUNT], null_mut());
    // SAFETY: there is room for `count` values.
    let status = unsafe {
        (host.napi_get_cb_info)(
            env,
            info,
            &raw mut count,
            values.as_mut_ptr(),
            null_mut(),
            &raw mut data,
        )
    };
    (status == OK).then_some((values, data))
}

/// Calls a function that takes its arguments in registers. Going through memory took twice as long as
/// many of them run.
unsafe extern "C" fn call_numbers<const COUNT: usize>(env: Env, info: CallInfo) -> Value {
    let Some(host) = host() else {
        return null_mut();
    };
    let run = || {
        // SAFETY: Node called this function with them.
        let (values, entry) = unsafe { given::<COUNT>(host, env, info) }?;
        let mut numbers = [0.0; COUNT];
        for (number, value) in numbers.iter_mut().zip(values) {
            // SAFETY: the host writes one number, or refuses what is none.
            if unsafe { (host.napi_get_value_double)(env, value, number) } != OK {
                return None;
            }
        }
        // SAFETY: `module` found this address under the name of a function with so many arguments.
        unsafe { in_registers(entry, &numbers) }
    };
    let answer = run().unwrap_or(f64::NAN);
    let mut value = null_mut();
    // SAFETY: the host writes one value.
    unsafe { (host.napi_create_double)(env, answer, &raw mut value) };
    value
}

/// # Safety
/// `entry` must be the address of a C function that takes as many floats as there are numbers.
unsafe fn in_registers(entry: *mut c_void, numbers: &[f64]) -> Option<f64> {
    macro_rules! call {
        ($($number:ident: $float:ty),*) => {
            // SAFETY: promised by the caller.
            Some(unsafe {
                std::mem::transmute::<*mut c_void, extern "C" fn($($float),*) -> f64>(entry)
            }($(*$number),*))
        };
    }
    match numbers {
        [a] => call!(a: f64),
        [a, b] => call!(a: f64, b: f64),
        [a, b, c] => call!(a: f64, b: f64, c: f64),
        [a, b, c, d] => call!(a: f64, b: f64, c: f64, d: f64),
        _ => None,
    }
}

/// Takes the C symbol of a module and gives the function that calls it, or `undefined`. With a second
/// argument it is the symbol of a function that takes so many numbers.
unsafe extern "C" fn module(env: Env, info: CallInfo) -> Value {
    let found = || {
        let host = host()?;
        // Rust limits no name, but a longer one belongs to no module worth calling.
        let (mut name, mut length) = ([0_u8; 1024], 0);
        // SAFETY: Node called this function with them.
        let ([symbol, count], _) = unsafe { given::<2>(host, env, info) }?;
        let mut numbers = 0;
        // Without a count Node refuses and leaves the zero, and Deno says it is well and writes one.
        // SAFETY: the host writes at most one number.
        unsafe { (host.napi_get_value_uint32)(env, count, &raw mut numbers) };
        let run: Function = match numbers {
            0 => call,
            1 => call_numbers::<1>,
            2 => call_numbers::<2>,
            3 => call_numbers::<3>,
            4 => call_numbers::<4>,
            // JavaScript passes more through memory.
            _ => return None,
        };
        // SAFETY: the host writes at most this many bytes and a zero.
        let status = unsafe {
            (host.napi_get_value_string_utf8)(
                env,
                symbol,
                name.as_mut_ptr().cast(),
                name.len(),
                &raw mut length,
            )
        };
        let name = CStr::from_bytes_until_nul(&name).ok()?;
        // Nothing else in this library has the type of an entry.
        if status != OK || !name.to_bytes().starts_with(b"pantala_") {
            return None;
        }
        let entry = loaded::of_library(name)?;
        // SAFETY: `env` is live, and `entry` stays valid while this library is loaded.
        unsafe { function(host, env, run, entry) }
    };
    found().unwrap_or(null_mut())
}

/// Passes a call on with the memory of its two arrays. `NaN` means that nothing ran.
unsafe extern "C" fn call(env: Env, info: CallInfo) -> Value {
    let Some(host) = host() else {
        return null_mut();
    };
    // SAFETY: Node called this function with them, and `module` made it with the address of an entry.
    let answer = unsafe { enter(host, env, info) }.unwrap_or(f64::NAN);
    let mut value = null_mut();
    // SAFETY: the host writes one value.
    unsafe { (host.napi_create_double)(env, answer, &raw mut value) };
    value
}

/// Keeps the function that runs every other one of the caller, for as long as the port is open.
///
/// # Safety
/// `env` must be live and `lent` an argument of the running call.
unsafe fn connect(host: &Host, env: Env, id: u32, lent: Value) -> Option<()> {
    let port = port::find(id)?;
    let mut kept = null_mut();
    // SAFETY: the host refuses what is no object.
    let status = unsafe { (host.napi_create_reference)(env, lent, 1, &raw mut kept) };
    if status != OK {
        return None;
    }
    LENT.with_borrow_mut(|all| all.insert(id, (env, kept)));
    port.connect_addon(id);
    Some(())
}

/// A function of the caller that any thread can have called on its own. Node-API ends it with the
/// thread it belongs to, and counts who may still use it.
pub(super) struct Listener {
    host: &'static Host,
    function: Ringing,
}

// SAFETY: Node-API made it for other threads.
unsafe impl Send for Listener {}

impl Listener {
    /// Returns whether it can ring again.
    pub(super) fn ring(&self) -> bool {
        // SAFETY: it lives as long as this value. Nothing goes with the call, and a queue without a
        // limit never blocks.
        unsafe {
            (self.host.napi_call_threadsafe_function)(self.function, null_mut(), 0) != CLOSING
        }
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        // SAFETY: this was its only user. Where the thread already ends, the host refuses.
        unsafe { (self.host.napi_release_threadsafe_function)(self.function, ABORT) };
    }
}

/// Runs on the listening thread before the host frees the function.
unsafe extern "C" fn stop_listening(_: Env, id: *mut c_void, _: *mut c_void) {
    if let Some(port) = port::find(id.addr() as u32) {
        port.stop_listening();
    }
}

/// Listens with `lent`, or says whether the one that listens keeps the program alive.
///
/// # Safety
/// `env` must be live and `lent` an argument of the running call.
unsafe fn listen(host: &'static Host, env: Env, id: u32, busy: bool, lent: Value) -> Option<()> {
    let port = port::find(id)?;
    let known = port.with_listener(|listener| {
        let keep = if busy {
            host.napi_ref_threadsafe_function
        } else {
            host.napi_unref_threadsafe_function
        };
        // SAFETY: `env` is the one it was made in, because a port belongs to one thread.
        unsafe { keep(env, listener.function) }
    });
    if known.is_some() {
        return Some(());
    }
    let (mut name, mut function) = (null_mut(), null_mut());
    // SAFETY: the host writes both and refuses what is no function. The number stands for an address
    // that nobody follows.
    let status = unsafe {
        let label = c"pantala";
        (host.napi_create_string_utf8)(env, label.as_ptr(), label.count_bytes(), &raw mut name);
        (host.napi_create_threadsafe_function)(
            env,
            lent,
            null_mut(),
            name,
            0,
            1,
            std::ptr::without_provenance_mut(id as usize),
            Some(stop_listening),
            null_mut(),
            null_mut(),
            &raw mut function,
        )
    };
    if status != OK {
        return None;
    }
    if !busy {
        // SAFETY: just made here.
        unsafe { (host.napi_unref_threadsafe_function)(env, function) };
    }
    port.listen(Listener { host, function });
    Some(())
}

/// Runs a function of the caller now. It leaves its answer through a call of its own, and without one
/// Rust takes it as failed.
pub(super) fn invoke(id: u32, slot: u32, length: u32) {
    let (Some(host), Some((env, kept))) = (host(), LENT.with_borrow(|all| all.get(&id).copied()))
    else {
        return;
    };
    let (mut scope, mut function, mut this, mut thrown) =
        (null_mut(), null_mut(), null_mut(), null_mut());
    let mut given = [null_mut(); 2];
    // SAFETY: only this thread knows the port, and it is inside a call from JavaScript, so `env` is
    // live. The scope frees what a thousand callbacks of one call would pile up.
    unsafe {
        if (host.napi_open_handle_scope)(env, &raw mut scope) != OK {
            return;
        }
        if (host.napi_get_reference_value)(env, kept, &raw mut function) == OK
            && (host.napi_get_undefined)(env, &raw mut this) == OK
            && (host.napi_create_uint32)(env, slot, &raw mut given[0]) == OK
            && (host.napi_create_uint32)(env, length, &raw mut given[1]) == OK
            && (host.napi_call_function)(env, this, function, 2, given.as_ptr(), null_mut()) != OK
        {
            // Left alone it would be thrown when Rust returns, over an answer that may be good.
            (host.napi_get_and_clear_last_exception)(env, &raw mut thrown);
        }
        (host.napi_close_handle_scope)(env, scope);
    }
}

/// # Safety
/// As for `call`.
unsafe fn enter(host: &'static Host, env: Env, info: CallInfo) -> Option<f64> {
    // SAFETY: passed on.
    let ([call, request, length, reply, capacity, lent], entry) =
        unsafe { given::<6>(host, env, info) }?;
    let number = |value: Value| {
        let mut number = 0;
        // SAFETY: the host writes one number, or refuses what is none.
        let status = unsafe { (host.napi_get_value_uint32)(env, value, &raw mut number) };
        (status == OK).then_some(number)
    };
    let bytes = |value: Value| {
        let (mut kind, mut length, mut data) = (0, 0, null_mut());
        // SAFETY: the host writes these three and leaves out what is null.
        let status = unsafe {
            (host.napi_get_typedarray_info)(
                env,
                value,
                &raw mut kind,
                &raw mut length,
                &raw mut data,
                null_mut(),
                null_mut(),
            )
        };
        let data = data.cast::<u8>();
        // An empty array may have no address, and Rust wants one for every slice.
        let data = if data.is_null() {
            std::ptr::dangling_mut()
        } else {
            data
        };
        (status == OK && kind == BYTES).then_some((data, length))
    };
    let (call, length, capacity) = (number(call)?, number(length)?, number(capacity)?);
    let (id, operation) = (call >> CALL_BITS, call & ((1 << CALL_BITS) - 1));
    if operation == CONNECT {
        // SAFETY: both belong to the running call.
        return unsafe { connect(host, env, id, lent) }.map(|()| 0.0);
    }
    if operation == LISTEN {
        // SAFETY: as above.
        return unsafe { listen(host, env, id, length == 1, lent) }.map(|()| 0.0);
    }
    let ((request, given), (reply, room)) = (bytes(request)?, bytes(reply)?);
    if given < length as usize || room < capacity as usize {
        return None;
    }
    // SAFETY: the array holds this many bytes, and nobody changes them before the call returns.
    let sent = unsafe { std::slice::from_raw_parts(request, length as usize) };
    if names_code(call, sent) {
        return None;
    }
    // SAFETY: `module` found this address under the name of an entry. Both arrays are at least as long
    // as it is told, and JavaScript cannot collect them while they are arguments of a running call.
    let answer = unsafe {
        let entry = std::mem::transmute::<*mut c_void, Entry>(entry);
        entry(call, request, length, reply, capacity)
    };
    if operation == CLOSE_PORT
        && let Some((env, kept)) = LENT.with_borrow_mut(|all| all.remove(&id))
    {
        // SAFETY: it was made in this environment, and nobody can reach it any more.
        unsafe { (host.napi_delete_reference)(env, kept) };
    }
    Some(answer)
}
