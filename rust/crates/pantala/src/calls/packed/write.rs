//! The writer of packed values.

use serde_core::{
    de::value::Error,
    ser::{
        self, Impossible, Serialize, SerializeMap, SerializeSeq, SerializeStruct,
        SerializeStructVariant, SerializeTuple, SerializeTupleStruct, SerializeTupleVariant,
        Serializer,
    },
};

use super::{
    super::{
        Reply,
        exact_numbers::{holds_digits, is_private},
        held::{self, Marker},
        stack::deeper,
        wire::{
            KEY_END, KEY_NAMES, KEY_TEXT, PACKED, PACKED_BIG, PACKED_BYTES, PACKED_DIGITS,
            PACKED_END, PACKED_FALSE, PACKED_INT, PACKED_LIST, PACKED_NONE, PACKED_OBJECT,
            PACKED_REAL, PACKED_RECORD, PACKED_ROWS, PACKED_SHORT, PACKED_TEXT, PACKED_TRUE,
            PACKED_WHOLE,
        },
    },
    rows::Rows,
};
use crate::types::Text;

/// Write the value. Whatever JSON can say has a form here, so a client in another language needs one
/// reader.
pub fn write(reply: &mut Reply<'_>, value: &(impl Serialize + ?Sized)) -> Result<(), Error> {
    reply.bytes(&[PACKED]);
    value.serialize(&mut Packer {
        reply,
        names: Vec::new(),
        last: 0,
    })
}

pub(super) struct Packer<'a, 'caller> {
    pub(super) reply: &'a mut Reply<'caller>,
    /// Each name and which one followed it last time. Records repeat, so that is nearly always
    /// the next one again.
    names: Vec<(&'static str, usize)>,
    last: usize,
}

impl Packer<'_, '_> {
    #[inline]
    fn four(&mut self, tag: u8, [a, b, c, d]: [u8; 4]) {
        self.reply.bytes(&[tag, a, b, c, d]);
    }

    #[inline]
    pub(super) fn eight(&mut self, tag: u8, [a, b, c, d, e, f, g, h]: [u8; 8]) {
        self.reply.bytes(&[tag, a, b, c, d, e, f, g, h]);
    }

    /// Its length and the bytes.
    fn run(&mut self, bytes: &[u8]) -> Result<(), Error> {
        let length = u32::try_from(bytes.len()).map_err(ser::Error::custom)?;
        self.reply.bytes(&length.to_le_bytes());
        self.reply.bytes(bytes);
        Ok(())
    }

    pub(super) fn tagged(&mut self, tag: u8, bytes: &[u8]) -> Result<(), Error> {
        self.reply.bytes(&[tag]);
        self.run(bytes)
    }

    #[inline]
    pub(super) fn whole(&mut self, value: i64) {
        if let Ok(small) = i32::try_from(value) {
            self.four(PACKED_INT, small.to_le_bytes());
        } else {
            self.eight(PACKED_WHOLE, value.to_le_bytes());
        }
    }

    fn wide(&mut self, value: impl TryInto<i64> + ToString + Copy) -> Result<(), Error> {
        if let Ok(value) = value.try_into() {
            self.whole(value);
            return Ok(());
        }
        self.tagged(PACKED_DIGITS, value.to_string().as_bytes())
    }

    fn marked(&mut self, marker: Marker) -> Result<(), Error> {
        match marker {
            Marker::Object(id, class) => {
                self.four(PACKED_OBJECT, id.to_le_bytes());
                self.run(class.as_bytes())
            }
            Marker::Bytes(start, _) => {
                held::take_bytes(start, |bytes| self.tagged(PACKED_BYTES, bytes))
            }
            Marker::Digits(digits) => self.tagged(PACKED_BIG, digits.as_bytes()),
            Marker::OddNumber(_) => unreachable!("only the wrapper around JSON makes these"),
        }
    }

    #[inline]
    fn key(&mut self, name: &'static str) -> Result<(), Error> {
        let guess = self.names.get(self.last).map_or(0, |last| last.1);
        match self.names.get(guess) {
            Some(known) if std::ptr::eq(known.0, name) => {
                self.last = guess;
                self.reply.bytes(&(guess as u16).to_le_bytes());
                Ok(())
            }
            _ => self.other_key(name),
        }
    }

