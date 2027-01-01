//! Values that JSON cannot carry, at any depth of an argument or an answer.

use std::{
    any::Any,
    cell::{Cell, RefCell},
    fmt::Display,
    hash::{BuildHasher, Hasher, RandomState},
    num::ParseIntError,
    ops::Deref,
    ptr::NonNull,
    str::FromStr,
    sync::{Arc, OnceLock},
};

use serde_core::{Deserialize, Deserializer, Serialize, Serializer, de, ser};

use super::{
    Failure,
    port::{NamedObject, Port},
    refused,
};
use crate::types::{Config, Crossing, TS, shape_of};

/// A Rust object that JavaScript keeps. Unlike a plain `T` or `&T` it can stand anywhere in an
/// argument or an answer: `Vec<Held<Document>>`, or a field of a record.
///
/// It is a counted reference, so Rust can keep a clone. JavaScript gets the object's class, which
/// [`export`](super::export) makes for every type that has an `impl` block in the module. An empty
/// one, `impl Ticket {}`, gives an object JavaScript can only pass back and close.
pub struct Held<T>(Arc<T>);

impl<T> Held<T> {
    /// Hand this object over.
    pub fn new(object: T) -> Self {
        Self(Arc::new(object))
    }
}

impl<T> Clone for Held<T> {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

impl<T> Deref for Held<T> {
    type Target = T;

    fn deref(&self) -> &T {
        &self.0
    }
}

impl<T> From<Arc<T>> for Held<T> {
    fn from(object: Arc<T>) -> Self {
        Self(object)
    }
}

/// A type with a class in TypeScript. The export macro implements it.
#[doc(hidden)]
pub trait Object: Any + Send + Sync {
    /// The class.
    const CLASS: &'static str;
    /// The generated file that declares it.
    const SERVICE: &'static str;
}

/// Bytes at any depth of an argument or an answer, as a `Uint8Array`. A plain `Vec<u8>` crosses that
/// way only where it is a whole argument or answer. Deeper down it is a list of numbers.
#[derive(Clone, Debug, Default, PartialEq, Eq, Hash)]
pub struct Bytes(pub Vec<u8>);

impl Deref for Bytes {
    type Target = [u8];

    fn deref(&self) -> &[u8] {
        &self.0
    }
}

impl From<Vec<u8>> for Bytes {
    fn from(bytes: Vec<u8>) -> Self {
        Self(bytes)
    }
}

/// An integer JavaScript holds exactly, as a `bigint`, at any depth of an argument or an answer. A
/// plain `u64` is a `number` there, and an answer above 2^53 fails after the function ran. Use this
/// where a value can be that large: a hash, a database key, a time in nanoseconds.
///
/// `T` is a 64-bit, 128-bit or pointer-sized integer. An argument outside its range is refused
/// before the function runs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct BigInt<T>(pub T);

impl<T> From<T> for BigInt<T> {
    fn from(integer: T) -> Self {
        Self(integer)
    }
}

/// Integers only: `BigInt(..)` in JavaScript throws on any other text, when the answer is already
/// there.
#[doc(hidden)]
pub trait Integer: Copy + Display + FromStr<Err = ParseIntError> + TS + 'static {}
macro_rules! integers {
    ($($ty:ty),*) => { $(impl Integer for $ty {})* };
}
integers!(i64, u64, i128, u128, isize, usize);

impl<T: Integer> TS for BigInt<T> {
    type WithoutGenerics = Self;
    type OptionInnerType = Self;
    const CROSSING: Crossing = Crossing::BigInt;
    const SHAPE: u64 = shape_of("BigInt") ^ T::SHAPE;

    #[cfg(feature = "described")]
    fn describe(_: &mut crate::types::tree::Describer) -> crate::types::tree::Form {
        crate::types::tree::Form::Big
    }

    fn name(_: &Config) -> String {
        "bigint".to_owned()
    }

