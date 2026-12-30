//! A service whose JSON another library reads and writes. The rules of the boundary stay the same.

use std::sync::Arc;

use native_boundary::{
    calls::{self, BigInt, Bytes, Held},
    types::TS,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Whatever has these two functions will do.
pub mod json {
    /// On this target the other library needs `wasm-bindgen`, which this one does not set up.
    #[cfg(all(target_family = "wasm", target_os = "unknown"))]
    pub use serde_json::{Value as Unread, from_str, to_vec};
    #[cfg(not(all(target_family = "wasm", target_os = "unknown")))]
    pub use sonic_rs::{OwnedLazyValue as Unread, to_vec};

    /// Like some libraries, it reads a refused text again and puts another letter in the place of
    /// half a surrogate pair.
    #[cfg(not(all(target_family = "wasm", target_os = "unknown")))]
    pub fn from_str<'de, T: serde::Deserialize<'de>>(text: &'de str) -> sonic_rs::Result<T> {
        let lenient = || sonic_rs::Deserializer::from_str(text).utf8_lossy();
        T::deserialize(&mut lenient()).or_else(|_| T::deserialize(&mut lenient()))
    }
}

/// Everything JSON has no word for, beside what it has.
#[derive(Serialize, Deserialize, TS)]
pub struct Parcel {
    bytes: Bytes,
    large: BigInt<u64>,
    numbers: Vec<Option<f64>>,
    inside: Option<Box<Self>>,
    note: String,
}

#[derive(Serialize, TS)]
pub struct Lost {
    reason: String,
    parcel: Parcel,
}

/// JSON that this library alone can unpack.
#[derive(Serialize, Deserialize, TS)]
pub struct Unread(#[ts(as = "Value")] json::Unread);

/// JSON that `serde_json` alone can unpack.
#[derive(Serialize, TS)]
pub struct Raw(#[ts(as = "Value")] Box<serde_json::value::RawValue>);

#[calls::implemented_by_caller(json = json)]
#[async_trait::async_trait]
pub trait Carrier: Send + Sync {
    async fn carry(&self, parcel: Parcel) -> Result<Parcel, calls::CallbackFailed>;
}

#[calls::export(json = super::json)]
pub mod other_json {
    use native_boundary::calls::{Callback, Stream};

    use super::{
        super::{
            bridge_shapes::{Reading, shapes},
            forms::{Forms, every_form},
        },
        *,
    };

    pub fn all_forms() -> Forms {
        every_form::all_forms()
    }

    pub fn is_all_forms(forms: Forms) -> bool {
        every_form::is_all_forms(forms)
    }

    pub fn same_json(value: Value) -> Value {
        value
    }

    pub fn same_beside(value: Value, bytes: Bytes) -> Value {
        shapes::same_beside(value, bytes)
    }

    pub async fn same_later(value: Value) -> Value {
        value
    }

    pub fn ask_json(ask: Callback<(), Value>) -> Result<Value, String> {
        ask.call(()).map_err(|error| error.to_string())
    }

    pub async fn ask_json_later(ask: Callback<(), Value>) -> Result<Value, String> {
        ask.request(()).await.map_err(|error| error.to_string())
    }

    pub fn odd_number(which: usize) -> f64 {
        shapes::odd_number(which)
    }

    pub fn readings(count: usize) -> Vec<Reading> {
        shapes::readings(count)
    }

    pub fn same_parcel(parcel: Parcel) -> Parcel {
        parcel
    }

    pub fn lose(parcel: Parcel) -> Result<(), Lost> {
        let reason = "lost".to_owned();
        Err(Lost { reason, parcel })
    }

    /// One in each read, so that no list crosses as columns.
    pub fn each(parcels: Vec<Parcel>) -> Stream<Parcel> {
        Stream::from_iterator(parcels.into_iter())
    }

    pub async fn wrap(
        parcel: Parcel,
        wrapped: Callback<(Parcel, u8), Parcel>,
    ) -> Result<Parcel, String> {
        let wrapped = wrapped.request((parcel, 1)).await;
        wrapped.map_err(|error| error.to_string())
    }

    pub struct Stamp(u8);

    impl Stamp {}

    /// In a list, where its number crosses inside JSON.
    pub fn stamps(count: u8) -> Vec<Held<Stamp>> {
        (0..count).map(|number| Held::new(Stamp(number))).collect()
    }

    pub fn sum(stamps: Vec<Held<Stamp>>) -> u8 {
        stamps.iter().map(|stamp| stamp.0).sum()
    }

    /// The carrier is read before the number, which may not fit.
    pub async fn send(
        carrier: Arc<dyn Carrier>,
        parcel: Parcel,
        times: u8,
    ) -> Result<Parcel, String> {
        let mut parcel = parcel;
        for _ in 0..times {
            let carried = carrier.carry(parcel).await;
            parcel = carried.map_err(|error| error.to_string())?;
        }
        Ok(parcel)
    }

    /// JavaScript would round it.
    pub fn too_large(negative: bool) -> (i64, u8) {
        let large = (1 << 53) + 1;
        (if negative { -large } else { large }, 1)
    }

    pub fn unread(given: Unread) -> Unread {
        given
    }

    fn unpacked_by_serde_json_alone() -> Raw {
        Raw(serde_json::value::to_raw_value(&1).expect("JSON"))
    }

    pub fn raw() -> Raw {
        unpacked_by_serde_json_alone()
    }

    pub async fn raw_later() -> Raw {
        unpacked_by_serde_json_alone()
    }

    pub fn raw_error() -> Result<(), Raw> {
        Err(unpacked_by_serde_json_alone())
    }

    pub fn raw_items() -> Stream<Raw> {
        Stream::from_iterator(std::iter::once(unpacked_by_serde_json_alone()))
    }

    pub async fn raw_asked(ask: Callback<(Raw,), ()>) -> Result<(), String> {
        let asked = ask.request((unpacked_by_serde_json_alone(),)).await;
        asked.map_err(|error| error.to_string())
    }
}
