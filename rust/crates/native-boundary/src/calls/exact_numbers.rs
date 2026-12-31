//! Answers whose numbers reach JavaScript exactly, or not at all.
//!
//! JSON has no word for NaN and the infinities, and its libraries write `null`. TypeScript declares the
//! field a `number`, so that `null` would be a lie the caller meets far from here. JavaScript in turn
//! would silently round a large integer. Both are caught here, before the library that writes the JSON
//! sees them, so the rules are the same whichever library that is.

use serde_core::ser::{
    Error, Serialize, SerializeMap, SerializeSeq, SerializeStruct, SerializeStructVariant,
    SerializeTuple, SerializeTupleStruct, SerializeTupleVariant, Serializer,
};

use super::{held, stack::deeper};
use crate::types::Text;

/// The largest integer a JavaScript number holds beside all smaller ones.
const MAX_SAFE: u128 = (1 << 53) - 1;

/// How the names begin that `serde_json` gives to what only it can write.
const SERDE_JSON: &str = "$serde_json::";

/// Whether a library gave this name to something that only its own writer unpacks, such as raw JSON.
/// No type of Rust can have such a name.
#[inline] // The name of a type is known while its caller is built, so nothing of this is left there.
pub(super) fn is_private(name: &str) -> bool {
    name.as_bytes().first() == Some(&b'$') && name.contains("::")
}

/// Whether a private name stands for a number whose digits follow as a text.
pub(super) fn holds_digits(name: &str) -> bool {
    is_private(name) && (name.ends_with("Number") || name.ends_with("::exact"))
}

/// Refuse an integer that JavaScript would round.
#[inline]
pub(super) fn exact_integer(magnitude: u128) -> Result<(), String> {
    if magnitude <= MAX_SAFE {
        return Ok(());
    }
    Err(format!(
        "the integer {magnitude} is too large for a number, which is exact up to 2^53. Return it as a calls::BigInt"
    ))
}

/// Wraps a serializer, everything it opens and every value inside. `OF_SERDE_JSON` tells whether that
/// serializer belongs to `serde_json`.
pub struct Exact<T, const OF_SERDE_JSON: bool = false>(pub(super) T);

pub struct Library<const OF_SERDE_JSON: bool>;

/// How a library opens a record. Only another one than `serde_json` meets records that are none, and
/// looking for those in every field costs 1% of a whole call.
pub trait Records {
    type Record<S: Serializer>: SerializeStruct<Ok = S::Ok, Error = S::Error>;

    fn open<S: Serializer>(
        serializer: S,
        name: &'static str,
        length: usize,
    ) -> Result<Self::Record<S>, S::Error>;
}

/// The fields of such a record would arrive as one nobody meant.
#[cold]
fn foreign<E: Error>(name: &str) -> E {
    Error::custom(format!(
        "only the library of {name} can write it, and this service uses another one for its JSON"
    ))
}

impl Records for Library<true> {
    type Record<S: Serializer> = Exact<S::SerializeStruct, true>;

    fn open<S: Serializer>(
        serializer: S,
        name: &'static str,
        length: usize,
    ) -> Result<Self::Record<S>, S::Error> {
        if is_private(name) && !name.starts_with(SERDE_JSON) {
            return Err(foreign(name));
        }
        serializer.serialize_struct(name, length).map(Exact)
    }
}

impl Records for Library<false> {
    type Record<S: Serializer> = Record<S>;

    fn open<S: Serializer>(
        serializer: S,
        name: &'static str,
        length: usize,
    ) -> Result<Self::Record<S>, S::Error> {
        if !is_private(name) {
            return serializer
                .serialize_struct(name, length)
                .map(Record::Fields);
        }
        if !name.starts_with(SERDE_JSON) {
            return serializer
                .serialize_struct(name, length)
                .map(Record::Untouched);
        }
        if holds_digits(name) {
            return Ok(Record::Number(Exact(serializer), String::new()));
        }
        Err(foreign(name))
    }
}

impl<T: Serialize + ?Sized, const OF_SERDE_JSON: bool> Serialize for Exact<&T, OF_SERDE_JSON>
where
    Library<OF_SERDE_JSON>: Records,
{
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(Exact::<_, OF_SERDE_JSON>(serializer))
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
            deeper()?;
            self.0.$method($($name),*).map(Exact)
        })*
    };
}

impl<S: Serializer, const OF_SERDE_JSON: bool> Exact<S, OF_SERDE_JSON>
where
    Library<OF_SERDE_JSON>: Records,
{
    fn number(self, digits: &str) -> Result<S::Ok, S::Error> {
        // An integer has no negative zero.
        if digits != "-0"
            && let Ok(whole) = digits.parse()
        {
            return self.serialize_i128(whole);
        }
        self.serialize_f64(digits.parse().map_err(Error::custom)?)
    }
}

