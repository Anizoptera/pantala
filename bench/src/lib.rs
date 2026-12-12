#![allow(clippy::missing_safety_doc, non_camel_case_types)]
// Throwaway benchmark: every route that moves a JS value into Rust or a Rust value into JS,
// over Bun FFI (dlopen, cc() shim) and a napi module. Each "in" route ends in the same
// serde_json::Value and returns the same checksum; each "out" route starts from the same Value.
use core::ffi::{c_char, c_void};
use serde_json::{Map, Number, Value};
use std::cell::RefCell;

type Env = *mut c_void;
type Js = *mut c_void;
type Info = *mut c_void;
unsafe extern "C" {
    fn napi_typeof(e: Env, v: Js, r: *mut i32) -> i32;
    fn napi_get_value_double(e: Env, v: Js, r: *mut f64) -> i32;
    fn napi_get_value_bool(e: Env, v: Js, r: *mut bool) -> i32;
    fn napi_get_value_string_utf8(e: Env, v: Js, b: *mut u8, n: usize, r: *mut usize) -> i32;
    fn napi_is_array(e: Env, v: Js, r: *mut bool) -> i32;
    fn napi_get_array_length(e: Env, v: Js, r: *mut u32) -> i32;
    fn napi_get_element(e: Env, v: Js, i: u32, r: *mut Js) -> i32;
    fn napi_get_property_names(e: Env, v: Js, r: *mut Js) -> i32;
    fn napi_get_property(e: Env, o: Js, k: Js, r: *mut Js) -> i32;
    fn napi_get_null(e: Env, r: *mut Js) -> i32;
    fn napi_get_boolean(e: Env, b: bool, r: *mut Js) -> i32;
    fn napi_create_double(e: Env, d: f64, r: *mut Js) -> i32;
    fn napi_create_string_utf8(e: Env, s: *const u8, n: usize, r: *mut Js) -> i32;
    fn napi_create_array_with_length(e: Env, n: usize, r: *mut Js) -> i32;
    fn napi_set_element(e: Env, a: Js, i: u32, v: Js) -> i32;
    fn napi_create_object(e: Env, r: *mut Js) -> i32;
    fn napi_set_property(e: Env, o: Js, k: Js, v: Js) -> i32;
    fn napi_get_cb_info(e: Env, i: Info, argc: *mut usize, argv: *mut Js, this: *mut Js, d: *mut *mut c_void) -> i32;
    fn napi_create_function(e: Env, n: *const c_char, l: usize, cb: unsafe extern "C" fn(Env, Info) -> Js, d: *mut c_void, r: *mut Js) -> i32;
    fn napi_set_named_property(e: Env, o: Js, n: *const c_char, v: Js) -> i32;
    fn napi_get_value_string_utf16(e: Env, v: Js, b: *mut u16, n: usize, r: *mut usize) -> i32;
    fn napi_create_string_latin1(e: Env, s: *const u8, n: usize, r: *mut Js) -> i32;
    fn napi_create_string_utf16(e: Env, s: *const u16, n: usize, r: *mut Js) -> i32;
    fn napi_get_typedarray_info(e: Env, v: Js, t: *mut i32, len: *mut usize, data: *mut *mut c_void, ab: *mut Js, off: *mut usize) -> i32;
    fn napi_create_buffer_copy(e: Env, n: usize, data: *const c_void, out: *mut *mut c_void, r: *mut Js) -> i32;
    fn napi_create_external_arraybuffer(e: Env, data: *mut c_void, n: usize, fin: Option<unsafe extern "C" fn(Env, *mut c_void, *mut c_void)>, hint: *mut c_void, r: *mut Js) -> i32;
}

