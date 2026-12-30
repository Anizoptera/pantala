//! Values as bytes instead of text, for a caller whose language has no fast JSON of its own.
//!
//! Every value starts with what it is. The name of a field crosses once and is a number after that,
//! so a list of records says its names one time. Reading and writing keep to what `serde_json` does
//! with the same types, because one Rust type serves callers of both kinds.

use serde_core::{
    Deserialize,
    de::{
        self, DeserializeSeed, Deserializer, EnumAccess, IntoDeserializer, MapAccess, SeqAccess,
        VariantAccess, Visitor,
        value::{BorrowedStrDeserializer, Error},
    },
    forward_to_deserialize_any,
    ser::{
        Impossible, Serialize, SerializeMap, SerializeSeq, SerializeStruct, SerializeStructVariant,
        SerializeTuple, SerializeTupleStruct, SerializeTupleVariant, Serializer,
    },
};

use super::{
    Reply,
    columns::NoColumns,
    held::{self, Marker},
    wire::{
        KEY_END, KEY_NAMES, KEY_TEXT, PACKED, PACKED_BIG, PACKED_BYTES, PACKED_DIGITS, PACKED_END,
        PACKED_FALSE, PACKED_INT, PACKED_LIST, PACKED_NONE, PACKED_OBJECT, PACKED_REAL,
        PACKED_RECORD, PACKED_SHORT, PACKED_TEXT, PACKED_TRUE, PACKED_WHOLE,
    },
};

/// `serde_json` stops here too, long before the stack ends.
const DEEPEST: u8 = 128;
/// Raw JSON crosses inside a type of this name.
const RAW_JSON: &str = "$serde_json::private::RawValue";

/// Write the value. What has no form here leaves the whole value to JSON.
pub(super) fn write(
    reply: &mut Reply<'_>,
    value: &(impl Serialize + ?Sized),
) -> Result<(), NoColumns> {
    reply.few([PACKED]);
    value.serialize(&mut Packer {
        reply,
        names: Vec::new(),
        last: 0,
    })
}

struct Packer<'a, 'caller> {
    reply: &'a mut Reply<'caller>,
    /// Each name and which one followed it last time. Records repeat, so that is nearly always
    /// the next one again.
    names: Vec<(&'static str, usize)>,
    last: usize,
}

impl Packer<'_, '_> {
    #[inline]
    fn four(&mut self, tag: u8, [a, b, c, d]: [u8; 4]) {
        self.reply.few([tag, a, b, c, d]);
    }

    #[inline]
    fn eight(&mut self, tag: u8, [a, b, c, d, e, f, g, h]: [u8; 8]) {
        self.reply.few([tag, a, b, c, d, e, f, g, h]);
    }

    /// Its length and the bytes.
    fn run(&mut self, bytes: &[u8]) -> Result<(), NoColumns> {
        let length = u32::try_from(bytes.len()).map_err(|_| NoColumns::ForValue)?;
        self.reply.few(length.to_le_bytes());
        self.reply.bytes(bytes);
        Ok(())
    }

    fn tagged(&mut self, tag: u8, bytes: &[u8]) -> Result<(), NoColumns> {
        self.reply.few([tag]);
        self.run(bytes)
    }

    #[inline]
    fn whole(&mut self, value: i64) {
        if let Ok(small) = i32::try_from(value) {
            self.four(PACKED_INT, small.to_le_bytes());
        } else {
            self.eight(PACKED_WHOLE, value.to_le_bytes());
        }
    }

    fn wide(&mut self, value: impl TryInto<i64> + ToString + Copy) -> Result<(), NoColumns> {
        if let Ok(value) = value.try_into() {
            self.whole(value);
            return Ok(());
        }
        self.tagged(PACKED_DIGITS, value.to_string().as_bytes())
    }

    fn marked(&mut self, marker: Marker) -> Result<(), NoColumns> {
        match marker {
            Marker::Object(id, class) => {
                self.four(PACKED_OBJECT, id.to_le_bytes());
                self.run(class.as_bytes())
            }
            Marker::Bytes(start, _) => {
                held::take_bytes(start, |bytes| self.tagged(PACKED_BYTES, bytes))
            }
            Marker::Digits(digits) => self.tagged(PACKED_BIG, digits.as_bytes()),
            // Only the wrapper around JSON makes these.
            Marker::OddNumber(_) => Err(NoColumns::ForValue),
        }
    }

