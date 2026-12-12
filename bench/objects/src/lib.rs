//! Records out: Rust holds N records, JS needs an array of N plain objects. Every route builds the same array so the
//! routes can be compared on the caller's whole act. Record i: a = i, b = i * 0.5, c = -i, s = "n" + i as 7 digits.
//! Routes: JSON text (FFI), four napi build styles, and FFI typed arrays that JS turns into objects itself.
//! The shape code (`with_s`/`shape` argument) is shared by every route: 0 {a,b,c}; 1-3 {a,b,c,s} with `s` as in `s_of`;
//! 4 varied key sets (`het_idx`); 5 nested {a, b: {c, d: [i, i+1, i+2]}, s}. Not every route serves every shape.
use core::ffi::c_char;
use std::cell::RefCell;
use std::fmt::Write;

fn rec(i: usize) -> (f64, f64, f64) { (i as f64, i as f64 * 0.5, -(i as f64)) }

// The `s` field's text, built once: a real producer already holds its strings, so no route may pay for formatting them
// per call (an earlier version ran `format!` per record and timed Rust's allocator inside every string route).
// `with_s` 1: unique per record ("n" + 7 digits); 2: one of 16 values ("n" + 7 digits of i % 16), the repeated-value
// class (enums, tags, names) where interning can skip string creation.
const MAX_N: usize = 100_000;
// `with_s` 3: unique non-ASCII text ("ñ" + 7 digits + "日😀": 2-, 3- and 4-byte UTF-8, the last a surrogate pair in JS),
// the class where byte offsets and JS string indices part.
static STRS: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
static STRS_U: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
fn s_of(i: usize, with_s: u32) -> &'static [u8] {
    if with_s == 3 { return STRS_U.get_or_init(|| (0..MAX_N).map(|k| format!("ñ{k:07}日😀")).collect())[i].as_bytes(); }
    let t = STRS.get_or_init(|| (0..MAX_N).map(|k| format!("n{k:07}")).collect());
    t[if with_s == 2 { i % 16 } else { i }].as_bytes()
}
// UTF-16 code units of valid UTF-8 text: one per lead byte, plus one more for a 4-byte lead (a surrogate pair). JS
// `slice` counts these units, so any offset JS slices by must be counted this way, never in bytes.
fn units(s: &[u8]) -> u32 { s.iter().map(|&b| ((b & 0xC0) != 0x80) as u32 + (b >= 0xF0) as u32).sum() }

// ---- FFI: JSON text ----
thread_local! { static TXT: RefCell<String> = RefCell::new(String::new()); }
#[unsafe(no_mangle)] pub extern "C" fn json_out(n: u32, with_s: u32) -> *const c_char {
    TXT.with(|t| {
        let mut t = t.borrow_mut(); t.clear(); t.push('[');
        for i in 0..n as usize {
            let (a, b, c) = rec(i);
            if i > 0 { t.push(','); }
            if with_s == 4 {
                let [x, y, z] = het_idx(i);
                let _ = write!(t, "{{\"{}\":{},\"{}\":{},\"{}\":{}}}", HET_KEYS[x], (i + x) as f64, HET_KEYS[y], (i + y) as f64, HET_KEYS[z], (i + z) as f64);
            } else if with_s == 5 {
                let _ = write!(t, "{{\"a\":{a},\"b\":{{\"c\":{b},\"d\":[{},{},{}]}},\"s\":\"", i as f64, (i + 1) as f64, (i + 2) as f64);
                t.push_str(core::str::from_utf8(s_of(i, 1)).unwrap_or_default()); t.push_str("\"}");
            } else if with_s != 0 {
                let _ = write!(t, "{{\"a\":{a},\"b\":{b},\"c\":{c},\"s\":\"");
                t.push_str(core::str::from_utf8(s_of(i, with_s)).unwrap_or_default()); t.push_str("\"}");
            }
            else { let _ = write!(t, "{{\"a\":{a},\"b\":{b},\"c\":{c}}}"); }
        }
        t.push_str("]\0"); t.as_ptr() as *const c_char
    })
}

// ---- FFI: typed arrays (JS builds the objects) ----
#[unsafe(no_mangle)] pub unsafe extern "C" fn cols_out(f: *mut f64, bytes: *mut u8, offs: *mut u32, n: u32, with_s: u32) {
    let mut w = 0usize;
    for i in 0..n as usize {
        let (a, b, c) = rec(i);
        unsafe { *f.add(i * 3) = a; *f.add(i * 3 + 1) = b; *f.add(i * 3 + 2) = c; }
        if with_s != 0 {
            let s = s_of(i, with_s);
            unsafe { core::ptr::copy_nonoverlapping(s.as_ptr(), bytes.add(w), s.len()); }
            w += s.len(); unsafe { *offs.add(i) = w as u32; }
        }
    }
}