thread_local! {
    static PAYLOADS: RefCell<Vec<Value>> = const { RefCell::new(Vec::new()) };
    static OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn checksum(v: &Value) -> f64 {
    match v {
        Value::Null => 1.0,
        Value::Bool(b) => 1.0 + f64::from(u8::from(*b)),
        Value::Number(n) => 1.0 + n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => 1.0 + s.len() as f64,
        Value::Array(a) => 1.0 + a.iter().map(checksum).sum::<f64>(),
        Value::Object(o) => 1.0 + o.iter().map(|(k, v)| k.len() as f64 + checksum(v)).sum::<f64>(),
    }
}
fn num(d: f64) -> Value { Number::from_f64(d).map_or(Value::Null, Value::Number) }

// ---- napi walk: JS value -> Value ----
unsafe fn js_string(e: Env, v: Js) -> String {
    let mut n = 0usize;
    unsafe { napi_get_value_string_utf8(e, v, core::ptr::null_mut(), 0, &mut n) };
    let mut b = vec![0u8; n + 1];
    unsafe { napi_get_value_string_utf8(e, v, b.as_mut_ptr(), n + 1, &mut n) };
    b.truncate(n);
    unsafe { String::from_utf8_unchecked(b) }
}
unsafe fn from_js(e: Env, v: Js) -> Value {
    let mut t = 0;
    unsafe { napi_typeof(e, v, &mut t) };
    match t {
        2 => { let mut b = false; unsafe { napi_get_value_bool(e, v, &mut b) }; Value::Bool(b) }
        3 => { let mut d = 0.0; unsafe { napi_get_value_double(e, v, &mut d) }; num(d) }
        4 => Value::String(unsafe { js_string(e, v) }),
        6 => {
            let mut is = false;
            unsafe { napi_is_array(e, v, &mut is) };
            if is {
                let mut n = 0u32;
                unsafe { napi_get_array_length(e, v, &mut n) };
                let mut a = Vec::with_capacity(n as usize);
                for i in 0..n { let mut x = core::ptr::null_mut(); unsafe { napi_get_element(e, v, i, &mut x) }; a.push(unsafe { from_js(e, x) }); }
                Value::Array(a)
            } else {
                let mut keys = core::ptr::null_mut();
                unsafe { napi_get_property_names(e, v, &mut keys) };
                let mut n = 0u32;
                unsafe { napi_get_array_length(e, keys, &mut n) };
                let mut m = Map::with_capacity(n as usize);
                for i in 0..n {
                    let mut k = core::ptr::null_mut();
                    let mut x = core::ptr::null_mut();
                    unsafe { napi_get_element(e, keys, i, &mut k); napi_get_property(e, v, k, &mut x) };
                    m.insert(unsafe { js_string(e, k) }, unsafe { from_js(e, x) });
                }
                Value::Object(m)
            }
        }
        _ => Value::Null,
    }
}
// ---- napi build: Value -> JS value ----
unsafe fn to_js(e: Env, v: &Value) -> Js {
    let mut r = core::ptr::null_mut();
    match v {
        Value::Null => unsafe { napi_get_null(e, &mut r); },
        Value::Bool(b) => unsafe { napi_get_boolean(e, *b, &mut r); },
        Value::Number(n) => unsafe { napi_create_double(e, n.as_f64().unwrap_or(0.0), &mut r); },
        Value::String(s) => unsafe { napi_create_string_utf8(e, s.as_ptr(), s.len(), &mut r); },
        Value::Array(a) => unsafe {
            napi_create_array_with_length(e, a.len(), &mut r);
            for (i, x) in a.iter().enumerate() { napi_set_element(e, r, i as u32, to_js(e, x)); }
        },
        Value::Object(o) => unsafe {
            napi_create_object(e, &mut r);
            for (k, x) in o { let mut key = core::ptr::null_mut(); napi_create_string_utf8(e, k.as_ptr(), k.len(), &mut key); napi_set_property(e, r, key, to_js(e, x)); }
        },
    }
    r
}

// ---- tagged binary format: 0 null 1 false 2 true 3 f64 4 str(u32 len) 5 arr(u32 n) 6 obj(u32 n, then u32 klen key, value) ----
fn bin_write(v: &Value, o: &mut Vec<u8>) {
    match v {
        Value::Null => o.push(0),
        Value::Bool(b) => o.push(if *b { 2 } else { 1 }),
        Value::Number(n) => { o.push(3); o.extend_from_slice(&n.as_f64().unwrap_or(0.0).to_le_bytes()); }
        Value::String(s) => { o.push(4); o.extend_from_slice(&(s.len() as u32).to_le_bytes()); o.extend_from_slice(s.as_bytes()); }
        Value::Array(a) => { o.push(5); o.extend_from_slice(&(a.len() as u32).to_le_bytes()); for x in a { bin_write(x, o); } }
        Value::Object(m) => { o.push(6); o.extend_from_slice(&(m.len() as u32).to_le_bytes()); for (k, x) in m { o.extend_from_slice(&(k.len() as u32).to_le_bytes()); o.extend_from_slice(k.as_bytes()); bin_write(x, o); } }
    }
}
fn u32_at(b: &[u8], p: &mut usize) -> usize { let v = u32::from_le_bytes(b[*p..*p + 4].try_into().unwrap()) as usize; *p += 4; v }
fn str_at(b: &[u8], p: &mut usize) -> String { let n = u32_at(b, p); let s = String::from_utf8(b[*p..*p + n].to_vec()).unwrap(); *p += n; s }
fn bin_read(b: &[u8], p: &mut usize) -> Value {
    let t = b[*p]; *p += 1;
    match t {
        0 => Value::Null, 1 => Value::Bool(false), 2 => Value::Bool(true),
        3 => { let d = f64::from_le_bytes(b[*p..*p + 8].try_into().unwrap()); *p += 8; num(d) }
        4 => Value::String(str_at(b, p)),
        5 => { let n = u32_at(b, p); Value::Array((0..n).map(|_| bin_read(b, p)).collect()) }
        _ => { let n = u32_at(b, p); let mut m = Map::with_capacity(n); for _ in 0..n { let k = str_at(b, p); let v = bin_read(b, p); m.insert(k, v); } Value::Object(m) }
    }
}

fn slice<'a>(p: *const u8, n: usize) -> &'a [u8] { unsafe { core::slice::from_raw_parts(p, n) } }
fn with_payload<R>(id: u32, f: impl FnOnce(&Value) -> R) -> R { PAYLOADS.with(|p| f(&p.borrow()[id as usize])) }

// ---- plain FFI (dlopen) exports ----
#[unsafe(no_mangle)] pub extern "C" fn set_payload(p: *const u8, n: usize) -> u32 {
    let v: Value = serde_json::from_slice(slice(p, n)).unwrap();
    PAYLOADS.with(|ps| { ps.borrow_mut().push(v); (ps.borrow().len() - 1) as u32 })
}
#[unsafe(no_mangle)] pub extern "C" fn in_json(p: *const u8, n: usize) -> f64 { checksum(&serde_json::from_slice(slice(p, n)).unwrap()) }
#[unsafe(no_mangle)] pub extern "C" fn in_cstr(p: *const c_char) -> f64 { let s = unsafe { core::ffi::CStr::from_ptr(p) }; checksum(&serde_json::from_slice(s.to_bytes()).unwrap()) }
#[unsafe(no_mangle)] pub extern "C" fn in_bin(p: *const u8, n: usize) -> f64 { let mut i = 0; checksum(&bin_read(slice(p, n), &mut i)) }
#[unsafe(no_mangle)] pub extern "C" fn out_json_into(id: u32, p: *mut u8, cap: usize) -> i64 {
    let mut dst = unsafe { core::slice::from_raw_parts_mut(p, cap) };
    let total = dst.len();
    with_payload(id, |v| match serde_json::to_writer(&mut dst, v) { Ok(()) => (total - dst.len()) as i64, Err(_) => -1 })
}
#[unsafe(no_mangle)] pub extern "C" fn out_bin_into(id: u32, p: *mut u8, cap: usize) -> i64 {
    OUT.with(|o| { let mut o = o.borrow_mut(); o.clear(); with_payload(id, |v| bin_write(v, &mut o)); if o.len() > cap { return -1; } unsafe { core::ptr::copy_nonoverlapping(o.as_ptr(), p, o.len()) }; o.len() as i64 })
}
/// Serialises into a Rust-owned buffer and returns its address; `out_len` gives the length.
#[unsafe(no_mangle)] pub extern "C" fn out_json_owned(id: u32) -> *const u8 {
    OUT.with(|o| { let mut o = o.borrow_mut(); o.clear(); with_payload(id, |v| serde_json::to_writer(&mut *o, v).unwrap()); o.push(0); o.as_ptr() })
}
#[unsafe(no_mangle)] pub extern "C" fn out_len() -> u32 { OUT.with(|o| o.borrow().len() as u32 - 1) }

