//! Names that mean something else in Rust, TypeScript, Java or Kotlin. Generated code that wrote a
//! short name, or a caller's name unchanged, would not compile here, and neither would a method that only the
//! prelude brings. Some parts stand under a `#[cfg]`.
#![no_implicit_prelude]
#![allow(
    non_camel_case_types,
    clippy::empty_structs_with_brackets,
    clippy::missing_const_for_fn
)]

use ::native_boundary::{
    calls::{self, CallbackFailed},
    types::TS,
};
use ::serde::{Deserialize, Serialize};
use ::std::{
    self as real, marker,
    prelude::rust_2024::{self as usual, derive},
};

/// Each hides a name that a macro is tempted to write.
#[allow(dead_code)]
mod hiding {
    pub struct Vec;
    pub struct Option;
    pub struct String;
    pub struct Result;
    pub struct Box;
    pub struct Some;
    pub struct Ok;
    pub struct Err;
    pub struct None;
    pub struct Default;
    pub struct From;
    pub struct Into;
    pub struct Send;
    pub struct Sync;
    pub struct Clone;
    pub struct Iterator;
    pub struct ToString;
    pub struct Arc;
    pub struct Future;
    pub mod std {}
    pub mod core {}
    pub mod serde {}
    pub mod serde_json {}
    pub mod native_boundary {}
}
#[allow(unused_imports)]
use hiding::*;

/// Its variants are keywords of the other languages.
#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub enum List {
    r#async,
    class,
    null,
    record,
    r#yield { r#return: u8 },
    r#else(Promise),
}

#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Promise {
    r#async: usual::Option<u8>,
    bool: bool,
    function: usual::Vec<usual::String>,
}

/// One of each form.
pub fn lists() -> usual::Vec<List> {
    let promise = Promise {
        r#async: usual::None,
        bool: true,
        function: real::vec![usual::ToString::to_string("when")],
    };
    real::vec![
        List::r#async,
        List::class,
        List::null,
        List::record,
        List::r#yield { r#return: 1 },
        List::r#else(promise),
    ]
}

#[calls::implemented_by_caller]
pub trait Any: marker::Send + marker::Sync {
    fn r#return(&self, r#in: List) -> usual::Result<List, CallbackFailed>;
    fn wait(&self) -> usual::Result<u8, CallbackFailed>;
    #[cfg(target_os = "none")]
    fn absent(&self, it: Absent);
}

#[calls::export]
pub mod strange_names {
    use super::*;

    pub fn delete(
        new: real::sync::Arc<dyn Any>,
        r#try: List,
    ) -> usual::Result<List, usual::String> {
        new.wait()
            .and_then(|_| new.r#return(r#try))
            .map_err(|error| real::format!("{error}"))
    }

    pub async fn throw(interface: usual::Option<Promise>) -> usual::Option<Promise> {
        interface
    }

    pub fn r#static(text: usual::String) -> usual::String {
        text
    }

    pub async fn r#loop(stop: calls::Cancellation) -> bool {
        stop.is_requested()
    }

    pub fn each() -> calls::Stream<List> {
        calls::Stream::from_iterator(usual::IntoIterator::into_iter(lists()))
    }

    /// The condition never holds, so nothing may mention what it hides.
    #[cfg(target_os = "none")]
    pub fn absent(it: Absent) -> Absent {
        it
    }

    #[cfg(not(target_os = "none"))]
    #[deprecated(since = "1.0.0", note = "Costs $5, see \"each\".")]
    pub fn present() -> u8 {
        1
    }

    pub struct Oddity(f64);

    pub fn r#final(r#for: f64) -> Oddity {
        Oddity(r#for)
    }

    impl Oddity {
        #[cfg(target_os = "none")]
        pub fn absent(&self) -> Absent {}

        #[deprecated]
        pub fn present(&self) -> u8 {
            2
        }

        pub fn hash_code(&self) -> f64 {
            self.0
        }

        pub async fn r#while(&self, val: &[f64]) -> f64 {
            usual::Iterator::sum::<f64>(val.iter()) + self.0
        }
    }
}