    #[inline]
    fn key(&mut self, name: &'static str) -> Result<(), NoColumns> {
        let guess = self.names.get(self.last).map_or(0, |last| last.1);
        match self.names.get(guess) {
            Some(known) if std::ptr::eq(known.0, name) => {
                self.last = guess;
                self.reply.few((guess as u16).to_le_bytes());
                Ok(())
            }
            _ => self.other_key(name),
        }
    }

    /// A name that did not follow the last one before.
    fn other_key(&mut self, name: &'static str) -> Result<(), NoColumns> {
        let same = |known: &(&'static str, usize)| std::ptr::eq(known.0, name);
        let at = if let Some(found) = self.names.iter().position(same) {
            found
        } else {
            let new = self.names.len();
            if new >= usize::from(KEY_TEXT) {
                return self.text_key(name);
            }
            self.names.push((name, 0));
            self.reply.few(KEY_NAMES.to_le_bytes());
            self.reply.few(1_u16.to_le_bytes());
            self.run(name.as_bytes())?;
            new
        };
        if let Some(last) = self.names.get_mut(self.last) {
            last.1 = at;
        }
        self.last = at;
        self.reply.few((at as u16).to_le_bytes());
        Ok(())
    }

    fn text_key(&mut self, name: &str) -> Result<(), NoColumns> {
        self.reply.few(KEY_TEXT.to_le_bytes());
        self.run(name.as_bytes())
    }

    fn end_record(&mut self) {
        self.reply.few(KEY_END.to_le_bytes());
    }
}

/// A list or record that is being written. `around` counts the record of an enum around it.
struct Open<'p, 'a, 'caller> {
    packer: &'p mut Packer<'a, 'caller>,
    named: bool,
}

impl Open<'_, '_, '_> {
    fn end_list(self) {
        self.packer.reply.few([PACKED_END]);
        if self.named {
            self.packer.end_record();
        }
    }

    fn end_fields(self) {
        self.packer.end_record();
        if self.named {
            self.packer.end_record();
        }
    }
}

macro_rules! packed_numbers {
    ($($method:ident($ty:ty);)*) => {
        $(#[inline]
        fn $method(self, value: $ty) -> Result<(), NoColumns> {
            self.four(PACKED_INT, i32::from(value).to_le_bytes());
            Ok(())
        })*
    };
}

impl<'p, 'a, 'caller> Serializer for &'p mut Packer<'a, 'caller> {
    type Ok = ();
    type Error = NoColumns;
    type SerializeSeq = Open<'p, 'a, 'caller>;
    type SerializeTuple = Open<'p, 'a, 'caller>;
    type SerializeTupleStruct = Open<'p, 'a, 'caller>;
    type SerializeTupleVariant = Open<'p, 'a, 'caller>;
    type SerializeMap = Open<'p, 'a, 'caller>;
    type SerializeStruct = Open<'p, 'a, 'caller>;
    type SerializeStructVariant = Open<'p, 'a, 'caller>;

    packed_numbers! {
        serialize_i8(i8);
        serialize_i16(i16);
        serialize_i32(i32);
        serialize_u8(u8);
        serialize_u16(u16);
    }

    #[inline]
    fn serialize_u32(self, value: u32) -> Result<(), NoColumns> {
        self.whole(value.into());
        Ok(())
    }

    #[inline]
    fn serialize_i64(self, value: i64) -> Result<(), NoColumns> {
        self.whole(value);
        Ok(())
    }

    fn serialize_u64(self, value: u64) -> Result<(), NoColumns> {
        // Objects and bytes ask for this number.
        if value == u64::MAX
            && let Some(marker) = held::take_marker()
        {
            return self.marked(marker);
        }
        self.wide(value)
    }

    fn serialize_i128(self, value: i128) -> Result<(), NoColumns> {
        self.wide(value)
    }

    fn serialize_u128(self, value: u128) -> Result<(), NoColumns> {
        self.wide(value)
    }

    #[inline]
    fn serialize_f32(self, value: f32) -> Result<(), NoColumns> {
        self.four(PACKED_SHORT, value.to_le_bytes());
        Ok(())
    }

    #[inline]
    fn serialize_f64(self, value: f64) -> Result<(), NoColumns> {
        self.eight(PACKED_REAL, value.to_le_bytes());
        Ok(())
    }