// ---- cc() shim targets: env pointer handed through by the shim ----
#[unsafe(no_mangle)] pub unsafe extern "C" fn rs_in_walk(e: Env, v: Js) -> f64 { checksum(&unsafe { from_js(e, v) }) }
#[unsafe(no_mangle)] pub unsafe extern "C" fn rs_out_build(e: Env, id: u32) -> Js { with_payload(id, |v| unsafe { to_js(e, v) }) }

// ---- napi module ----
unsafe fn args(e: Env, i: Info) -> [Js; 1] { let mut a = [core::ptr::null_mut(); 1]; let mut n = 1usize; unsafe { napi_get_cb_info(e, i, &mut n, a.as_mut_ptr(), core::ptr::null_mut(), core::ptr::null_mut()) }; a }
unsafe fn dbl(e: Env, d: f64) -> Js { let mut r = core::ptr::null_mut(); unsafe { napi_create_double(e, d, &mut r) }; r }
unsafe extern "C" fn m_in_walk(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); dbl(e, checksum(&from_js(e, v))) } }
unsafe extern "C" fn m_in_json(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); let s = js_string(e, v); dbl(e, checksum(&serde_json::from_str(&s).unwrap())) } }
unsafe extern "C" fn m_out_build(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); let mut d = 0.0; napi_get_value_double(e, v, &mut d); with_payload(d as u32, |p| to_js(e, p)) } }
unsafe extern "C" fn m_out_json(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); let mut d = 0.0; napi_get_value_double(e, v, &mut d); let s = with_payload(d as u32, |p| serde_json::to_string(p).unwrap()); let mut r = core::ptr::null_mut(); napi_create_string_utf8(e, s.as_ptr(), s.len(), &mut r); r } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn napi_register_module_v1(e: Env, exports: Js) -> Js {
    let fns: &[(&core::ffi::CStr, unsafe extern "C" fn(Env, Info) -> Js)] = &[(c"in_walk", m_in_walk), (c"in_json", m_in_json), (c"out_build", m_out_build), (c"out_json", m_out_json), (c"s_in_utf8", m_s_in_utf8), (c"s_in_utf16", m_s_in_utf16), (c"s_out_utf8", m_s_out_utf8), (c"s_out_latin1", m_s_out_latin1), (c"s_out_utf16", m_s_out_utf16), (c"b_in", m_b_in), (c"b_out_copy", m_b_out_copy), (c"b_out_external", m_b_out_external), (c"nop", m_nop), (c"sum_args", m_sum_args), (c"kind", m_kind), (c"null_out", m_null_out), (c"undef_out", m_undef_out), (c"big_in", m_big_in), (c"big_out", m_big_out), (c"date_in", m_date_in), (c"date_out", m_date_out), (c"arr_sum", m_arr_sum), (c"arr_sum_has", m_arr_sum_has), (c"ta_kind", m_ta_kind), (c"big_words_in", m_big_words_in), (c"big_words_out", m_big_words_out)];
    for &(name, f) in fns { let mut fv = core::ptr::null_mut(); unsafe { napi_create_function(e, name.as_ptr(), name.to_bytes().len(), f, core::ptr::null_mut(), &mut fv); napi_set_named_property(e, exports, name.as_ptr(), fv) }; }
    exports
}