    /// A name that did not follow the last one before.
    fn other_key(&mut self, name: &'static str) -> Result<(), Error> {
        let same = |known: &(&'static str, usize)| std::ptr::eq(known.0, name);
        let at = if let Some(found) = self.names.iter().position(same) {
            found
        } else {
            let new = self.names.len();
            if new >= usize::from(KEY_TEXT) {
                return self.text_key(name);
            }
            self.names.push((name, 0));
            self.reply.bytes(&KEY_NAMES.to_le_bytes());
            self.reply.bytes(&1_u16.to_le_bytes());
            self.run(name.as_bytes())?;
            new
        };
        if let Some(last) = self.names.get_mut(self.last) {
            last.1 = at;
        }
        self.last = at;
        self.reply.bytes(&(at as u16).to_le_bytes());
        Ok(())
    }

    pub(super) fn text_key(&mut self, name: &str) -> Result<(), Error> {
        self.reply.bytes(&KEY_TEXT.to_le_bytes());
        self.run(name.as_bytes())
    }

    pub(super) fn end_record(&mut self) {
        self.reply.bytes(&KEY_END.to_le_bytes());
    }

    fn rows(&mut self, rows: &Rows) -> Result<(), Error> {
        if rows.count == 0 {
            return Ok(());
        }
        self.reply.bytes(&[PACKED_ROWS]);
        for (name, kind) in &rows.fields {
            self.key(name)?;
            self.reply.bytes(&[*kind]);
        }
        self.end_record();
        self.reply.bytes(&rows.count.to_le_bytes());
        self.reply.bytes(&rows.bytes);
        Ok(())
    }
}

/// A list. Its elements are tried as rows until one is something else.
pub(super) struct List<'p, 'a, 'caller> {
    packer: &'p mut Packer<'a, 'caller>,
    rows: Option<Rows>,
}

impl SerializeSeq for List<'_, '_, '_> {
    type Ok = ();
    type Error = Error;

    #[inline]
    fn serialize_element<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<(), Error> {
        if let Some(rows) = &mut self.rows {
            if rows.take(value) {
                return Ok(());
            }
            self.packer.rows(rows)?;
            self.rows = None;
        }
        value.serialize(&mut *self.packer)
    }

    fn end(self) -> Result<(), Error> {
        if let Some(rows) = &self.rows {
            self.packer.rows(rows)?;
        }
        self.packer.reply.bytes(&[PACKED_END]);
        Ok(())
    }
}

/// A list or record that is being written.
pub(super) struct Open<'p, 'a, 'caller> {
    packer: &'p mut Packer<'a, 'caller>,
    /// It lies in the record that names the variant of an enum.
    named: bool,
    /// Its only field is a text to pass to [`Packer::raw`].
    raw: bool,
}

impl Open<'_, '_, '_> {
    fn end_list(self) {
        self.packer.reply.bytes(&[PACKED_END]);
        if self.named {
            self.packer.end_record();
        }
    }

    fn end_fields(self) {
        if self.raw {
            return;
        }
        self.packer.end_record();
        if self.named {
            self.packer.end_record();
        }
    }
}

macro_rules! packed_numbers {
    ($($method:ident($ty:ty);)*) => {
        $(#[inline]
        fn $method(self, value: $ty) -> Result<(), Error> {
            self.four(PACKED_INT, i32::from(value).to_le_bytes());
            Ok(())
        })*
    };
}

impl<'p, 'a, 'caller> Serializer for &'p mut Packer<'a, 'caller> {
    type Ok = ();
    type Error = Error;
    type SerializeSeq = List<'p, 'a, 'caller>;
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
    fn serialize_u32(self, value: u32) -> Result<(), Error> {
        self.whole(value.into());
        Ok(())
    }

    #[inline]
    fn serialize_i64(self, value: i64) -> Result<(), Error> {
        self.whole(value);
        Ok(())
    }

    fn serialize_u64(self, value: u64) -> Result<(), Error> {
        // Objects and bytes ask for this number.
        if value == u64::MAX
            && let Some(marker) = held::take_marker()
        {
            return self.marked(marker);
        }
        self.wide(value)
    }

    fn serialize_i128(self, value: i128) -> Result<(), Error> {
        self.wide(value)
    }