    #[inline]
    fn serialize_bool(self, value: bool) -> Result<(), NoColumns> {
        self.reply
            .few([if value { PACKED_TRUE } else { PACKED_FALSE }]);
        Ok(())
    }

    fn serialize_char(self, value: char) -> Result<(), NoColumns> {
        self.serialize_str(value.encode_utf8(&mut [0; 4]))
    }

    fn serialize_str(self, value: &str) -> Result<(), NoColumns> {
        self.tagged(PACKED_TEXT, value.as_bytes())
    }

    fn serialize_bytes(self, value: &[u8]) -> Result<(), NoColumns> {
        self.collect_seq(value)
    }

    #[inline]
    fn serialize_none(self) -> Result<(), NoColumns> {
        self.reply.few([PACKED_NONE]);
        Ok(())
    }

    fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<(), NoColumns> {
        value.serialize(self)
    }

    fn serialize_unit(self) -> Result<(), NoColumns> {
        self.serialize_none()
    }

    fn serialize_unit_struct(self, _: &'static str) -> Result<(), NoColumns> {
        self.serialize_none()
    }

    fn serialize_unit_variant(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
    ) -> Result<(), NoColumns> {
        self.serialize_str(variant)
    }

    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        value: &T,
    ) -> Result<(), NoColumns> {
        value.serialize(self)
    }

    fn serialize_newtype_variant<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
        value: &T,
    ) -> Result<(), NoColumns> {
        self.reply.few([PACKED_RECORD]);
        self.key(variant)?;
        value.serialize(&mut *self)?;
        self.end_record();
        Ok(())
    }

    fn serialize_seq(self, _: Option<usize>) -> Result<Self::SerializeSeq, NoColumns> {
        self.reply.few([PACKED_LIST]);
        Ok(Open {
            packer: self,
            named: false,
        })
    }

    fn serialize_tuple(self, length: usize) -> Result<Self::SerializeTuple, NoColumns> {
        self.serialize_seq(Some(length))
    }

    fn serialize_tuple_struct(
        self,
        _: &'static str,
        length: usize,
    ) -> Result<Self::SerializeTupleStruct, NoColumns> {
        self.serialize_seq(Some(length))
    }

    fn serialize_tuple_variant(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
        _: usize,
    ) -> Result<Self::SerializeTupleVariant, NoColumns> {
        self.reply.few([PACKED_RECORD]);
        self.key(variant)?;
        self.reply.few([PACKED_LIST]);
        Ok(Open {
            packer: self,
            named: true,
        })
    }

    fn serialize_map(self, _: Option<usize>) -> Result<Self::SerializeMap, NoColumns> {
        self.reply.few([PACKED_RECORD]);
        Ok(Open {
            packer: self,
            named: false,
        })
    }

    fn serialize_struct(
        self,
        name: &'static str,
        _: usize,
    ) -> Result<Self::SerializeStruct, NoColumns> {
        // serde_json passes raw JSON and exact numbers as records that only its own writer unpacks.
        if name.starts_with("$serde_json::") {
            return Err(NoColumns::ForValue);
        }
        self.serialize_map(None)
    }

    fn serialize_struct_variant(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
        _: usize,
    ) -> Result<Self::SerializeStructVariant, NoColumns> {
        self.reply.few([PACKED_RECORD]);
        self.key(variant)?;
        self.reply.few([PACKED_RECORD]);
        Ok(Open {
            packer: self,
            named: true,
        })
    }
}

macro_rules! elements {
    ($($kind:ident::$method:ident;)*) => {
        $(impl $kind for Open<'_, '_, '_> {
            type Ok = ();
            type Error = NoColumns;

            fn $method<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<(), NoColumns> {
                value.serialize(&mut *self.packer)
            }

            fn end(self) -> Result<(), NoColumns> {
                self.end_list();
                Ok(())
            }
        })*
    };
}
elements! {
    SerializeSeq::serialize_element;
    SerializeTuple::serialize_element;
    SerializeTupleStruct::serialize_field;
    SerializeTupleVariant::serialize_field;
}