// ---- typed arrays: raw f64 memory, no per-element conversion ----
thread_local! { static F64S: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) }; }
#[unsafe(no_mangle)] pub extern "C" fn in_f64s(p: *const f64, bytes: usize) -> f64 {
    let s = unsafe { core::slice::from_raw_parts(p, bytes / 8) };
    1.0 + s.iter().map(|x| 1.0 + x).sum::<f64>()
}
/// Exposes the payload's numbers as a Rust-owned f64 slice; `f64s_len` gives the count.
#[unsafe(no_mangle)] pub extern "C" fn out_f64s(id: u32) -> *const f64 {
    F64S.with(|f| { let mut f = f.borrow_mut(); f.clear(); with_payload(id, |v| f.extend(v.as_array().unwrap().iter().map(|x| x.as_f64().unwrap()))); f.as_ptr() })
}
#[unsafe(no_mangle)] pub extern "C" fn f64s_len() -> u32 { F64S.with(|f| f.borrow().len() as u32) }

// ---- JSCallback: Rust walks the value and calls JS once per event ----
// kinds: 0 null 1 bool(num) 2 number 3 string(ptr,len) 4 array start(num = len) 5 object start(num = len) 6 key(ptr,len)
type Cb = extern "C" fn(u32, f64, *const u8, usize);
fn events(v: &Value, cb: Cb) {
    match v {
        Value::Null => cb(0, 0.0, core::ptr::null(), 0),
        Value::Bool(b) => cb(1, f64::from(u8::from(*b)), core::ptr::null(), 0),
        Value::Number(n) => cb(2, n.as_f64().unwrap_or(0.0), core::ptr::null(), 0),
        Value::String(s) => cb(3, 0.0, s.as_ptr(), s.len()),
        Value::Array(a) => { cb(4, a.len() as f64, core::ptr::null(), 0); for x in a { events(x, cb); } }
        Value::Object(o) => { cb(5, o.len() as f64, core::ptr::null(), 0); for (k, x) in o { cb(6, 0.0, k.as_ptr(), k.len()); events(x, cb); } }
    }
}
#[unsafe(no_mangle)] pub extern "C" fn out_events(id: u32, cb: Cb) { with_payload(id, |v| events(v, cb)); }

