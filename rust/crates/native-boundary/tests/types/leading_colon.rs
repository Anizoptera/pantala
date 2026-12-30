#![allow(unused)]

use ::native_boundary::types::TS;

// A program may have a module of this name. The derive must still find the crate.
mod native_boundary {}

#[derive(TS)]
struct Foo {
    x: u32,
}