macro_rules! fields {
    ($($kind:ident)*) => {
        $(impl $kind for Open<'_, '_, '_> {
            type Ok = ();
            type Error = NoColumns;

            fn serialize_field<T: Serialize + ?Sized>(
                &mut self,
                key: &'static str,
                value: &T,
            ) -> Result<(), NoColumns> {
                self.packer.key(key)?;
                value.serialize(&mut *self.packer)
            }

            fn end(self) -> Result<(), NoColumns> {
                self.end_fields();
                Ok(())
            }
        })*
    };
}
fields! { SerializeStruct SerializeStructVariant }

impl SerializeMap for Open<'_, '_, '_> {
    type Ok = ();
    type Error = NoColumns;

    fn serialize_key<T: Serialize + ?Sized>(&mut self, key: &T) -> Result<(), NoColumns> {
        key.serialize(Key(self.packer))
    }

    fn serialize_value<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<(), NoColumns> {
        value.serialize(&mut *self.packer)
    }

    fn end(self) -> Result<(), NoColumns> {
        self.end_fields();
        Ok(())
    }
}

/// The key of a map, which is a text in JSON whatever its type is.
struct Key<'p, 'a, 'caller>(&'p mut Packer<'a, 'caller>);

macro_rules! printed_keys {
    ($($method:ident($ty:ty);)*) => {
        $(fn $method(self, value: $ty) -> Result<(), NoColumns> {
            self.0.text_key(&value.to_string())
        })*
    };
}

/// JSON refuses these with its own words, or prints them in its own way.
macro_rules! left_to_json {
    ($($method:ident($($argument:ty),*) -> $ok:ty;)*) => {
        $(fn $method(self, $(_: $argument),*) -> Result<$ok, NoColumns> { Err(NoColumns::ForValue) })*
    };
}

impl Serializer for Key<'_, '_, '_> {
    type Ok = ();
    type Error = NoColumns;
    type SerializeSeq = Impossible<(), NoColumns>;
    type SerializeTuple = Impossible<(), NoColumns>;
    type SerializeTupleStruct = Impossible<(), NoColumns>;
    type SerializeTupleVariant = Impossible<(), NoColumns>;
    type SerializeMap = Impossible<(), NoColumns>;
    type SerializeStruct = Impossible<(), NoColumns>;
    type SerializeStructVariant = Impossible<(), NoColumns>;

    printed_keys! {
        serialize_bool(bool);
        serialize_i8(i8);
        serialize_i16(i16);
        serialize_i32(i32);
        serialize_i64(i64);
        serialize_i128(i128);
        serialize_u8(u8);
        serialize_u16(u16);
        serialize_u32(u32);
        serialize_u64(u64);
        serialize_u128(u128);
    }

    left_to_json! {
        serialize_f32(f32) -> ();
        serialize_f64(f64) -> ();
        serialize_bytes(&[u8]) -> ();
        serialize_none() -> ();
        serialize_unit() -> ();
        serialize_unit_struct(&'static str) -> ();
        serialize_seq(Option<usize>) -> Self::SerializeSeq;
        serialize_tuple(usize) -> Self::SerializeTuple;
        serialize_tuple_struct(&'static str, usize) -> Self::SerializeTupleStruct;
        serialize_tuple_variant(&'static str, u32, &'static str, usize) -> Self::SerializeTupleVariant;
        serialize_map(Option<usize>) -> Self::SerializeMap;
        serialize_struct(&'static str, usize) -> Self::SerializeStruct;
        serialize_struct_variant(&'static str, u32, &'static str, usize) -> Self::SerializeStructVariant;
    }

    fn serialize_char(self, value: char) -> Result<(), NoColumns> {
        self.0.text_key(value.encode_utf8(&mut [0; 4]))
    }

    fn serialize_str(self, value: &str) -> Result<(), NoColumns> {
        self.0.text_key(value)
    }

    fn serialize_unit_variant(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
    ) -> Result<(), NoColumns> {
        self.0.key(variant)
    }

    fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<(), NoColumns> {
        value.serialize(self)
    }

    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        value: &T,
    ) -> Result<(), NoColumns> {
        value.serialize(self)
    }

    fn serialize_newtype_variant<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        _: u32,
        _: &'static str,
        _: &T,
    ) -> Result<(), NoColumns> {
        Err(NoColumns::ForValue)
    }
}

