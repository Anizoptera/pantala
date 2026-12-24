#![allow(unused)]

use ::native_boundary::types::TS;

mod ts_rs {}

#[derive(TS)]
struct Foo {
    x: u32,
}