impl<S: Serializer, const OF_SERDE_JSON: bool> Serializer for Exact<S, OF_SERDE_JSON>
where
    Library<OF_SERDE_JSON>: Records,
{
    type Ok = S::Ok;
    type Error = S::Error;
    type SerializeSeq = Exact<S::SerializeSeq, OF_SERDE_JSON>;
    type SerializeTuple = Exact<S::SerializeTuple, OF_SERDE_JSON>;
    type SerializeTupleStruct = Exact<S::SerializeTupleStruct, OF_SERDE_JSON>;
    type SerializeTupleVariant = Exact<S::SerializeTupleVariant, OF_SERDE_JSON>;
    type SerializeMap = Exact<S::SerializeMap, OF_SERDE_JSON>;
    type SerializeStruct = <Library<OF_SERDE_JSON> as Records>::Record<S>;
    type SerializeStructVariant = Exact<S::SerializeStructVariant, OF_SERDE_JSON>;

    fn serialize_f64(self, value: f64) -> Result<S::Ok, S::Error> {
        if value.is_finite() {
            self.0.serialize_f64(value)
        } else {
            held::mark_odd_number(self, value)
        }
    }

    fn serialize_f32(self, value: f32) -> Result<S::Ok, S::Error> {
        if value.is_finite() {
            if OF_SERDE_JSON {
                return self.0.serialize_f32(value);
            }
            // Some libraries write it as an `f64`, and 0.1 then arrives as 0.10000000149011612.
            let shortest = value.to_string().parse().map_err(Error::custom)?;
            self.0.serialize_f64(shortest)
        } else {
            held::mark_odd_number(self, value.into())
        }
    }

    fn serialize_u64(self, value: u64) -> Result<S::Ok, S::Error> {
        // Objects and bytes ask for this number. Looking for one costs time, so only here.
        if value == u64::MAX
            && let Some(marker) = held::take_marker()
        {
            return marker.write(self.0);
        }
        exact_integer(value.into()).map_err(Error::custom)?;
        self.0.serialize_u64(value)
    }

    fn serialize_i64(self, value: i64) -> Result<S::Ok, S::Error> {
        exact_integer(value.unsigned_abs().into()).map_err(Error::custom)?;
        self.0.serialize_i64(value)
    }

    fn serialize_u128(self, value: u128) -> Result<S::Ok, S::Error> {
        exact_integer(value).map_err(Error::custom)?;
        self.0.serialize_u64(value as u64)
    }

    fn serialize_i128(self, value: i128) -> Result<S::Ok, S::Error> {
        exact_integer(value.unsigned_abs()).map_err(Error::custom)?;
        self.0.serialize_i64(value as i64)
    }

    fn serialize_struct(
        self,
        name: &'static str,
        length: usize,
    ) -> Result<Self::SerializeStruct, S::Error> {
        deeper()?;
        Library::<OF_SERDE_JSON>::open(self.0, name, length)
    }

    passed_on! {
        serialize_bool(value: bool) -> S::Ok;
        serialize_i8(value: i8) -> S::Ok;
        serialize_i16(value: i16) -> S::Ok;
        serialize_i32(value: i32) -> S::Ok;
        serialize_u8(value: u8) -> S::Ok;
        serialize_u16(value: u16) -> S::Ok;
        serialize_u32(value: u32) -> S::Ok;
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
        serialize_struct_variant(name: &'static str, index: u32, variant: &'static str, length: usize) -> SerializeStructVariant;
    }

    fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<S::Ok, S::Error> {
        self.0.serialize_some(&Exact::<_, OF_SERDE_JSON>(value))
    }

    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        name: &'static str,
        value: &T,
    ) -> Result<S::Ok, S::Error> {
        if is_private(name) {
            if !OF_SERDE_JSON {
                // Its writer may take the value for the very type that it gave this name.
                return self.0.serialize_newtype_struct(name, value);
            }
            if holds_digits(name) {
                let digits = value.serialize(Text).map_err(Error::custom)?;
                return self.number(&digits);
            }
        }
        self.0
            .serialize_newtype_struct(name, &Exact::<_, OF_SERDE_JSON>(value))
    }

    fn serialize_newtype_variant<T: Serialize + ?Sized>(
        self,
        name: &'static str,
        index: u32,
        variant: &'static str,
        value: &T,
    ) -> Result<S::Ok, S::Error> {
        deeper()?;
        (self.0).serialize_newtype_variant(name, index, variant, &Exact::<_, OF_SERDE_JSON>(value))
    }

    fn is_human_readable(&self) -> bool {
        self.0.is_human_readable()
    }
}