/// Read what a caller wrote behind the first byte.
pub(super) fn read<'de, T: Deserialize<'de>>(bytes: &'de [u8]) -> Result<T, Error> {
    let mut unpacker = Unpacker {
        rest: bytes,
        names: Vec::new(),
        depth: 0,
    };
    let value = T::deserialize(&mut unpacker)?;
    if unpacker.rest.is_empty() {
        Ok(value)
    } else {
        Err(broken())
    }
}

#[cold]
fn broken() -> Error {
    de::Error::custom("the bytes do not fit together")
}

struct Unpacker<'de> {
    rest: &'de [u8],
    names: Vec<&'de str>,
    depth: u8,
}

impl<'de> Unpacker<'de> {
    fn sized<const N: usize>(&mut self) -> Result<[u8; N], Error> {
        let (bytes, rest) = self.rest.split_first_chunk().ok_or_else(broken)?;
        self.rest = rest;
        Ok(*bytes)
    }

    fn run(&mut self) -> Result<&'de str, Error> {
        let length = u32::from_le_bytes(self.sized()?) as usize;
        let (bytes, rest) = self.rest.split_at_checked(length).ok_or_else(broken)?;
        self.rest = rest;
        std::str::from_utf8(bytes).map_err(de::Error::custom)
    }

    fn next(&self) -> Result<u8, Error> {
        self.rest.first().copied().ok_or_else(broken)
    }

    /// Pass the next byte if it is this one.
    fn passes(&mut self, tag: u8) -> bool {
        let found = self.rest.first() == Some(&tag);
        if found {
            self.rest = &self.rest[1..];
        }
        found
    }

    /// The name of the next field, or nothing at the end of the record.
    #[inline]
    fn key(&mut self) -> Result<Option<&'de str>, Error> {
        if let Some((key, rest)) = self.rest.split_first_chunk()
            && let Some(name) = self.names.get(usize::from(u16::from_le_bytes(*key)))
        {
            self.rest = rest;
            return Ok(Some(name));
        }
        self.other_key()
    }

    fn other_key(&mut self) -> Result<Option<&'de str>, Error> {
        loop {
            match u16::from_le_bytes(self.sized()?) {
                KEY_END => return Ok(None),
                KEY_TEXT => return self.run().map(Some),
                KEY_NAMES => {
                    for _ in 0..u16::from_le_bytes(self.sized()?) {
                        let name = self.run()?;
                        self.names.push(name);
                    }
                }
                known => {
                    let name = self.names.get(usize::from(known));
                    return name.copied().map(Some).ok_or_else(broken);
                }
            }
        }
    }

    fn deeper<T>(&mut self, read: impl FnOnce(&mut Self) -> Result<T, Error>) -> Result<T, Error> {
        if self.depth == DEEPEST {
            return Err(de::Error::custom("recursion limit exceeded"));
        }
        self.depth += 1;
        let value = read(self);
        self.depth -= 1;
        value
    }

    /// The same value as JSON.
    fn print(&mut self, out: &mut String) -> Result<(), Error> {
        let quoted = |text: &str| serde_json::to_string(text).map_err(de::Error::custom);
        if self.passes(PACKED_LIST) {
            out.push('[');
            while !self.passes(PACKED_END) {
                if !out.ends_with('[') {
                    out.push(',');
                }
                self.deeper(|inside| inside.print(out))?;
            }
            out.push(']');
        } else if self.passes(PACKED_RECORD) {
            out.push('{');
            while let Some(key) = self.key()? {
                if !out.ends_with('{') {
                    out.push(',');
                }
                *out += &quoted(key)?;
                out.push(':');
                self.deeper(|inside| inside.print(out))?;
            }
            out.push('}');
        } else if self.passes(PACKED_DIGITS) {
            *out += self.run()?;
        } else {
            let value = serde_json::Value::deserialize(self)?;
            *out += &value.to_string();
        }
        Ok(())
    }
}

struct Inside<'a, 'de>(&'a mut Unpacker<'de>);

impl<'de> SeqAccess<'de> for Inside<'_, 'de> {
    type Error = Error;

    fn next_element_seed<T: DeserializeSeed<'de>>(
        &mut self,
        seed: T,
    ) -> Result<Option<T::Value>, Error> {
        if self.0.next()? == PACKED_END {
            return Ok(None);
        }
        seed.deserialize(&mut *self.0).map(Some)
    }
}

struct Fields<'a, 'de> {
    unpacker: &'a mut Unpacker<'de>,
    ended: bool,
}