// The same, with `offs` counted in UTF-16 units (`units`), so JS can `slice` one decode of all the text for any content.
// Returns the text bytes written (JS decodes exactly those; the unit offsets cannot give the byte length).
#[unsafe(no_mangle)] pub unsafe extern "C" fn cols_out_u(f: *mut f64, bytes: *mut u8, offs: *mut u32, n: u32, with_s: u32) -> u32 {
    let (mut w, mut u) = (0usize, 0u32);
    for i in 0..n as usize {
        let (a, b, c) = rec(i);
        unsafe { *f.add(i * 3) = a; *f.add(i * 3 + 1) = b; *f.add(i * 3 + 2) = c; }
        if with_s != 0 {
            let s = s_of(i, with_s);
            unsafe { core::ptr::copy_nonoverlapping(s.as_ptr(), bytes.add(w), s.len()); }
            w += s.len(); u += units(s); unsafe { *offs.add(i) = u; }
        }
    }
    w as u32
}
// The text as UTF-16 code units (JS decodes it with `TextDecoder("utf-16le")`), offsets in units.
#[unsafe(no_mangle)] pub unsafe extern "C" fn cols_out_16(f: *mut f64, out: *mut u16, offs: *mut u32, n: u32, with_s: u32) {
    let mut u = 0usize;
    for i in 0..n as usize {
        let (a, b, c) = rec(i);
        unsafe { *f.add(i * 3) = a; *f.add(i * 3 + 1) = b; *f.add(i * 3 + 2) = c; }
        if with_s != 0 {
            for cu in unsafe { core::str::from_utf8_unchecked(s_of(i, with_s)) }.encode_utf16() { unsafe { *out.add(u) = cu; } u += 1; }
            unsafe { *offs.add(i) = u as u32; }
        }
    }
}

// ---- FFI: a generic tape (JS builds values without knowing their shape) ----
// Like JSON it carries any shape, but numbers cross as raw f64 (no text formatting or parsing) and each key crosses once
// per call. Layout: ops[0] = key count K; the K key names are the first K strings of the text. Then N records, each one
// value. A value is a tag byte: 0 = f64 (next in `f`), 1 = string (ends at the next `offs` entry, in UTF-16 units),
// 2 = object (count byte, then per member its key index byte and its value), 3 = array (count byte, then its values).
// Returns the text bytes written. JS slices by `offs`, so they count UTF-16 units: byte offsets cut non-ASCII text wrong.
// Counts and key indices are bytes here because every measured shape fits; a general tape needs wider ones.
// `shape`: 0-3 flat {a,b,c[,s]} with `s` as `with_s` above; 4 = one of 8 key sets by record (varied shapes); 5 = nested.
struct Tape { ops: *mut u8, o: usize, f: *mut f64, fi: usize, bytes: *mut u8, w: usize, offs: *mut u32, si: usize, u: u32 }
impl Tape {
    unsafe fn op(&mut self, b: u8) { unsafe { *self.ops.add(self.o) = b; } self.o += 1; }
    unsafe fn num(&mut self, v: f64) { unsafe { self.op(0); *self.f.add(self.fi) = v; } self.fi += 1; }
    unsafe fn text(&mut self, s: &[u8]) {
        unsafe { core::ptr::copy_nonoverlapping(s.as_ptr(), self.bytes.add(self.w), s.len()); }
        self.w += s.len(); self.u += units(s); unsafe { *self.offs.add(self.si) = self.u; } self.si += 1;
    }
    unsafe fn str(&mut self, s: &[u8]) { unsafe { self.op(1); self.text(s); } }
}
pub const HET_KEYS: [&str; 8] = ["a", "b", "c", "d", "e", "f", "g", "h"];
// Varied shapes: record i uses key set i % 8, three members in a set-specific order; member k is worth i + k.
pub fn het_idx(i: usize) -> [usize; 3] { let j = i % 8; [j, (j + 1) % 8, (j + 3) % 8] }
#[unsafe(no_mangle)] pub unsafe extern "C" fn tape_out(ops: *mut u8, f: *mut f64, bytes: *mut u8, offs: *mut u32, n: u32, shape: u32) -> u32 {
    let mut t = Tape { ops, o: 0, f, fi: 0, bytes, w: 0, offs, si: 0, u: 0 };
    let keys: &[&str] = match shape { 4 => &HET_KEYS, 5 => &["a", "b", "c", "d", "s"], _ => &NAMES };
    unsafe {
        t.op(keys.len() as u8); for k in keys { t.text(k.as_bytes()); }
        for i in 0..n as usize {
            let (a, b, c) = rec(i);
            match shape {
                4 => { t.op(2); t.op(3); for k in het_idx(i) { t.op(k as u8); t.num((i + k) as f64); } }
                5 => {
                    t.op(2); t.op(3);
                    t.op(0); t.num(a);
                    t.op(1); t.op(2); t.op(2); t.op(2); t.num(b); t.op(3); t.op(3); t.op(3); for k in 0..3 { t.num((i + k) as f64); }
                    t.op(4); t.str(s_of(i, 1));
                }
                _ => {
                    t.op(2); t.op(if shape != 0 { 4 } else { 3 });
                    for (k, v) in [a, b, c].into_iter().enumerate() { t.op(k as u8); t.num(v); }
                    if shape != 0 { t.op(3); t.str(s_of(i, shape)); }
                }
            }
        }
    }
    t.w as u32 // text bytes written: JS decodes exactly those
}

