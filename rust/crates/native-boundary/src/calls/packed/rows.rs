//! Records of nothing but numbers and truths, written without a name or a kind for each field.
//!
//! In a list such records repeat both, and that took most of the time. serde still says what every
//! record holds, so one that differs from the first simply crosses as any other value.

use serde_core::{
    de::value::Error,
    ser::{self, Impossible, Serialize, SerializeStruct, Serializer},
};

use super::super::{
    held,
    wire::{PACKED_FALSE, PACKED_INT, PACKED_REAL, PACKED_SHORT, PACKED_TRUE, PACKED_WHOLE},
};

/// The records so far. All have the same fields.
#[derive(Default)]
pub(super) struct Rows {
    /// The name and the kind of each field, taken from the first record.
    pub(super) fields: Vec<(&'static str, u8)>,
    pub(super) count: u32,
    pub(super) bytes: Vec<u8>,
}

impl Rows {
    /// Whether this value is one more of them. Nothing of it stays behind if it is not.
    #[inline]
    pub(super) fn take<T: Serialize + ?Sized>(&mut self, value: &T) -> bool {
        let before = self.bytes.len();
        // It is written again if it does not fit, and an object must not be handed over twice.
        let fits = held::refusing(|| value.serialize(Row(self))).is_ok() && self.count < u32::MAX;
        if fits {
            self.count += 1;
        } else {
            self.bytes.truncate(before);
        }
        fits
    }
}

#[cold]
fn other() -> Error {
    ser::Error::custom("not a record of numbers like the first")
}

/// One record.
struct Row<'a>(&'a mut Rows);

struct Fields<'a> {
    rows: &'a mut Rows,
    next: usize,
}

impl SerializeStruct for Fields<'_> {
    type Ok = ();
    type Error = Error;

    #[inline]
    fn serialize_field<T: Serialize + ?Sized>(
        &mut self,
        key: &'static str,
        value: &T,
    ) -> Result<(), Error> {
        let at = self.next;
        self.next += 1;
        if self.rows.count == 0 {
            // The number says its kind.
            self.rows.fields.push((key, 0));
        } else {
            let known = self.rows.fields.get(at).ok_or_else(other)?.0;
            // Nearly always the same constant, which is quicker to see than equal text.
            if !std::ptr::eq(known, key) && known != key {
                return Err(other());
            }
        }
        value.serialize(Field {
            rows: self.rows,
            at,
        })
    }

    fn skip_field(&mut self, _: &'static str) -> Result<(), Error> {
        Err(other())
    }

    #[inline]
    fn end(self) -> Result<(), Error> {
        if self.next == self.rows.fields.len() && self.next != 0 {
            Ok(())
        } else {
            Err(other())
        }
    }
}

/// One number or truth.
struct Field<'a> {
    rows: &'a mut Rows,
    at: usize,
}

impl Field<'_> {
    #[inline]
    fn put<const N: usize>(self, kind: u8, bytes: [u8; N]) -> Result<(), Error> {
        let known = &mut self.rows.fields[self.at].1;
        if self.rows.count == 0 {
            *known = kind;
        } else if *known != kind {
            return Err(other());
        }
        self.rows.bytes.extend_from_slice(&bytes);
        Ok(())
    }
}

/// What no row holds.
macro_rules! refused {
    ($($method:ident($($argument:ty),*) -> $ok:ty;)*) => {
        $(fn $method(self, $(_: $argument),*) -> Result<$ok, Error> { Err(other()) })*
    };
}