    fn inline(cfg: &Config) -> String {
        Self::name(cfg)
    }
}

impl<T: Integer> Serialize for BigInt<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        mark(serializer, |_, _| Ok(Marker::Digits(self.0.to_string())))
    }
}

impl<'de, T: Integer> Deserialize<'de> for BigInt<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let digits = String::deserialize(deserializer)
            .map_err(|_| de::Error::custom("pass a bigint, such as 1n"))?;
        digits
            .parse()
            .map(Self)
            .map_err(|error| de::Error::custom(format!("{digits}n does not fit: {error}")))
    }
}

impl TS for Bytes {
    type WithoutGenerics = Self;
    type OptionInnerType = Self;
    const CROSSING: Crossing = Crossing::Bytes;
    const SHAPE: u64 = shape_of("Bytes");

    #[cfg(feature = "described")]
    fn describe(_: &mut crate::types::tree::Describer) -> crate::types::tree::Form {
        crate::types::tree::Form::Bytes
    }

    fn name(_: &Config) -> String {
        "Uint8Array".to_owned()
    }

    fn inline(cfg: &Config) -> String {
        Self::name(cfg)
    }
}

impl<T: Object> TS for Held<T> {
    type WithoutGenerics = Self;
    type OptionInnerType = Self;
    const CROSSING: Crossing = Crossing::Object;
    const SHAPE: u64 = shape_of(T::CLASS);

    #[cfg(feature = "described")]
    fn describe(_: &mut crate::types::tree::Describer) -> crate::types::tree::Form {
        crate::types::tree::Form::Object(T::CLASS)
    }

    fn name(cfg: &Config) -> String {
        cfg.local_name(Self::ident(cfg), Self::output_path)
    }

    fn ident(_: &Config) -> String {
        crate::types::object_name(T::CLASS)
    }

    fn inline(cfg: &Config) -> String {
        Self::name(cfg)
    }

    fn output_path() -> Option<std::path::PathBuf> {
        // Types lie in a folder for their direction, beside the services.
        Some(format!("./../{}.ts", T::SERVICE).into())
    }
}

/// What a reply gives JavaScript. Dropped with it, unless JavaScript got the reply.
#[derive(Default)]
pub(super) struct Given {
    port: Option<Arc<Port>>,
    objects: Vec<u32>,
}

impl Given {
    pub(super) fn keep(&mut self, port: &Arc<Port>, object: Arc<dyn Any + Send + Sync>) -> u32 {
        let id = port.keep(object);
        self.port.get_or_insert_with(|| port.clone());
        self.objects.push(id);
        id
    }

    /// JavaScript has them now and closes them itself.
    pub(super) fn arrived(&mut self) {
        self.objects.clear();
    }
}

impl Drop for Given {
    fn drop(&mut self) {
        if let Some(port) = &self.port {
            for id in self.objects.drain(..) {
                port.release(id);
            }
        }
    }
}

/// What crosses beside the JSON that is being written.
#[derive(Default)]
pub(super) struct Beside {
    pub(super) given: Given,
    pub(super) bytes: Vec<u8>,
    /// The value that is being written. Only our own writers take it.
    marker: Option<Marker>,
}