// ---- fixed-shape object as a C struct in a shared buffer ----
#[repr(C)]
pub struct Opts { max_depth: f64, max_errors: f64, max_buffer: f64, max_scalar: f64, allow_comments: u8, repair_broken: u8, null_prototype: u8, fail_fast: u8 }
fn opts_sum(o: &Opts) -> f64 { o.max_depth + o.max_errors + o.max_buffer + o.max_scalar + f64::from(o.allow_comments + o.repair_broken + o.null_prototype + o.fail_fast) }
#[unsafe(no_mangle)] pub extern "C" fn in_struct(p: *const Opts) -> f64 { opts_sum(unsafe { &*p }) }
#[unsafe(no_mangle)] pub extern "C" fn in_json_opts(p: *const u8, n: usize) -> f64 {
    let v: Value = serde_json::from_slice(slice(p, n)).unwrap();
    let f = |k: &str| v[k].as_f64().unwrap_or(0.0); let b = |k: &str| f64::from(u8::from(v[k].as_bool().unwrap_or(false)));
    f("maxDepth") + f("maxErrors") + f("maxBuffer") + f("maxScalar") + b("allowComments") + b("repairBroken") + b("nullPrototype") + b("failFast")
}
#[unsafe(no_mangle)] pub extern "C" fn out_struct(p: *mut Opts) { unsafe { *p = Opts { max_depth: 64.0, max_errors: 100.0, max_buffer: 1e6, max_scalar: 4096.0, allow_comments: 1, repair_broken: 0, null_prototype: 1, fail_fast: 0 } } }
#[unsafe(no_mangle)] pub extern "C" fn out_json_opts() -> *const u8 { c"{\"maxDepth\":64,\"maxErrors\":100,\"maxBuffer\":1000000,\"maxScalar\":4096,\"allowComments\":true,\"repairBroken\":false,\"nullPrototype\":true,\"failFast\":false}".as_ptr().cast() }

// ================= matrix: scalars, strings, bytes, records, fidelity =================
// Scalars straight through the C ABI: no wrapping at all.
#[unsafe(no_mangle)] pub extern "C" fn add_i32(a: i32, b: i32) -> i32 { a.wrapping_add(b) }
#[unsafe(no_mangle)] pub extern "C" fn add_f64(a: f64, b: f64) -> f64 { a + b }
#[unsafe(no_mangle)] pub extern "C" fn not_bool(a: bool) -> bool { !a }
#[unsafe(no_mangle)] pub extern "C" fn inc_i64(a: i64) -> i64 { a + 1 }

