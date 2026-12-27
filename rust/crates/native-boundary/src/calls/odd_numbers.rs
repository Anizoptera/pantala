//! Answers whose NaN and infinities arrive as themselves.
//!
//! JSON has no word for them, and `serde_json` writes `null`. TypeScript declares the field a
//! `number`, so that `null` would be a lie the caller meets far from here. The formatter cannot tell
//! it from a real `None`, so the number is caught on its way in and crosses as a marker.

use serde_core::ser::{
    Serialize, SerializeMap, SerializeSeq, SerializeStruct, SerializeStructVariant, SerializeTuple,
    SerializeTupleStruct, SerializeTupleVariant, Serializer,
};

use super::held;

/// Wraps a serializer, everything it opens and every value inside.
pub(super) struct WithOddNumbers<T>(pub(super) T);

impl<T: Serialize + ?Sized> Serialize for WithOddNumbers<&T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(WithOddNumbers(serializer))
    }
}

macro_rules! passed_on {
    ($($method:ident($($name:ident: $ty:ty),*) -> $ok:ty;)*) => {
        $(fn $method(self, $($name: $ty),*) -> Result<$ok, S::Error> { self.0.$method($($name),*) })*
    };
}

macro_rules! opened {
    ($($method:ident($($name:ident: $ty:ty),*) -> $kind:ident;)*) => {
        $(fn $method(self, $($name: $ty),*) -> Result<Self::$kind, S::Error> {
            self.0.$method($($name),*).map(WithOddNumbers)
        })*
    };
}

impl<S: Serializer> Serializer for WithOddNumbers<S> {
    type Ok = S::Ok;
    type Error = S::Error;
    type SerializeSeq = WithOddNumbers<S::SerializeSeq>;
    type SerializeTuple = WithOddNumbers<S::SerializeTuple>;
    type SerializeTupleStruct = WithOddNumbers<S::SerializeTupleStruct>;
    type SerializeTupleVariant = WithOddNumbers<S::SerializeTupleVariant>;
    type SerializeMap = WithOddNumbers<S::SerializeMap>;
    type SerializeStruct = WithOddNumbers<S::SerializeStruct>;
    type SerializeStructVariant = WithOddNumbers<S::SerializeStructVariant>;

    fn serialize_f64(self, value: f64) -> Result<S::Ok, S::Error> {
        if value.is_finite() {
            self.0.serialize_f64(value)
        } else {
            held::mark_odd_number(self.0, value)
        }
    }

    fn serialize_f32(self, value: f32) -> Result<S::Ok, S::Error> {
        if value.is_finite() {
            self.0.serialize_f32(value)
        } else {
            held::mark_odd_number(self.0, value.into())
        }
    }

    passed_on! {
        serialize_bool(value: bool) -> S::Ok;
        serialize_i8(value: i8) -> S::Ok;
        serialize_i16(value: i16) -> S::Ok;
        serialize_i32(value: i32) -> S::Ok;
        serialize_i64(value: i64) -> S::Ok;
        serialize_i128(value: i128) -> S::Ok;
        serialize_u8(value: u8) -> S::Ok;
        serialize_u16(value: u16) -> S::Ok;
        serialize_u32(value: u32) -> S::Ok;
        serialize_u64(value: u64) -> S::Ok;
        serialize_u128(value: u128) -> S::Ok;
        serialize_char(value: char) -> S::Ok;
        serialize_str(value: &str) -> S::Ok;
        serialize_bytes(value: &[u8]) -> S::Ok;
        serialize_none() -> S::Ok;
        serialize_unit() -> S::Ok;
        serialize_unit_struct(name: &'static str) -> S::Ok;
        serialize_unit_variant(name: &'static str, index: u32, variant: &'static str) -> S::Ok;
    }

    opened! {
        serialize_seq(length: Option<usize>) -> SerializeSeq;
        serialize_tuple(length: usize) -> SerializeTuple;
        serialize_tuple_struct(name: &'static str, length: usize) -> SerializeTupleStruct;
        serialize_tuple_variant(name: &'static str, index: u32, variant: &'static str, length: usize) -> SerializeTupleVariant;
        serialize_map(length: Option<usize>) -> SerializeMap;
        serialize_struct(name: &'static str, length: usize) -> SerializeStruct;
        serialize_struct_variant(name: &'static str, index: u32, variant: &'static str, length: usize) -> SerializeStructVariant;
    }

    fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<S::Ok, S::Error> {
        self.0.serialize_some(&WithOddNumbers(value))
    }

    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        name: &'static str,
        value: &T,
    ) -> Result<S::Ok, S::Error> {
        self.0
            .serialize_newtype_struct(name, &WithOddNumbers(value))
    }

    fn serialize_newtype_variant<T: Serialize + ?Sized>(
        self,
        name: &'static str,
        index: u32,
        variant: &'static str,
        value: &T,
    ) -> Result<S::Ok, S::Error> {
        (self.0).serialize_newtype_variant(name, index, variant, &WithOddNumbers(value))
    }

    fn is_human_readable(&self) -> bool {
        self.0.is_human_readable()
    }
}

macro_rules! lists {
    ($($kind:ident::$method:ident;)*) => {
        $(impl<C: $kind> $kind for WithOddNumbers<C> {
            type Ok = C::Ok;
            type Error = C::Error;

            fn $method<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<(), C::Error> {
                self.0.$method(&WithOddNumbers(value))
            }

            fn end(self) -> Result<C::Ok, C::Error> {
                self.0.end()
            }
        })*
    };
}
lists! {
    SerializeSeq::serialize_element;
    SerializeTuple::serialize_element;
    SerializeTupleStruct::serialize_field;
    SerializeTupleVariant::serialize_field;
}

macro_rules! records {
    ($($kind:ident)*) => {
        $(impl<C: $kind> $kind for WithOddNumbers<C> {
            type Ok = C::Ok;
            type Error = C::Error;

            fn serialize_field<T: Serialize + ?Sized>(
                &mut self,
                key: &'static str,
                value: &T,
            ) -> Result<(), C::Error> {
                self.0.serialize_field(key, &WithOddNumbers(value))
            }

            fn skip_field(&mut self, key: &'static str) -> Result<(), C::Error> {
                self.0.skip_field(key)
            }

            fn end(self) -> Result<C::Ok, C::Error> {
                self.0.end()
            }
        })*
    };
}
records! { SerializeStruct SerializeStructVariant }

impl<C: SerializeMap> SerializeMap for WithOddNumbers<C> {
    type Ok = C::Ok;
    type Error = C::Error;

    // A key is text in JavaScript, and JSON already refuses a number like these there.
    fn serialize_key<T: Serialize + ?Sized>(&mut self, key: &T) -> Result<(), C::Error> {
        self.0.serialize_key(key)
    }

    fn serialize_value<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<(), C::Error> {
        self.0.serialize_value(&WithOddNumbers(value))
    }

    fn end(self) -> Result<C::Ok, C::Error> {
        self.0.end()
    }
}
