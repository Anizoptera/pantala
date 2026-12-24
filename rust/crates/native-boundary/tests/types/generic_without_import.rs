#![allow(dead_code)]

#[derive(native_boundary::types::TS)]
struct Test<T> {
    field: T,
}