// Strings: every route ends in the same byte sum so Rust really reads the content.
thread_local! { static STR: RefCell<String> = const { RefCell::new(String::new()) }; static BYTES: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) }; }
fn byte_sum(b: &[u8]) -> f64 { b.iter().map(|&x| u64::from(x)).sum::<u64>() as f64 }
#[unsafe(no_mangle)] pub extern "C" fn s_set(p: *const u8, n: usize) { STR.with(|s| *s.borrow_mut() = String::from_utf8(slice(p, n).to_vec()).unwrap()); }
#[unsafe(no_mangle)] pub extern "C" fn s_in_buf(p: *const u8, n: usize) -> f64 { byte_sum(slice(p, n)) }
#[unsafe(no_mangle)] pub extern "C" fn s_in_cstr(p: *const c_char) -> f64 { byte_sum(unsafe { core::ffi::CStr::from_ptr(p) }.to_bytes()) }
/// NUL-terminated copy of the stored string; `returns: "cstring"` clones it into JS.
#[unsafe(no_mangle)] pub extern "C" fn s_out_cstr() -> *const u8 { OUT.with(|o| { let mut o = o.borrow_mut(); o.clear(); STR.with(|s| o.extend_from_slice(s.borrow().as_bytes())); o.push(0); o.as_ptr() }) }
#[unsafe(no_mangle)] pub extern "C" fn s_ptr() -> *const u8 { STR.with(|s| s.borrow().as_ptr()) }
#[unsafe(no_mangle)] pub extern "C" fn s_len() -> u32 { STR.with(|s| s.borrow().len() as u32) }
unsafe extern "C" fn m_s_in_utf8(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); dbl(e, byte_sum(js_string(e, v).as_bytes())) } }
unsafe extern "C" fn m_s_in_utf16(e: Env, i: Info) -> Js { unsafe {
    let [v] = args(e, i); let mut n = 0usize; napi_get_value_string_utf16(e, v, core::ptr::null_mut(), 0, &mut n);
    let mut b = vec![0u16; n + 1]; napi_get_value_string_utf16(e, v, b.as_mut_ptr(), n + 1, &mut n); b.truncate(n);
    dbl(e, b.iter().map(|&x| u64::from(x)).sum::<u64>() as f64) } }
unsafe extern "C" fn m_s_out_utf8(e: Env, _i: Info) -> Js { STR.with(|s| { let s = s.borrow(); let mut r = core::ptr::null_mut(); unsafe { napi_create_string_utf8(e, s.as_ptr(), s.len(), &mut r) }; r }) }
/// Latin-1 is only valid for ASCII text here; the harness calls it on ASCII payloads only.
unsafe extern "C" fn m_s_out_latin1(e: Env, _i: Info) -> Js { STR.with(|s| { let s = s.borrow(); let mut r = core::ptr::null_mut(); unsafe { napi_create_string_latin1(e, s.as_ptr(), s.len(), &mut r) }; r }) }
unsafe extern "C" fn m_s_out_utf16(e: Env, _i: Info) -> Js { STR.with(|s| { let u: Vec<u16> = s.borrow().encode_utf16().collect(); let mut r = core::ptr::null_mut(); unsafe { napi_create_string_utf16(e, u.as_ptr(), u.len(), &mut r) }; r }) }

// Bytes.
#[unsafe(no_mangle)] pub extern "C" fn b_set(p: *const u8, n: usize) { BYTES.with(|b| *b.borrow_mut() = slice(p, n).to_vec()); }
#[unsafe(no_mangle)] pub extern "C" fn b_in(p: *const u8, n: usize) -> f64 { byte_sum(slice(p, n)) }
#[unsafe(no_mangle)] pub extern "C" fn b_ptr() -> *const u8 { BYTES.with(|b| b.borrow().as_ptr()) }
#[unsafe(no_mangle)] pub extern "C" fn b_len() -> u32 { BYTES.with(|b| b.borrow().len() as u32) }
unsafe extern "C" fn m_b_in(e: Env, i: Info) -> Js { unsafe {
    let [v] = args(e, i); let (mut t, mut n, mut d, mut ab, mut off) = (0, 0usize, core::ptr::null_mut(), core::ptr::null_mut(), 0usize);
    napi_get_typedarray_info(e, v, &mut t, &mut n, &mut d, &mut ab, &mut off); dbl(e, byte_sum(core::slice::from_raw_parts(d as *const u8, n))) } }
unsafe extern "C" fn m_b_out_copy(e: Env, _i: Info) -> Js { BYTES.with(|b| { let b = b.borrow(); let (mut r, mut o) = (core::ptr::null_mut(), core::ptr::null_mut()); unsafe { napi_create_buffer_copy(e, b.len(), b.as_ptr().cast(), &mut o, &mut r) }; r }) }
/// Zero-copy: JS gets an ArrayBuffer over Rust memory. Valid only while BYTES is not replaced.
unsafe extern "C" fn m_b_out_external(e: Env, _i: Info) -> Js { BYTES.with(|b| { let mut b = b.borrow_mut(); let mut r = core::ptr::null_mut(); unsafe { napi_create_external_arraybuffer(e, b.as_mut_ptr().cast(), b.len(), None, core::ptr::null_mut(), &mut r) }; r }) }
unsafe extern "C" fn m_nop(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); v } }