/// A value JSON has no word for.
pub(super) enum Marker {
    /// Its number and its class.
    Object(u32, &'static str),
    /// Where it starts beside the JSON, and its length.
    Bytes(usize, usize),
    /// An integer of any size.
    Digits(String),
    OddNumber(&'static str),
}

impl Marker {
    /// Write the list that stands for it in JSON.
    pub(super) fn write<S: Serializer>(self, serializer: S) -> Result<S::Ok, S::Error> {
        let secret = secret();
        match self {
            Self::Object(id, class) => (secret, id, class).serialize(serializer),
            Self::Bytes(start, length) => (secret, start, length).serialize(serializer),
            Self::Digits(digits) => (secret, digits).serialize(serializer),
            Self::OddNumber(word) => (secret, word).serialize(serializer),
        }
    }
}

/// The port of a call, if it has one. Borrowed, because counting it would slow down every call for
/// the few that need it.
type BorrowedPort = Option<NonNull<Arc<Port>>>;

/// What crossed beside the JSON that is being read.
#[derive(Clone, Copy)]
struct Reading {
    port: BorrowedPort,
    named: *const [NamedObject],
    bytes: *const [u8],
}

thread_local! {
    /// Set while `writing` runs.
    static WRITING: Cell<Option<BorrowedPort>> = const { Cell::new(None) };
    /// Made by the first object or bytes. Most answers have none.
    static BESIDE: RefCell<Option<Box<Beside>>> = const { RefCell::new(None) };
    /// Set while `reading` runs.
    static READING: Cell<Option<Reading>> = const { Cell::new(None) };
}

/// Whether this thread can still write a value.
pub(super) fn can_write() -> bool {
    BESIDE.try_with(|_| ()).is_ok()
}

/// Puts back what the thread did before, even after a panic in somebody's `Serialize`.
struct Restore<F: FnMut()>(F);

impl<F: FnMut()> Drop for Restore<F> {
    fn drop(&mut self) {
        (self.0)();
    }
}

/// Write JSON that can contain objects and bytes. Returns what lies beside it, if anything does.
pub(super) fn writing<T>(
    port: Option<&Arc<Port>>,
    write: impl FnOnce() -> T,
) -> (T, Option<Box<Beside>>) {
    let outer = WRITING.replace(Some(port.map(NonNull::from)));
    let mut outer_beside = BESIDE.take();
    // The port is only borrowed, so nothing may find it here afterwards.
    let restore = Restore(|| {
        WRITING.set(outer);
        drop(BESIDE.replace(outer_beside.take()));
    });
    let written = write();
    let beside = BESIDE.take();
    drop(restore);
    (written, beside)
}

/// Try to write a value in a form that has no place for objects, bytes and large integers. They
/// refuse instead of being handed over.
#[inline]
pub(super) fn refusing<T>(write: impl FnOnce() -> T) -> T {
    let outer = WRITING.replace(None);
    let _restore = Restore(|| WRITING.set(outer));
    write()
}

/// Read JSON that can contain objects, bytes and functions.
pub(super) fn reading<T>(
    port: Option<&Arc<Port>>,
    named: &[NamedObject],
    bytes: &[u8],
    read: impl FnOnce() -> T,
) -> T {
    let outer = READING.replace(Some(Reading {
        port: port.map(NonNull::from),
        named,
        bytes,
    }));
    // All are only borrowed, so nothing may find them here afterwards.
    let _restore = Restore(|| READING.set(outer));
    read()
}

/// The port whose arguments this thread is reading.
pub(super) fn reading_port<E: de::Error>(what: &str) -> Result<Arc<Port>, E> {
    READING
        .get()
        .and_then(|reading| reading.port)
        // SAFETY: `reading` borrows the port and removes this before it returns.
        .map(|port| unsafe { port.as_ref() }.clone())
        .ok_or_else(|| E::custom(format!("{what} can only be part of an argument")))
}

/// What is being written, if it is one of ours.
pub(super) fn take_marker() -> Option<Marker> {
    BESIDE.with_borrow_mut(|beside| beside.as_mut()?.marker.take())
}

/// Take the bytes back that a marker put beside the JSON, for a writer that needs none.
pub(super) fn take_bytes<T>(start: usize, write: impl FnOnce(&[u8]) -> T) -> T {
    BESIDE.with_borrow_mut(|beside| {
        let bytes = &mut beside.get_or_insert_default().bytes;
        let written = write(&bytes[start..]);
        bytes.truncate(start);
        written
    })
}

/// The first number of an array that stands for an object or bytes. An answer can contain JSON text
/// somebody else wrote, so it must be a number nobody else knows.
pub(super) fn secret() -> u64 {
    static SECRET: OnceLock<u64> = OnceLock::new();
    // JavaScript holds 53 bits exactly.
    *SECRET.get_or_init(|| RandomState::new().build_hasher().finish() >> 11)
}

/// Write a marker where the serializer is.
fn mark<S: Serializer>(
    serializer: S,
    prepare: impl FnOnce(Option<&Arc<Port>>, &mut Beside) -> Result<Marker, Failure>,
) -> Result<S::Ok, S::Error> {
    let misplaced = "objects, bytes and big integers can only be part of an answer";
    let port = WRITING.get().ok_or_else(|| ser::Error::custom(misplaced))?;
    // SAFETY: `writing` borrows the port and removes this before it returns.
    let port = port.as_ref().map(|port| unsafe { port.as_ref() });
    BESIDE.with_borrow_mut(|beside| {
        let beside = beside.get_or_insert_default();
        let marker = prepare(port, beside).map_err(|failure| ser::Error::custom(failure.reason))?;
        beside.marker = Some(marker);
        Ok(())
    })?;
    // Our writers put the marker in place of this number.
    let written = serializer.serialize_u64(u64::MAX);
    match take_marker() {
        // Somebody serialized the answer with another serializer first.
        Some(_) => Err(ser::Error::custom(misplaced)),
        None => written,
    }
}

/// Write NaN or an infinity, spelled the way JavaScript reads it.
pub(super) fn mark_odd_number<S: Serializer>(serializer: S, value: f64) -> Result<S::Ok, S::Error> {
    let word = match value {
        f64::INFINITY => "Infinity",
        f64::NEG_INFINITY => "-Infinity",
        _ => "NaN",
    };
    mark(serializer, |_, _| Ok(Marker::OddNumber(word)))
}

impl<T: Object> Serialize for Held<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        mark(serializer, |port, beside| {
            let port = super::port(port)?;
            let id = beside.given.keep(port, self.0.clone());
            Ok(Marker::Object(id, T::CLASS))
        })
    }
}