macro_rules! lists {
    ($($kind:ident::$method:ident;)*) => {
        $(impl<C: $kind, const OF_SERDE_JSON: bool> $kind for Exact<C, OF_SERDE_JSON>
        where
            Library<OF_SERDE_JSON>: Records,
        {
            type Ok = C::Ok;
            type Error = C::Error;

            fn $method<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<(), C::Error> {
                self.0.$method(&Exact::<_, OF_SERDE_JSON>(value))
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
        $(impl<C: $kind, const OF_SERDE_JSON: bool> $kind for Exact<C, OF_SERDE_JSON>
        where
            Library<OF_SERDE_JSON>: Records,
        {
            type Ok = C::Ok;
            type Error = C::Error;

            fn serialize_field<T: Serialize + ?Sized>(
                &mut self,
                key: &'static str,
                value: &T,
            ) -> Result<(), C::Error> {
                self.0.serialize_field(key, &Exact::<_, OF_SERDE_JSON>(value))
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

pub enum Record<S: Serializer> {
    Fields(S::SerializeStruct),
    /// For the writer that knows its private name.
    Untouched(S::SerializeStruct),
    /// The digits of a number. Any crate in a build can turn on `serde_json/arbitrary_precision`, and
    /// then every number in a `serde_json::Value` comes as such a struct.
    Number(Exact<S>, String),
}

impl<S: Serializer> SerializeStruct for Record<S> {
    type Ok = S::Ok;
    type Error = S::Error;

    fn serialize_field<T: Serialize + ?Sized>(
        &mut self,
        key: &'static str,
        value: &T,
    ) -> Result<(), S::Error> {
        match self {
            Self::Fields(fields) => fields.serialize_field(key, &Exact::<_>(value)),
            Self::Untouched(fields) => fields.serialize_field(key, value),
            Self::Number(_, digits) => {
                *digits = value.serialize(Text).map_err(Error::custom)?;
                Ok(())
            }
        }
    }

    fn skip_field(&mut self, key: &'static str) -> Result<(), S::Error> {
        match self {
            Self::Fields(fields) | Self::Untouched(fields) => fields.skip_field(key),
            Self::Number(..) => Ok(()),
        }
    }

    fn end(self) -> Result<S::Ok, S::Error> {
        match self {
            Self::Fields(fields) | Self::Untouched(fields) => fields.end(),
            Self::Number(serializer, digits) => serializer.number(&digits),
        }
    }
}

impl<C: SerializeMap, const OF_SERDE_JSON: bool> SerializeMap for Exact<C, OF_SERDE_JSON>
where
    Library<OF_SERDE_JSON>: Records,
{
    type Ok = C::Ok;
    type Error = C::Error;

    fn serialize_key<T: Serialize + ?Sized>(&mut self, key: &T) -> Result<(), C::Error> {
        self.0.serialize_key(&Exact::<_, OF_SERDE_JSON>(key))
    }

    fn serialize_value<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<(), C::Error> {
        self.0.serialize_value(&Exact::<_, OF_SERDE_JSON>(value))
    }

    fn end(self) -> Result<C::Ok, C::Error> {
        self.0.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn by_another(value: &impl Serialize) -> Result<serde_json::Value, String> {
        serde_json::to_value(Exact::<_, false>(value)).map_err(|error| error.to_string())
    }

    #[test]
    fn a_short_fraction_stays_short() {
        // This writer, like others, makes an `f64` of it.
        assert_ne!(serde_json::to_value(0.1_f32).unwrap(), 0.1);
        assert_eq!(by_another(&0.1_f32).unwrap(), 0.1);
        assert_eq!(by_another(&f32::MAX).unwrap(), 3.402_823_5e38);
    }

    /// What some library calls its own, and says which writer it met.
    struct Own<'a>(&'static str, Option<&'a str>);

    impl Serialize for Own<'_> {
        fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
            match self.1 {
                Some(digits) => serializer.serialize_newtype_struct(self.0, digits),
                None => serializer.serialize_newtype_struct(self.0, &Met),
            }
        }
    }

    struct Met;

    impl Serialize for Met {
        fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
            serializer.serialize_str(std::any::type_name::<S>())
        }
    }

    #[test]
    fn a_library_gets_what_is_its_own_untouched() {
        // Some read the value back through its address, so anything around it would be other memory.
        let met = |name| by_another(&Own(name, None)).unwrap().to_string();
        assert!(!met("$some_library::tree").contains("Exact"));
        assert!(met("Ordinary").contains("Exact"));
    }

    #[test]
    fn digits_of_another_library_are_a_number() {
        let ours = |digits| {
            let own = Own("$some_library::exact", Some(digits));
            let written = Exact::<_, true>(&own);
            serde_json::to_string(&written).map_err(|error| error.to_string())
        };
        // A number of `serde_json` itself, when a crate in the build turned on `arbitrary_precision`.
        struct Precise(&'static str);
        impl Serialize for Precise {
            fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                let name = "$serde_json::private::Number";
                let mut number = serializer.serialize_struct(name, 1)?;
                number.serialize_field(name, self.0)?;
                number.end()
            }
        }
        assert_eq!(by_another(&Precise("1.50")).unwrap(), 1.5);
        assert_eq!(by_another(&vec![Precise("-7")]).unwrap()[0], -7);
        assert!(by_another(&Precise("9007199254740993")).is_err());

        assert_eq!(ours("1.50").unwrap(), "1.5");
        assert_eq!(ours("-0").unwrap(), "-0.0");
        assert_eq!(ours("9007199254740991").unwrap(), "9007199254740991");
        assert!(ours("9007199254740993").unwrap_err().contains("too large"));
        let raw = serde_json::value::RawValue::from_string("[1]".to_owned()).unwrap();
        assert!(by_another(&raw).unwrap_err().contains("RawValue"));
    }
}