impl<'de> MapAccess<'de> for Fields<'_, 'de> {
    type Error = Error;

    fn next_key_seed<K: DeserializeSeed<'de>>(
        &mut self,
        seed: K,
    ) -> Result<Option<K::Value>, Error> {
        if self.ended {
            return Ok(None);
        }
        let Some(key) = self.unpacker.key()? else {
            self.ended = true;
            return Ok(None);
        };
        seed.deserialize(KeyText(key)).map(Some)
    }

    fn next_value_seed<V: DeserializeSeed<'de>>(&mut self, seed: V) -> Result<V::Value, Error> {
        seed.deserialize(&mut *self.unpacker)
    }
}

/// An enum whose variant has content.
impl<'a, 'de> EnumAccess<'de> for Inside<'a, 'de> {
    type Error = Error;
    type Variant = Inside<'a, 'de>;

    fn variant_seed<V: DeserializeSeed<'de>>(
        self,
        seed: V,
    ) -> Result<(V::Value, Self::Variant), Error> {
        let name = self.0.key()?.ok_or_else(broken)?;
        Ok((seed.deserialize(KeyText(name))?, self))
    }
}

impl<'de> VariantAccess<'de> for Inside<'_, 'de> {
    type Error = Error;

    fn unit_variant(self) -> Result<(), Error> {
        <()>::deserialize(self.0)
    }

    fn newtype_variant_seed<T: DeserializeSeed<'de>>(self, seed: T) -> Result<T::Value, Error> {
        seed.deserialize(self.0)
    }

    fn tuple_variant<V: Visitor<'de>>(self, _: usize, visitor: V) -> Result<V::Value, Error> {
        self.0.deserialize_any(visitor)
    }

    fn struct_variant<V: Visitor<'de>>(
        self,
        _: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value, Error> {
        self.0.deserialize_any(visitor)
    }
}

impl<'de> Deserializer<'de> for &mut Unpacker<'de> {
    type Error = Error;

    fn deserialize_any<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        let [tag] = self.sized()?;
        let whole = match tag {
            PACKED_NONE => return visitor.visit_unit(),
            PACKED_FALSE => return visitor.visit_bool(false),
            PACKED_TRUE => return visitor.visit_bool(true),
            PACKED_INT => i32::from_le_bytes(self.sized()?).into(),
            PACKED_WHOLE => i64::from_le_bytes(self.sized()?),
            PACKED_REAL => return visitor.visit_f64(f64::from_le_bytes(self.sized()?)),
            PACKED_SHORT => {
                // 0.1 stays 0.1 where nobody asks for a short number.
                let short = f32::from_le_bytes(self.sized()?).to_string();
                return visitor.visit_f64(short.parse().map_err(|_| broken())?);
            }
            PACKED_TEXT => return visitor.visit_borrowed_str(self.run()?),
            PACKED_DIGITS => {
                let digits = self.run()?;
                return if let Ok(value) = digits.parse() {
                    visitor.visit_u64(value)
                } else if let Ok(value) = digits.parse() {
                    visitor.visit_i128(value)
                } else {
                    let value = digits.parse();
                    visitor.visit_u128(value.map_err(|_| {
                        de::Error::custom(format!("no integer of Rust holds {digits}"))
                    })?)
                };
            }
            PACKED_LIST => {
                return self.deeper(|inside| {
                    let value = visitor.visit_seq(Inside(inside))?;
                    if inside.passes(PACKED_END) {
                        Ok(value)
                    } else {
                        Err(de::Error::custom("the list is longer than its type"))
                    }
                });
            }
            PACKED_RECORD => {
                return self.deeper(|inside| {
                    let mut fields = Fields {
                        unpacker: inside,
                        ended: false,
                    };
                    let value = visitor.visit_map(&mut fields)?;
                    // A visitor may stop once it has what it wants, as long as nothing is left.
                    if fields.ended || inside.key()?.is_none() {
                        Ok(value)
                    } else {
                        Err(de::Error::custom(
                            "the record has more fields than its type",
                        ))
                    }
                });
            }
            _ => return Err(broken()),
        };
        // As serde_json tells them apart, which also decides the words of a refusal.
        match u64::try_from(whole) {
            Ok(natural) => visitor.visit_u64(natural),
            Err(_) => visitor.visit_i64(whole),
        }
    }

    fn deserialize_f32<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        if self.passes(PACKED_SHORT) {
            return visitor.visit_f32(f32::from_le_bytes(self.sized()?));
        }
        self.deserialize_any(visitor)
    }

    fn deserialize_option<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        if self.passes(PACKED_NONE) {
            visitor.visit_none()
        } else {
            visitor.visit_some(self)
        }
    }

    fn deserialize_newtype_struct<V: Visitor<'de>>(
        self,
        name: &'static str,
        visitor: V,
    ) -> Result<V::Value, Error> {
        if name == RAW_JSON {
            let mut json = String::new();
            self.print(&mut json)?;
            return serde_json::Deserializer::from_reader(json.as_bytes())
                .deserialize_newtype_struct(name, visitor)
                .map_err(de::Error::custom);
        }
        visitor.visit_newtype_struct(self)
    }

    fn deserialize_enum<V: Visitor<'de>>(
        self,
        _: &'static str,
        _: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value, Error> {
        if !self.passes(PACKED_RECORD) {
            if self.passes(PACKED_TEXT) {
                return visitor.visit_enum(BorrowedStrDeserializer::new(self.run()?));
            }
            return Err(de::Error::custom("expected the name of a variant"));
        }
        self.deeper(|inside| {
            let value = visitor.visit_enum(Inside(inside))?;
            match inside.key()? {
                None => Ok(value),
                Some(_) => Err(de::Error::custom("expected one variant")),
            }
        })
    }

    fn deserialize_bytes<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        if self.passes(PACKED_TEXT) {
            return visitor.visit_borrowed_bytes(self.run()?.as_bytes());
        }
        self.deserialize_any(visitor)
    }

    fn deserialize_byte_buf<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        self.deserialize_bytes(visitor)
    }

    forward_to_deserialize_any! {
        bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f64 char str string unit unit_struct
        seq tuple tuple_struct map struct identifier ignored_any
    }
}

