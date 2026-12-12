//! Real documents out: Rust holds one parsed JSON document (`serde_json::Value`, document key order) and JS needs the
//! same value as plain JS objects and arrays. Inputs are real-world files (simdjson's example set: deep, wide, many
//! distinct keys, number-heavy, string-heavy, non-ASCII), so every route meets shapes nobody chose for it.
//! Routes: JSON serialised from the tree per call (the producer holds a tree); JSON text the producer already holds;
//! a generic tape (`tape_out`); napi building the value directly (`build`).
use core::ffi::{c_char, c_void};
use serde_json::Value;
use std::cell::RefCell;
use std::collections::HashMap;

struct Doc { text_z: String, value: Value }
static DOC: std::sync::OnceLock<Doc> = std::sync::OnceLock::new();
fn doc() -> &'static Doc { DOC.get().expect("load first") }

/// Reads and parses the file once per process; no timed call repeats this. Returns the text length in bytes.
#[unsafe(no_mangle)] pub unsafe extern "C" fn load(path: *const c_char) -> u32 {
    let p = unsafe { core::ffi::CStr::from_ptr(path) }.to_str().unwrap();
    let text = std::fs::read_to_string(p).unwrap();
    let value: Value = serde_json::from_str(&text).unwrap();
    let n = text.len() as u32;
    let _ = DOC.set(Doc { text_z: text + "\0", value });
    n
}

// ---- JSON ----
thread_local! { static OUT: RefCell<String> = RefCell::new(String::new()); }
/// The producer holds a tree: serialise it per call into a reused buffer (NUL-terminated; JSON escapes NUL in strings).
#[unsafe(no_mangle)] pub extern "C" fn json_tree() -> *const c_char {
    OUT.with(|o| { let mut o = o.borrow_mut(); o.clear(); serde_json::to_writer(unsafe { o.as_mut_vec() }, &doc().value).unwrap(); o.push('\0'); o.as_ptr() as *const c_char })
}
/// The producer already holds the JSON text: hand it over as is.
#[unsafe(no_mangle)] pub extern "C" fn json_text() -> *const c_char { doc().text_z.as_ptr() as *const c_char }

// ---- Generic tape ----
// ops (u32, so counts and key indices have no width limit): ops[0] = the root value. A value is a tag: 0 = f64 (next
// in `f`), 1 = string (next end offset in `voffs`, UTF-16 units into the value text), 2 = object (count, then per
// member a key index and its value), 3 = array (count, then values), 4 = true, 5 = false, 6 = null. Key names go to
// their own text (`kbytes`/`koffs`, each distinct key once per call, numbered in first-seen order), so JS can decode
// them before it walks. `meta` receives [key count, key text bytes, value text bytes].
// Numbers cross as f64, as JSON.parse would read them (u64 above 2^53 rounds the same way).
fn units(s: &[u8]) -> u32 { s.iter().map(|&b| ((b & 0xC0) != 0x80) as u32 + (b >= 0xF0) as u32).sum() }
struct Tape<'a> {
    ops: *mut u32, o: usize, f: *mut f64, fi: usize,
    vb: *mut u8, vw: usize, vu: u32, voffs: *mut u32, vi: usize,
    kb: *mut u8, kw: usize, ku: u32, koffs: *mut u32, keys: HashMap<&'a str, u32>,
}
impl<'a> Tape<'a> {
    unsafe fn op(&mut self, x: u32) { unsafe { *self.ops.add(self.o) = x; } self.o += 1; }
    unsafe fn key(&mut self, k: &'a str) -> u32 {
        if let Some(&i) = self.keys.get(k) { return i; }
        let i = self.keys.len() as u32; let s = k.as_bytes();
        unsafe { core::ptr::copy_nonoverlapping(s.as_ptr(), self.kb.add(self.kw), s.len()); }
        self.kw += s.len(); self.ku += units(s); unsafe { *self.koffs.add(i as usize) = self.ku; }
        self.keys.insert(k, i); i
    }
    unsafe fn val(&mut self, v: &'a Value) { unsafe {
        match v {
            Value::Number(n) => { self.op(0); *self.f.add(self.fi) = n.as_f64().unwrap_or(f64::NAN); self.fi += 1; }
            Value::String(s) => {
                self.op(1); let b = s.as_bytes();
                core::ptr::copy_nonoverlapping(b.as_ptr(), self.vb.add(self.vw), b.len());
                self.vw += b.len(); self.vu += units(b); *self.voffs.add(self.vi) = self.vu; self.vi += 1;
            }
            Value::Object(m) => { self.op(2); self.op(m.len() as u32); for (k, x) in m { let i = self.key(k); self.op(i); self.val(x); } }
            Value::Array(a) => { self.op(3); self.op(a.len() as u32); for x in a { self.val(x); } }
            Value::Bool(true) => self.op(4), Value::Bool(false) => self.op(5), Value::Null => self.op(6),
        }
    } }
}
#[unsafe(no_mangle)] pub unsafe extern "C" fn tape_out(ops: *mut u32, f: *mut f64, vb: *mut u8, voffs: *mut u32, kb: *mut u8, koffs: *mut u32, meta: *mut u32) {
    let mut t = Tape { ops, o: 0, f, fi: 0, vb, vw: 0, vu: 0, voffs, vi: 0, kb, kw: 0, ku: 0, koffs, keys: HashMap::new() };
    unsafe { t.val(&doc().value); *meta = t.keys.len() as u32; *meta.add(1) = t.kw as u32; *meta.add(2) = t.vw as u32; }
}