    fn serialize_u128(self, value: u128) -> Result<(), Error> {
        self.wide(value)
    }

    #[inline]
    fn serialize_f32(self, value: f32) -> Result<(), Error> {
        self.four(PACKED_SHORT, value.to_le_bytes());
        Ok(())
    }

    #[inline]
    fn serialize_f64(self, value: f64) -> Result<(), Error> {
        self.eight(PACKED_REAL, value.to_le_bytes());
        Ok(())
    }

    #[inline]
    fn serialize_bool(self, value: bool) -> Result<(), Error> {
        self.reply
            .bytes(&[if value { PACKED_TRUE } else { PACKED_FALSE }]);
        Ok(())
    }

    fn serialize_char(self, value: char) -> Result<(), Error> {
        self.serialize_str(value.encode_utf8(&mut [0; 4]))
    }

    fn serialize_str(self, value: &str) -> Result<(), Error> {
        self.tagged(PACKED_TEXT, value.as_bytes())
    }

    fn serialize_bytes(self, value: &[u8]) -> Result<(), Error> {
        self.collect_seq(value)
    }

    #[inline]
    fn serialize_none(self) -> Result<(), Error> {
        self.reply.bytes(&[PACKED_NONE]);
        Ok(())
    }

    fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<(), Error> {
        value.serialize(self)
    }

    fn serialize_unit(self) -> Result<(), Error> {
        self.serialize_none()
    }

    fn serialize_unit_struct(self, _: &'static str) -> Result<(), Error> {
        self.serialize_none()
    }

    fn serialize_unit_variant(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
    ) -> Result<(), Error> {
        self.serialize_str(variant)
    }

    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        name: &'static str,
        value: &T,
    ) -> Result<(), Error> {
        if holds_digits(name) {
            let digits = value.serialize(Text).map_err(ser::Error::custom)?;
            return self.raw(&digits);
        }
        value.serialize(self)
    }

    fn serialize_newtype_variant<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
        value: &T,
    ) -> Result<(), Error> {
        deeper()?;
        self.reply.bytes(&[PACKED_RECORD]);
        self.key(variant)?;
        value.serialize(&mut *self)?;
        self.end_record();
        Ok(())
    }

    fn serialize_seq(self, _: Option<usize>) -> Result<Self::SerializeSeq, Error> {
        deeper()?;
        self.reply.bytes(&[PACKED_LIST]);
        Ok(List {
            packer: self,
            rows: Some(Rows::default()),
        })
    }

    fn serialize_tuple(self, _: usize) -> Result<Self::SerializeTuple, Error> {
        deeper()?;
        self.reply.bytes(&[PACKED_LIST]);
        Ok(Open {
            packer: self,
            named: false,
            raw: false,
        })
    }

    fn serialize_tuple_struct(
        self,
        _: &'static str,
        length: usize,
    ) -> Result<Self::SerializeTupleStruct, Error> {
        self.serialize_tuple(length)
    }

    fn serialize_tuple_variant(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
        _: usize,
    ) -> Result<Self::SerializeTupleVariant, Error> {
        deeper()?;
        self.reply.bytes(&[PACKED_RECORD]);
        self.key(variant)?;
        self.reply.bytes(&[PACKED_LIST]);
        Ok(Open {
            packer: self,
            named: true,
            raw: false,
        })
    }

    fn serialize_map(self, _: Option<usize>) -> Result<Self::SerializeMap, Error> {
        deeper()?;
        self.reply.bytes(&[PACKED_RECORD]);
        Ok(Open {
            packer: self,
            named: false,
            raw: false,
        })
    }

    fn serialize_struct(
        self,
        name: &'static str,
        _: usize,
    ) -> Result<Self::SerializeStruct, Error> {
        // Raw JSON and exact numbers are records of one text.
        if is_private(name) {
            return Ok(Open {
                packer: self,
                named: false,
                raw: true,
            });
        }
        self.serialize_map(None)
    }

    fn serialize_struct_variant(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
        _: usize,
    ) -> Result<Self::SerializeStructVariant, Error> {
        deeper()?;
        self.reply.bytes(&[PACKED_RECORD]);
        self.key(variant)?;
        self.reply.bytes(&[PACKED_RECORD]);
        Ok(Open {
            packer: self,
            named: true,
            raw: false,
        })
    }
}