/// The name of a field, or a key whose type was printed as a text.
struct KeyText<'de>(&'de str);

macro_rules! parsed_keys {
    ($($method:ident => $visit:ident;)*) => {
        $(fn $method<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
            match self.0.parse() {
                Ok(value) => visitor.$visit(value),
                Err(_) => visitor.visit_borrowed_str(self.0),
            }
        })*
    };
}

impl<'de> Deserializer<'de> for KeyText<'de> {
    type Error = Error;

    fn deserialize_any<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        visitor.visit_borrowed_str(self.0)
    }

    parsed_keys! {
        deserialize_bool => visit_bool;
        deserialize_i8 => visit_i64;
        deserialize_i16 => visit_i64;
        deserialize_i32 => visit_i64;
        deserialize_i64 => visit_i64;
        deserialize_i128 => visit_i128;
        deserialize_u8 => visit_u64;
        deserialize_u16 => visit_u64;
        deserialize_u32 => visit_u64;
        deserialize_u64 => visit_u64;
        deserialize_u128 => visit_u128;
        deserialize_f32 => visit_f32;
        deserialize_f64 => visit_f64;
    }

    fn deserialize_option<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        visitor.visit_some(self)
    }

    fn deserialize_newtype_struct<V: Visitor<'de>>(
        self,
        _: &'static str,
        visitor: V,
    ) -> Result<V::Value, Error> {
        visitor.visit_newtype_struct(self)
    }

    fn deserialize_enum<V: Visitor<'de>>(
        self,
        _: &'static str,
        _: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value, Error> {
        visitor.visit_enum(self.0.into_deserializer())
    }

    fn deserialize_bytes<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        visitor.visit_borrowed_bytes(self.0.as_bytes())
    }

    fn deserialize_byte_buf<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        self.deserialize_bytes(visitor)
    }

    forward_to_deserialize_any! {
        char str string unit unit_struct seq tuple tuple_struct map struct identifier ignored_any
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use serde::{Deserialize, Serialize, de::DeserializeOwned};
    use serde_json::{Value, value::RawValue};

    use super::{super::Reply, read, write};

    fn packed(value: &impl Serialize) -> Vec<u8> {
        let mut reply = Reply::detached();
        write(&mut reply, value).expect("a form in bytes");
        reply.written()[1..].to_vec()
    }

    #[derive(Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
    enum Side {
        Left,
        Right,
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    enum Choice {
        Alone,
        One(Option<f32>),
        Two(u8, String),
        Named { side: Side, last: () },
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    #[serde(tag = "kind")]
    enum Tagged {
        A { number: f64 },
        B(BTreeMap<String, i64>),
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    #[serde(untagged)]
    enum Any {
        Whole(i64),
        Real(f64),
        Text(String),
        Many(Vec<Any>),
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    struct Everything {
        choices: Vec<Choice>,
        tagged: (Tagged, Tagged),
        any: Any,
        letters: BTreeMap<char, bool>,
        numbers: BTreeMap<i16, u64>,
        truths: BTreeMap<bool, i128>,
        sides: BTreeMap<Side, u128>,
        #[serde(skip_serializing_if = "Option::is_none")]
        absent: Option<u8>,
        #[serde(flatten)]
        more: BTreeMap<String, Value>,
    }

    fn everything() -> Everything {
        Everything {
            choices: vec![
                Choice::Alone,
                Choice::One(Some(0.1)),
                Choice::One(None),
                Choice::Two(255, "é\0\"".into()),
                Choice::Named {
                    side: Side::Left,
                    last: (),
                },
            ],
            tagged: (
                Tagged::A { number: -0.5 },
                Tagged::B([("x".into(), i64::MIN)].into()),
            ),
            any: Any::Many(vec![
                Any::Whole(-1),
                Any::Real(1.5),
                Any::Text(String::new()),
            ]),
            letters: [('ü', true), ('a', false)].into(),
            numbers: [(-1, u64::MAX), (7, 0)].into(),
            truths: [(true, -7), (false, 1)].into(),
            sides: [(Side::Left, 1 << 40), (Side::Right, 2)].into(),
            absent: None,
            more: [("other".into(), serde_json::json!([null, {"a": 1.5}]))].into(),
        }
    }

    fn same_as_json<T: Serialize + DeserializeOwned + PartialEq + std::fmt::Debug>(value: &T) {
        let bytes = packed(value);
        assert_eq!(&read::<T>(&bytes).expect("fits"), value);
        // Without a type of its own a value has to look as it does in JSON.
        let json = serde_json::to_string(value).expect("JSON");
        if let Ok(json) = serde_json::from_str::<Value>(&json) {
            assert_eq!(read::<Value>(&bytes).expect("fits"), json);
        }
    }

    #[test]
    fn bytes_say_what_json_says() {
        same_as_json(&everything().choices);
        same_as_json(&everything().tagged);
        same_as_json(&everything().any);
        same_as_json(&everything().more);
        same_as_json(&everything());
        for wide in [i128::MIN, 1 << 64] {
            let bytes = packed(&wide);
            assert_eq!(read::<i128>(&bytes).expect("fits"), wide);
            // JSON would round it to a fraction.
            assert!(read::<Value>(&bytes).is_err());
        }
        assert_eq!(read::<u128>(&packed(&u128::MAX)).expect("fits"), u128::MAX);
    }

    #[test]
    fn raw_json_can_be_asked_for() {
        let value = serde_json::json!({"a": [1, -2.5, "\"", null, true, {}], "b": []});
        let bytes = packed(&(&value, u128::MAX));
        let (raw, digits): (Box<RawValue>, Box<RawValue>) = read(&bytes).expect("fits");
        assert_eq!(raw.get(), value.to_string());
        assert_eq!(digits.get(), u128::MAX.to_string());
    }

    #[test]
    fn bytes_that_do_not_fit_are_refused() {
        let bytes = packed(&everything());
        for end in 0..bytes.len() {
            assert!(read::<Everything>(&bytes[..end]).is_err(), "cut at {end}");
        }
        for at in 0..bytes.len() {
            for other in [0, 4, 9, 14, 15, 127, 255] {
                let mut changed = bytes.clone();
                changed[at] = other;
                // Some of these are other values. None may panic.
                drop(read::<Everything>(&changed));
                drop(read::<Value>(&changed));
            }
        }
        let mut deep = Value::Null;
        for _ in 0..200 {
            deep = Value::Array(vec![deep]);
        }
        assert!(read::<Value>(&packed(&deep)).is_err());
        assert!(read::<u8>(&packed(&256)).is_err());
        assert!(read::<(u8,)>(&packed(&(1, 2))).is_err());
    }
}