impl Serialize for Bytes {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        mark(serializer, |_, beside| {
            let start = beside.bytes.len();
            beside.bytes.extend_from_slice(&self.0);
            Ok(Marker::Bytes(start, self.0.len()))
        })
    }
}

impl<'de, T: Object> Deserialize<'de> for Held<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let id = u32::deserialize(deserializer)?;
        let port = reading_port::<D::Error>("an object")?;
        // SAFETY: `reading` borrows the list and removes this before it returns.
        let named = READING
            .get()
            .map_or(&[][..], |reading| unsafe { &*reading.named });
        let object = port.object_among(named, id);
        object
            .map(Self)
            .map_err(|failure| de::Error::custom(failure.reason))
    }
}

impl<'de> Deserialize<'de> for Bytes {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let (start, length) = <(usize, usize)>::deserialize(deserializer)?;
        READING
            .get()
            .and_then(|reading| {
                // SAFETY: `reading` borrows these bytes and removes this before it returns.
                let bytes = unsafe { &*reading.bytes };
                let end = start.checked_add(length)?;
                bytes.get(start..end).map(|part| Self(part.to_vec()))
            })
            .ok_or_else(|| de::Error::custom("pass bytes as a Uint8Array"))
    }
}

/// Separate JSON from the bytes behind it. JSON arguments never start with a zero.
pub(super) fn split_beside(request: &[u8]) -> Result<(&[u8], &[u8]), Failure> {
    let Some([0, 0, 0, 0]) = request.first_chunk::<4>() else {
        return Ok((request, &[]));
    };
    let split = || {
        let (length, rest) = request[4..].split_first_chunk::<4>()?;
        rest.split_at_checked(u32::from_le_bytes(*length) as usize)
    };
    split().ok_or_else(|| refused("the request is shorter than it says"))
}
