#![allow(dead_code)]

#[derive(pantala::types::TS)]
struct Test<T> {
    field: T,
}