// ---- Producer holding only text ----
// The tape needs a tree, so a producer holding only JSON text pays a parse first. `tape_text` times that whole job
// (parse to `Value`, then the tape). `rs_parse` (parse to `Value`, dropped) and `rs_scan` (parse into `IgnoredAny`: every
// byte scanned and every number parsed, nothing allocated) split it: `rs_scan` bounds a parser that writes the tape
// directly with no tree. Each returns a value derived from the result so the work cannot be optimised away.
#[unsafe(no_mangle)] pub unsafe extern "C" fn tape_text(ops: *mut u32, f: *mut f64, vb: *mut u8, voffs: *mut u32, kb: *mut u8, koffs: *mut u32, meta: *mut u32) {
    let text = &doc().text_z[..doc().text_z.len() - 1];
    let v: Value = serde_json::from_str(text).unwrap();
    let mut t = Tape { ops, o: 0, f, fi: 0, vb, vw: 0, vu: 0, voffs, vi: 0, kb, kw: 0, ku: 0, koffs, keys: HashMap::new() };
    unsafe { t.val(&v); *meta = t.keys.len() as u32; *meta.add(1) = t.kw as u32; *meta.add(2) = t.vw as u32; }
}
// The same job with sonic-rs (SIMD scan, arena tree) instead of serde_json: same tape layout and tags as `Tape::val`.
// Object member order is the document's (sonic-rs keeps it), as JSON.parse gives it.
fn sonic_val<'a>(t: &mut Tape<'a>, v: &'a sonic_rs::Value) { unsafe {
    use sonic_rs::{JsonContainerTrait, JsonValueTrait};
    if let Some(m) = v.as_object() {
        t.op(2); t.op(m.len() as u32); for (k, x) in m.iter() { let i = t.key(k); t.op(i); sonic_val(t, x); }
    } else if let Some(a) = v.as_array() {
        t.op(3); t.op(a.len() as u32); for x in a.iter() { sonic_val(t, x); }
    } else if let Some(s) = v.as_str() {
        t.op(1); let b = s.as_bytes();
        core::ptr::copy_nonoverlapping(b.as_ptr(), t.vb.add(t.vw), b.len());
        t.vw += b.len(); t.vu += units(b); *t.voffs.add(t.vi) = t.vu; t.vi += 1;
    } else if let Some(n) = v.as_f64() { t.op(0); *t.f.add(t.fi) = n; t.fi += 1; }
    else if let Some(b) = v.as_bool() { t.op(if b { 4 } else { 5 }); }
    else { t.op(6); }
} }
#[unsafe(no_mangle)] pub unsafe extern "C" fn tape_sonic(ops: *mut u32, f: *mut f64, vb: *mut u8, voffs: *mut u32, kb: *mut u8, koffs: *mut u32, meta: *mut u32) {
    let v: sonic_rs::Value = sonic_rs::from_str(&doc().text_z[..doc().text_z.len() - 1]).unwrap();
    let mut t = Tape { ops, o: 0, f, fi: 0, vb, vw: 0, vu: 0, voffs, vi: 0, kb, kw: 0, ku: 0, koffs, keys: HashMap::new() };
    sonic_val(&mut t, &v);
    unsafe { *meta = t.keys.len() as u32; *meta.add(1) = t.kw as u32; *meta.add(2) = t.vw as u32; }
}
#[unsafe(no_mangle)] pub extern "C" fn rs_sonic() -> u32 {
    use sonic_rs::JsonContainerTrait;
    let v: sonic_rs::Value = sonic_rs::from_str(&doc().text_z[..doc().text_z.len() - 1]).unwrap();
    v.as_object().map(|m| m.len()).or(v.as_array().map(|a| a.len())).unwrap_or(1) as u32
}
#[unsafe(no_mangle)] pub extern "C" fn rs_parse() -> u32 {
    let v: Value = serde_json::from_str(&doc().text_z[..doc().text_z.len() - 1]).unwrap();
    match &v { Value::Object(m) => m.len() as u32, Value::Array(a) => a.len() as u32, _ => 1 }
}
#[unsafe(no_mangle)] pub extern "C" fn rs_scan() -> u32 {
    let r: Result<serde::de::IgnoredAny, _> = serde_json::from_str(&doc().text_z[..doc().text_z.len() - 1]);
    r.is_ok() as u32
}