// ---- napi ----
type Env = *mut core::ffi::c_void; type Js = *mut core::ffi::c_void; type Info = *mut core::ffi::c_void;
unsafe extern "C" {
    fn napi_get_cb_info(e: Env, i: Info, argc: *mut usize, argv: *mut Js, this: *mut Js, data: *mut *mut core::ffi::c_void) -> i32;
    fn napi_get_value_uint32(e: Env, v: Js, r: *mut u32) -> i32;
    fn napi_create_double(e: Env, d: f64, r: *mut Js) -> i32;
    fn napi_create_string_latin1(e: Env, s: *const u8, n: usize, r: *mut Js) -> i32;
    fn napi_create_string_utf8(e: Env, s: *const u8, n: usize, r: *mut Js) -> i32;
    fn napi_create_object(e: Env, r: *mut Js) -> i32;
    fn napi_set_property(e: Env, o: Js, k: Js, v: Js) -> i32;
    fn napi_set_named_property(e: Env, o: Js, n: *const c_char, v: Js) -> i32;
    fn napi_create_array_with_length(e: Env, n: usize, r: *mut Js) -> i32;
    fn napi_set_element(e: Env, a: Js, i: u32, v: Js) -> i32;
    fn node_api_create_property_key_latin1(e: Env, s: *const u8, n: usize, r: *mut Js) -> i32;
    fn node_api_create_object_with_properties(e: Env, proto: Js, names: *const Js, values: *const Js, n: usize, r: *mut Js) -> i32;
    fn napi_create_function(e: Env, n: *const c_char, l: usize, cb: unsafe extern "C" fn(Env, Info) -> Js, d: *mut core::ffi::c_void, r: *mut Js) -> i32;
}
const NAMES: [&str; 4] = ["a", "b", "c", "s"];
const CNAMES: [&core::ffi::CStr; 4] = [c"a", c"b", c"c", c"s"];
unsafe fn args2(e: Env, i: Info) -> (u32, u32) { unsafe {
    let (mut argc, mut argv) = (2usize, [core::ptr::null_mut(); 2]);
    napi_get_cb_info(e, i, &mut argc, argv.as_mut_ptr(), core::ptr::null_mut(), core::ptr::null_mut());
    let (mut n, mut s) = (0, 0); napi_get_value_uint32(e, argv[0], &mut n); napi_get_value_uint32(e, argv[1], &mut s); (n, s)
} }
unsafe fn dbl(e: Env, d: f64) -> Js { let mut r = core::ptr::null_mut(); unsafe { napi_create_double(e, d, &mut r) }; r }
// Latin-1 for the ASCII shapes (the cheapest correct call for that text), UTF-8 for the non-ASCII one.
unsafe fn sval(e: Env, i: usize, with_s: u32) -> Js {
    let s = s_of(i, with_s); let mut r = core::ptr::null_mut();
    unsafe { if with_s == 3 { napi_create_string_utf8(e, s.as_ptr(), s.len(), &mut r) } else { napi_create_string_latin1(e, s.as_ptr(), s.len(), &mut r) } }; r
}
unsafe fn vals(e: Env, i: usize, with_s: u32) -> ([Js; 4], usize) { let (a, b, c) = rec(i); unsafe {
    ([dbl(e, a), dbl(e, b), dbl(e, c), if with_s != 0 { sval(e, i, with_s) } else { core::ptr::null_mut() }], if with_s != 0 { 4 } else { 3 })
} }
// mode 0 naive (fresh key string per property), 1 named (C-string key), 2 keys once + set_property, 3 keys once + with_properties
unsafe fn build(e: Env, i: Info, mode: u8) -> Js { unsafe {
    let (n, with_s) = args2(e, i);
    if with_s >= 4 { return build_gen(e, n as usize, with_s); }
    let mut keys = [core::ptr::null_mut(); 4];
    if mode >= 2 { for (k, name) in NAMES.iter().enumerate() { node_api_create_property_key_latin1(e, name.as_ptr(), 1, &mut keys[k]); } }
    let mut arr = core::ptr::null_mut(); napi_create_array_with_length(e, n as usize, &mut arr);
    for r in 0..n as usize {
        let (v, m) = vals(e, r, with_s);
        let mut o = core::ptr::null_mut();
        match mode {
            3 => { node_api_create_object_with_properties(e, core::ptr::null_mut(), keys.as_ptr(), v.as_ptr(), m, &mut o); }
            _ => {
                napi_create_object(e, &mut o);
                for k in 0..m {
                    match mode {
                        0 => { let mut key = core::ptr::null_mut(); napi_create_string_utf8(e, NAMES[k].as_ptr(), 1, &mut key); napi_set_property(e, o, key, v[k]); }
                        1 => { napi_set_named_property(e, o, CNAMES[k].as_ptr(), v[k]); }
                        _ => { napi_set_property(e, o, keys[k], v[k]); }
                    }
                }
            }
        }
        napi_set_element(e, arr, r as u32, o);
    }
    arr
} }
// Varied (4) and nested (5) shapes, in the best napi style only (keys once, `node_api_create_object_with_properties`).
unsafe fn build_gen(e: Env, n: usize, shape: u32) -> Js { unsafe {
    let mut keys = [core::ptr::null_mut(); 8];
    for (k, name) in HET_KEYS.iter().enumerate() { node_api_create_property_key_latin1(e, name.as_ptr(), 1, &mut keys[k]); }
    let mut ks = core::ptr::null_mut(); node_api_create_property_key_latin1(e, b"s".as_ptr(), 1, &mut ks);
    let mut arr = core::ptr::null_mut(); napi_create_array_with_length(e, n, &mut arr);
    for r in 0..n {
        let mut o = core::ptr::null_mut();
        if shape == 4 {
            let idx = het_idx(r);
            let names = idx.map(|k| keys[k]); let vals = idx.map(|k| dbl(e, (r + k) as f64));
            node_api_create_object_with_properties(e, core::ptr::null_mut(), names.as_ptr(), vals.as_ptr(), 3, &mut o);
        } else {
            let (a, b, _) = rec(r);
            let mut d = core::ptr::null_mut(); napi_create_array_with_length(e, 3, &mut d);
            for k in 0..3 { napi_set_element(e, d, k as u32, dbl(e, (r + k) as f64)); }
            let mut inner = core::ptr::null_mut();
            node_api_create_object_with_properties(e, core::ptr::null_mut(), [keys[2], keys[3]].as_ptr(), [dbl(e, b), d].as_ptr(), 2, &mut inner);
            node_api_create_object_with_properties(e, core::ptr::null_mut(), [keys[0], keys[1], ks].as_ptr(), [dbl(e, a), inner, sval(e, r, 1)].as_ptr(), 3, &mut o);
        }
        napi_set_element(e, arr, r as u32, o);
    }
    arr
} }
unsafe extern "C" fn m0(e: Env, i: Info) -> Js { unsafe { build(e, i, 0) } }
unsafe extern "C" fn m1(e: Env, i: Info) -> Js { unsafe { build(e, i, 1) } }
unsafe extern "C" fn m2(e: Env, i: Info) -> Js { unsafe { build(e, i, 2) } }
unsafe extern "C" fn m3(e: Env, i: Info) -> Js { unsafe { build(e, i, 3) } }
#[unsafe(no_mangle)] pub unsafe extern "C" fn napi_register_module_v1(e: Env, exports: Js) -> Js { unsafe {
    let fns: [(&core::ffi::CStr, unsafe extern "C" fn(Env, Info) -> Js); 4] = [(c"naive", m0), (c"named", m1), (c"keys", m2), (c"withprops", m3)];
    for (name, f) in fns { let mut v = core::ptr::null_mut(); napi_create_function(e, name.as_ptr(), usize::MAX, f, core::ptr::null_mut(), &mut v); napi_set_named_property(e, exports, name.as_ptr(), v); }
    exports
} }