macro_rules! elements {
    ($($kind:ident::$method:ident;)*) => {
        $(impl $kind for Open<'_, '_, '_> {
            type Ok = ();
            type Error = Error;

            fn $method<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<(), Error> {
                value.serialize(&mut *self.packer)
            }

            fn end(self) -> Result<(), Error> {
                self.end_list();
                Ok(())
            }
        })*
    };
}
elements! {
    SerializeTuple::serialize_element;
    SerializeTupleStruct::serialize_field;
    SerializeTupleVariant::serialize_field;
}

macro_rules! fields {
    ($($kind:ident)*) => {
        $(impl $kind for Open<'_, '_, '_> {
            type Ok = ();
            type Error = Error;

            fn serialize_field<T: Serialize + ?Sized>(
                &mut self,
                key: &'static str,
                value: &T,
            ) -> Result<(), Error> {
                if self.raw {
                    let text = serde_json::to_value(value).map_err(ser::Error::custom)?;
                    let broken = || ser::Error::custom("the raw JSON is no text");
                    let text = text.as_str().ok_or_else(broken)?;
                    return self.packer.raw(text);
                }
                self.packer.key(key)?;
                value.serialize(&mut *self.packer)
            }

            fn end(self) -> Result<(), Error> {
                self.end_fields();
                Ok(())
            }
        })*
    };
}
fields! { SerializeStruct SerializeStructVariant }

impl SerializeMap for Open<'_, '_, '_> {
    type Ok = ();
    type Error = Error;

    fn serialize_key<T: Serialize + ?Sized>(&mut self, key: &T) -> Result<(), Error> {
        key.serialize(Key(self.packer))
    }

    fn serialize_value<T: Serialize + ?Sized>(&mut self, value: &T) -> Result<(), Error> {
        value.serialize(&mut *self.packer)
    }

    fn end(self) -> Result<(), Error> {
        self.end_fields();
        Ok(())
    }
}

/// The key of a map, which is a text in JSON whatever its type is.
struct Key<'p, 'a, 'caller>(&'p mut Packer<'a, 'caller>);

macro_rules! printed_keys {
    ($($method:ident($ty:ty);)*) => {
        $(fn $method(self, value: $ty) -> Result<(), Error> {
            self.0.text_key(&value.to_string())
        })*
    };
}

/// A fraction looks as JSON prints it, which is `1.0` where Rust prints `1`.
macro_rules! fraction_keys {
    ($($method:ident($ty:ty);)*) => {
        $(fn $method(self, value: $ty) -> Result<(), Error> {
            if !value.is_finite() {
                return Err(ser::Error::custom("a key must be finite"));
            }
            let text = serde_json::to_string(&value).map_err(ser::Error::custom)?;
            self.0.text_key(&text)
        })*
    };
}

fn no_key<T>() -> Result<T, Error> {
    Err(ser::Error::custom(
        "a key must be a text, a number or a truth value",
    ))
}

macro_rules! no_keys {
    ($($method:ident($($argument:ty),*) -> $ok:ty;)*) => {
        $(fn $method(self, $(_: $argument),*) -> Result<$ok, Error> { no_key() })*
    };
}

impl Serializer for Key<'_, '_, '_> {
    type Ok = ();
    type Error = Error;
    type SerializeSeq = Impossible<(), Error>;
    type SerializeTuple = Impossible<(), Error>;
    type SerializeTupleStruct = Impossible<(), Error>;
    type SerializeTupleVariant = Impossible<(), Error>;
    type SerializeMap = Impossible<(), Error>;
    type SerializeStruct = Impossible<(), Error>;
    type SerializeStructVariant = Impossible<(), Error>;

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

    fraction_keys! {
        serialize_f32(f32);
        serialize_f64(f64);
    }

    no_keys! {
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

    fn serialize_char(self, value: char) -> Result<(), Error> {
        self.0.text_key(value.encode_utf8(&mut [0; 4]))
    }

    fn serialize_str(self, value: &str) -> Result<(), Error> {
        self.0.text_key(value)
    }

    fn serialize_unit_variant(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
    ) -> Result<(), Error> {
        self.0.key(variant)
    }

    fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<(), Error> {
        value.serialize(self)
    }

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
        no_key()
    }
}
