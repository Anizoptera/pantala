// The same operation crosses two ABIs. Only the Wasm implementation needs
// the host multiplier, so the caller can detect a silently substituted route.
#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
unsafe extern "C" {
    safe fn multiplier() -> i64;
}

#[cfg(not(target_arch = "wasm32"))]
fn multiplier() -> i64 {
    3
}

// SAFETY: this standalone test library owns its single exported C name.
#[unsafe(no_mangle)]
pub extern "C" fn boundary_scale(value: i64) -> i64 {
    value.wrapping_mul(multiplier()).wrapping_add(1)
}
