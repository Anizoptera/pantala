//! Shared primitives for calls between JavaScript and Rust.
// Keep host dependencies optional so layout and span checks can run without a runtime.
#![cfg_attr(not(feature = "types"), no_std)]

#[cfg(feature = "calls")]
pub mod calls;
pub mod reply;
#[cfg(feature = "types")]
pub mod types;