// Fixed-shape records { id: f64, score: f64, ok: u8 } as an array of structs (24 bytes each with padding) or as columns.
#[repr(C)] pub struct Rec { id: f64, score: f64, ok: u8 }
#[unsafe(no_mangle)] pub extern "C" fn rec_in_aos(p: *const Rec, n: usize) -> f64 { unsafe { core::slice::from_raw_parts(p, n) }.iter().map(|r| r.id + r.score + f64::from(r.ok)).sum() }
#[unsafe(no_mangle)] pub extern "C" fn rec_in_soa(id: *const f64, score: *const f64, ok: *const u8, n: usize) -> f64 {
    let (a, b, c) = unsafe { (core::slice::from_raw_parts(id, n), core::slice::from_raw_parts(score, n), core::slice::from_raw_parts(ok, n)) };
    (0..n).map(|i| a[i] + b[i] + f64::from(c[i])).sum() }
#[unsafe(no_mangle)] pub extern "C" fn rec_out_aos(p: *mut Rec, n: usize) { let s = unsafe { core::slice::from_raw_parts_mut(p, n) }; for (i, r) in s.iter_mut().enumerate() { *r = Rec { id: i as f64, score: i as f64 * 1.5 + 0.25, ok: u8::from(i % 2 == 0) }; } }
#[unsafe(no_mangle)] pub extern "C" fn rec_in_json(p: *const u8, n: usize) -> f64 {
    let v: Value = serde_json::from_slice(slice(p, n)).unwrap();
    v.as_array().unwrap().iter().map(|r| r["id"].as_f64().unwrap() + r["score"].as_f64().unwrap() + f64::from(u8::from(r["ok"].as_bool().unwrap()))).sum() }

/// 1 when serde_json accepts the text, 0 when it refuses it (no panic across the FFI boundary).
#[unsafe(no_mangle)] pub extern "C" fn json_ok(p: *const u8, n: usize) -> i32 { i32::from(serde_json::from_slice::<Value>(slice(p, n)).is_ok()) }