macro_rules! refused_everywhere {
    () => {
        type Ok = ();
        type Error = Error;
        type SerializeSeq = Impossible<(), Error>;
        type SerializeTuple = Impossible<(), Error>;
        type SerializeTupleStruct = Impossible<(), Error>;
        type SerializeTupleVariant = Impossible<(), Error>;
        type SerializeMap = Impossible<(), Error>;
        type SerializeStructVariant = Impossible<(), Error>;

        refused! {
            serialize_i128(i128) -> ();
            serialize_u128(u128) -> ();
            serialize_char(char) -> ();
            serialize_str(&str) -> ();
            serialize_bytes(&[u8]) -> ();
            serialize_none() -> ();
            serialize_unit() -> ();
            serialize_unit_struct(&'static str) -> ();
            serialize_unit_variant(&'static str, u32, &'static str) -> ();
            serialize_seq(Option<usize>) -> Self::SerializeSeq;
            serialize_tuple(usize) -> Self::SerializeTuple;
            serialize_tuple_struct(&'static str, usize) -> Self::SerializeTupleStruct;
            serialize_tuple_variant(&'static str, u32, &'static str, usize) -> Self::SerializeTupleVariant;
            serialize_map(Option<usize>) -> Self::SerializeMap;
            serialize_struct_variant(&'static str, u32, &'static str, usize) -> Self::SerializeStructVariant;
        }

        fn serialize_some<T: Serialize + ?Sized>(self, _: &T) -> Result<(), Error> {
            Err(other())
        }

        #[inline]
        fn serialize_newtype_struct<T: Serialize + ?Sized>(
            self,
            _: &'static str,
            value: &T,
        ) -> Result<(), Error> {
            value.serialize(self)
        }

        fn serialize_newtype_variant<T: Serialize + ?Sized>(
            self,
            _: &'static str,
            _: u32,
            _: &'static str,
            _: &T,
        ) -> Result<(), Error> {
            Err(other())
        }
    };
}

impl<'a> Serializer for Row<'a> {
    type SerializeStruct = Fields<'a>;

    refused_everywhere!();
    refused! {
        serialize_bool(bool) -> ();
        serialize_i8(i8) -> ();
        serialize_i16(i16) -> ();
        serialize_i32(i32) -> ();
        serialize_i64(i64) -> ();
        serialize_u8(u8) -> ();
        serialize_u16(u16) -> ();
        serialize_u32(u32) -> ();
        serialize_u64(u64) -> ();
        serialize_f32(f32) -> ();
        serialize_f64(f64) -> ();
    }

    #[inline]
    fn serialize_struct(self, _: &'static str, _: usize) -> Result<Fields<'a>, Error> {
        // What the first left behind when it did not fit.
        if self.0.count == 0 {
            self.0.fields.clear();
        }
        Ok(Fields {
            rows: self.0,
            next: 0,
        })
    }
}

macro_rules! fields {
    ($($method:ident($ty:ty) => $kind:ident $wire:ty;)*) => {
        $(#[inline]
        fn $method(self, value: $ty) -> Result<(), Error> {
            self.put($kind, <$wire>::from(value).to_le_bytes())
        })*
    };
}

impl Serializer for Field<'_> {
    type SerializeStruct = Impossible<(), Error>;

    refused_everywhere!();
    refused! {
        serialize_struct(&'static str, usize) -> Self::SerializeStruct;
    }
    fields! {
        serialize_i8(i8) => PACKED_INT i32;
        serialize_i16(i16) => PACKED_INT i32;
        serialize_i32(i32) => PACKED_INT i32;
        serialize_u8(u8) => PACKED_INT i32;
        serialize_u16(u16) => PACKED_INT i32;
        serialize_u32(u32) => PACKED_WHOLE i64;
        serialize_i64(i64) => PACKED_WHOLE i64;
        serialize_f32(f32) => PACKED_SHORT f32;
        serialize_f64(f64) => PACKED_REAL f64;
    }

    #[inline]
    fn serialize_u64(self, value: u64) -> Result<(), Error> {
        let value = i64::try_from(value).map_err(|_| other())?;
        self.put(PACKED_WHOLE, value.to_le_bytes())
    }

    #[inline]
    fn serialize_bool(self, value: bool) -> Result<(), Error> {
        self.put(
            PACKED_TRUE,
            [if value { PACKED_TRUE } else { PACKED_FALSE }],
        )
    }
}