// ---- napi: build the value directly ----
type Env = *mut c_void; type Js = *mut c_void; type Info = *mut c_void;
unsafe extern "C" {
    fn napi_create_double(e: Env, d: f64, r: *mut Js) -> i32;
    fn napi_create_string_utf8(e: Env, s: *const u8, n: usize, r: *mut Js) -> i32;
    fn napi_get_boolean(e: Env, b: bool, r: *mut Js) -> i32;
    fn napi_get_null(e: Env, r: *mut Js) -> i32;
    fn napi_create_array_with_length(e: Env, n: usize, r: *mut Js) -> i32;
    fn napi_set_element(e: Env, a: Js, i: u32, v: Js) -> i32;
    fn node_api_create_property_key_utf8(e: Env, s: *const u8, n: usize, r: *mut Js) -> i32;
    fn node_api_create_object_with_properties(e: Env, proto: Js, names: *const Js, values: *const Js, n: usize, r: *mut Js) -> i32;
    fn napi_create_function(e: Env, n: *const c_char, l: usize, cb: unsafe extern "C" fn(Env, Info) -> Js, d: *mut c_void, r: *mut Js) -> i32;
    fn napi_set_named_property(e: Env, o: Js, n: *const c_char, v: Js) -> i32;
}
// The best napi style measured for flat records: each distinct key made once per call (cached here by name), one
// `node_api_create_object_with_properties` per object.
unsafe fn build<'a>(e: Env, v: &'a Value, keys: &mut HashMap<&'a str, Js>) -> Js { unsafe {
    let mut r = core::ptr::null_mut();
    match v {
        Value::Number(n) => { napi_create_double(e, n.as_f64().unwrap_or(f64::NAN), &mut r); }
        Value::String(s) => { napi_create_string_utf8(e, s.as_ptr(), s.len(), &mut r); }
        Value::Bool(b) => { napi_get_boolean(e, *b, &mut r); }
        Value::Null => { napi_get_null(e, &mut r); }
        Value::Array(a) => {
            napi_create_array_with_length(e, a.len(), &mut r);
            for (i, x) in a.iter().enumerate() { let y = build(e, x, keys); napi_set_element(e, r, i as u32, y); }
        }
        Value::Object(m) => {
            let (mut names, mut vals) = (Vec::with_capacity(m.len()), Vec::with_capacity(m.len()));
            for (k, x) in m {
                let key = *keys.entry(k).or_insert_with(|| { let mut kj = core::ptr::null_mut(); node_api_create_property_key_utf8(e, k.as_ptr(), k.len(), &mut kj); kj });
                names.push(key); vals.push(build(e, x, keys));
            }
            node_api_create_object_with_properties(e, core::ptr::null_mut(), names.as_ptr(), vals.as_ptr(), m.len(), &mut r);
        }
    }
    r
} }
unsafe extern "C" fn napi_tree(e: Env, _i: Info) -> Js { unsafe { build(e, &doc().value, &mut HashMap::new()) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn napi_register_module_v1(e: Env, exports: Js) -> Js { unsafe {
    let mut v = core::ptr::null_mut(); napi_create_function(e, c"tree".as_ptr(), usize::MAX, napi_tree, core::ptr::null_mut(), &mut v);
    napi_set_named_property(e, exports, c"tree".as_ptr(), v); exports
} }