// ---- napi per-type reads and builds, and argument count ----
// Why: the FFI side has per-type figures; these give the napi side the same, so the guide can say
// which value kinds are worth a napi function (those FFI cannot carry: null, Date, BigInt of any size).
unsafe extern "C" {
    fn napi_get_undefined(e: Env, r: *mut Js) -> i32;
    fn napi_get_value_bigint_int64(e: Env, v: Js, r: *mut i64, lossless: *mut bool) -> i32;
    fn napi_create_bigint_int64(e: Env, v: i64, r: *mut Js) -> i32;
    fn napi_get_date_value(e: Env, v: Js, r: *mut f64) -> i32;
    fn napi_create_date(e: Env, t: f64, r: *mut Js) -> i32;
    fn napi_has_element(e: Env, v: Js, i: u32, r: *mut bool) -> i32;
}
/// Sums up to 16 number arguments; JS passes 1..16 to time napi_get_cb_info plus one read each.
unsafe extern "C" fn m_sum_args(e: Env, i: Info) -> Js { unsafe {
    let mut a = [core::ptr::null_mut(); 16]; let mut n = 16usize;
    napi_get_cb_info(e, i, &mut n, a.as_mut_ptr(), core::ptr::null_mut(), core::ptr::null_mut());
    let mut t = 0.0; for v in &a[..n] { let mut d = 0.0; napi_get_value_double(e, *v, &mut d); t += d; } dbl(e, t)
} }
/// napi_typeof of the argument (0 undefined, 1 null, ... 9 bigint): the cost of telling null from undefined.
unsafe extern "C" fn m_kind(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); let mut t = 0; napi_typeof(e, v, &mut t); dbl(e, f64::from(t)) } }
unsafe extern "C" fn m_null_out(e: Env, _i: Info) -> Js { unsafe { let mut r = core::ptr::null_mut(); napi_get_null(e, &mut r); r } }
unsafe extern "C" fn m_undef_out(e: Env, _i: Info) -> Js { unsafe { let mut r = core::ptr::null_mut(); napi_get_undefined(e, &mut r); r } }
/// Reads a BigInt as i64 and returns it plus one as a BigInt.
unsafe extern "C" fn m_big_in(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); let (mut x, mut ok) = (0i64, false); napi_get_value_bigint_int64(e, v, &mut x, &mut ok); dbl(e, x as f64) } }
unsafe extern "C" fn m_big_out(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); let mut d = 0.0; napi_get_value_double(e, v, &mut d); let mut r = core::ptr::null_mut(); napi_create_bigint_int64(e, d as i64, &mut r); r } }
unsafe extern "C" fn m_date_in(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); let mut t = 0.0; napi_get_date_value(e, v, &mut t); dbl(e, t) } }
unsafe extern "C" fn m_date_out(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); let mut d = 0.0; napi_get_value_double(e, v, &mut d); let mut r = core::ptr::null_mut(); napi_create_date(e, d, &mut r); r } }
/// Sums a JS array of numbers element by element; a hole reads as undefined, so its double read fails and adds 0.
unsafe extern "C" fn m_arr_sum(e: Env, i: Info) -> Js { unsafe {
    let [v] = args(e, i); let mut n = 0u32; napi_get_array_length(e, v, &mut n); let mut t = 0.0;
    for k in 0..n { let mut x = core::ptr::null_mut(); napi_get_element(e, v, k, &mut x); let mut d = 0.0; if napi_get_value_double(e, x, &mut d) == 0 { t += d; } } dbl(e, t)
} }
/// Same, but asks napi_has_element first, the only way napi tells a hole from a stored undefined.
unsafe extern "C" fn m_arr_sum_has(e: Env, i: Info) -> Js { unsafe {
    let [v] = args(e, i); let mut n = 0u32; napi_get_array_length(e, v, &mut n); let mut t = 0.0;
    for k in 0..n { let mut h = false; napi_has_element(e, v, k, &mut h); if !h { continue; } let mut x = core::ptr::null_mut(); napi_get_element(e, v, k, &mut x); let mut d = 0.0; if napi_get_value_double(e, x, &mut d) == 0 { t += d; } } dbl(e, t)
} }
/// Typed-array kind and byte sum through napi_get_typedarray_info (BigInt64Array is kind 9).
unsafe extern "C" fn m_ta_kind(e: Env, i: Info) -> Js { unsafe {
    let [v] = args(e, i); let (mut t, mut len, mut data, mut off) = (0, 0usize, core::ptr::null_mut(), 0usize);
    napi_get_typedarray_info(e, v, &mut t, &mut len, &mut data, core::ptr::null_mut(), &mut off);
    let s = core::slice::from_raw_parts(data.cast::<i64>(), len); dbl(e, f64::from(t) * 1e6 + s.iter().sum::<i64>() as f64)
} }

// ---- BigInt wider than 64 bits: napi words, against a hex string over FFI ----
unsafe extern "C" {
    fn napi_get_value_bigint_words(e: Env, v: Js, sign: *mut i32, count: *mut usize, words: *mut u64) -> i32;
    fn napi_create_bigint_words(e: Env, sign: i32, count: usize, words: *const u64, r: *mut Js) -> i32;
}
/// Reads up to 4 words; returns the low word, so 2^100 + 5 gives 5.
unsafe extern "C" fn m_big_words_in(e: Env, i: Info) -> Js { unsafe { let [v] = args(e, i); let (mut sign, mut n, mut w) = (0, 4usize, [0u64; 4]); napi_get_value_bigint_words(e, v, &mut sign, &mut n, w.as_mut_ptr()); dbl(e, w[0] as f64) } }
/// Builds 2^100 + 5 from two words.
unsafe extern "C" fn m_big_words_out(e: Env, _i: Info) -> Js { unsafe { let w = [5u64, 1u64 << 36]; let mut r = core::ptr::null_mut(); napi_create_bigint_words(e, 0, 2, w.as_ptr(), &mut r); r } }
/// FFI alternative: the BigInt as hex text; returns the low 64 bits.
#[unsafe(no_mangle)] pub unsafe extern "C" fn big_hex_in(s: *const c_char) -> f64 { let t = unsafe { core::ffi::CStr::from_ptr(s) }.to_str().unwrap_or("0"); (u128::from_str_radix(t, 16).unwrap_or(0) as u64) as f64 }
