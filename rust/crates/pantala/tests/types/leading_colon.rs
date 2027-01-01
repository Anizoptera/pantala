#![allow(unused)]

use ::pantala::types::TS;

// A program may have a module of this name. The derive must still find the crate.
mod pantala {}

#[derive(TS)]
struct Foo {
    x: u32,
}
