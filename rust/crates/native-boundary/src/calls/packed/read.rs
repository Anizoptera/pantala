//! The reader of packed values.

use serde_core::{
    Deserialize,
    de::{
        self, DeserializeSeed, Deserializer, EnumAccess, IntoDeserializer, MapAccess, SeqAccess,
        VariantAccess, Visitor,
        value::{BorrowedStrDeserializer, Error},
    },
    forward_to_deserialize_any,
};

use super::super::{
    utf8,
    wire::{
        KEY_END, KEY_NAMES, KEY_TEXT, PACKED_DIGITS, PACKED_END, PACKED_FALSE, PACKED_INT,
        PACKED_LIST, PACKED_NONE, PACKED_REAL, PACKED_RECORD, PACKED_ROWS, PACKED_SHORT,
        PACKED_TEXT, PACKED_TRUE, PACKED_WHOLE,
    },
};

/// `serde_json` stops here too, long before the stack ends.
const DEEPEST: u8 = 128;
/// Raw JSON crosses inside a type of this name.
const RAW_JSON: &str = "$serde_json::private::RawValue";

const TOO_MANY_FIELDS: &str = "the record has more fields than its type";

/// Read what a caller wrote behind the first byte.
pub fn read<'de, T: Deserialize<'de>>(bytes: &'de [u8]) -> Result<T, Error> {
    let mut unpacker = Unpacker {
        rest: bytes,
        names: Vec::new(),
        depth: 0,
        said: None,
        rows: None,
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

/// As serde_json tells them apart, which also decides the words of a refusal.
#[inline]
fn whole<'de, V: Visitor<'de>>(whole: i64, visitor: V) -> Result<V::Value, Error> {
    match u64::try_from(whole) {
        Ok(natural) => visitor.visit_u64(natural),
        Err(_) => visitor.visit_i64(whole),
    }
}

/// 0.1 stays 0.1 where nobody asks for a short number.
fn lengthened(short: f32) -> Result<f64, Error> {
    short.to_string().parse().map_err(|_| broken())
}

/// Hand JSON to the type that keeps it as text.
fn printed<'de, V: Visitor<'de>>(json: &str, visitor: V) -> Result<V::Value, Error> {
    serde_json::Deserializer::from_reader(json.as_bytes())
        .deserialize_newtype_struct(RAW_JSON, visitor)
        .map_err(de::Error::custom)
}

struct Unpacker<'de> {
    rest: &'de [u8],
    names: Vec<&'de str>,
    depth: u8,
    /// The kind of the next value, where the rows around it said so before.
    said: Option<u8>,
    /// Boxed, because every other value pays for the room this takes.
    rows: Option<Box<Rows<'de>>>,
}

/// Records whose names and kinds stand before the first of them.
struct Rows<'de> {
    fields: Vec<(&'de str, u8)>,
    /// The next field of the current one.
    next: usize,
    left: u32,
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
        utf8(bytes).map_err(de::Error::custom)
    }

    fn tag(&mut self) -> Result<u8, Error> {
        if let Some(said) = self.said.take() {
            return Ok(said);
        }
        let [tag] = self.sized()?;
        Ok(tag)
    }

    /// Pass the kind of the next value if it is this one.
    #[inline]
    fn passes(&mut self, tag: u8) -> bool {
        if let Some(said) = self.said {
            let found = said == tag;
            if found {
                self.said = None;
            }
            return found;
        }
        let found = self.rest.first() == Some(&tag);
        if found {
            self.rest = &self.rest[1..];
        }
        found
    }

    /// The name of the next field, or nothing at the end of the record.
    #[inline]
    fn key(&mut self) -> Result<Option<&'de str>, Error> {
        if let Some(rows) = &mut self.rows {
            let Some((name, kind)) = rows.fields.get(rows.next) else {
                return Ok(None);
            };
            rows.next += 1;
            // A truth says its kind itself.
            self.said = (*kind != PACKED_TRUE).then_some(*kind);
            return Ok(Some(name));
        }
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

    /// Whether the list goes on. Each row then looks like any other record.
    #[inline]
    fn more(&mut self) -> Result<bool, Error> {
        if self.rows.is_none() {
            let next = *self.rest.first().ok_or_else(broken)?;
            if next != PACKED_ROWS {
                return Ok(next != PACKED_END);
            }
        }
        self.more_with_rows()
    }

    #[inline(never)]
    fn more_with_rows(&mut self) -> Result<bool, Error> {
        loop {
            if let Some(rows) = &mut self.rows {
                if rows.left != 0 {
                    rows.left -= 1;
                    rows.next = 0;
                    self.said = Some(PACKED_RECORD);
                    return Ok(true);
                }
                self.rows = None;
            }
            if !self.passes(PACKED_ROWS) {
                return Ok(*self.rest.first().ok_or_else(broken)? != PACKED_END);
            }
            let mut fields = Vec::new();
            while let Some(name) = self.key()? {
                let [kind] = self.sized()?;
                fields.push((name, kind));
            }
            let left = u32::from_le_bytes(self.sized()?);
            // Any number of empty records would need no bytes at all.
            if fields.is_empty() {
                return Err(broken());
            }
            self.rows = Some(Box::new(Rows {
                fields,
                next: 0,
                left,
            }));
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
            while self.more()? {
                if !out.ends_with('[') {
                    out.push(',');
                }
                self.deeper(|inside| inside.print(out))?;
            }
            self.passes(PACKED_END);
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
        if !self.0.more()? {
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
        let whole = match self.tag()? {
            PACKED_NONE => return visitor.visit_unit(),
            PACKED_FALSE => return visitor.visit_bool(false),
            PACKED_TRUE => return visitor.visit_bool(true),
            PACKED_INT => i32::from_le_bytes(self.sized()?).into(),
            PACKED_WHOLE => i64::from_le_bytes(self.sized()?),
            PACKED_REAL => return visitor.visit_f64(f64::from_le_bytes(self.sized()?)),
            PACKED_SHORT => {
                return visitor.visit_f64(lengthened(f32::from_le_bytes(self.sized()?))?);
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
                    if !inside.more()? && inside.passes(PACKED_END) {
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
                        Err(de::Error::custom(TOO_MANY_FIELDS))
                    }
                });
            }
            _ => return Err(broken()),
        };
        self::whole(whole, visitor)
    }

    #[inline]
    fn deserialize_struct<V: Visitor<'de>>(
        self,
        _: &'static str,
        _: &'static [&'static str],
        visitor: V,
    ) -> Result<V::Value, Error> {
        // The same as below, for the type that nearly every row belongs to.
        if self.said == Some(PACKED_RECORD)
            && let Some(rows) = &mut self.rows
        {
            self.said = None;
            let mut fields = RowFields {
                rest: &mut self.rest,
                fields: rows.fields.iter(),
                kind: PACKED_NONE,
            };
            let value = visitor.visit_map(&mut fields)?;
            return if fields.fields.as_slice().is_empty() {
                Ok(value)
            } else {
                Err(de::Error::custom(TOO_MANY_FIELDS))
            };
        }
        self.deserialize_any(visitor)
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
            return printed(&json, visitor);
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
        seq tuple tuple_struct map identifier ignored_any
    }
}

/// The fields of one row.
struct RowFields<'a, 'de> {
    rest: &'a mut &'de [u8],
    fields: std::slice::Iter<'a, (&'de str, u8)>,
    kind: u8,
}

impl<'de> MapAccess<'de> for RowFields<'_, 'de> {
    type Error = Error;

    #[inline]
    fn next_key_seed<K: DeserializeSeed<'de>>(
        &mut self,
        seed: K,
    ) -> Result<Option<K::Value>, Error> {
        let Some((name, kind)) = self.fields.next() else {
            return Ok(None);
        };
        self.kind = *kind;
        seed.deserialize(KeyText(name)).map(Some)
    }

    #[inline]
    fn next_value_seed<V: DeserializeSeed<'de>>(&mut self, seed: V) -> Result<V::Value, Error> {
        seed.deserialize(RowField {
            rest: self.rest,
            kind: self.kind,
        })
    }
}

/// One number or truth of a row.
struct RowField<'a, 'de> {
    rest: &'a mut &'de [u8],
    kind: u8,
}

impl RowField<'_, '_> {
    #[inline]
    fn sized<const N: usize>(&mut self) -> Result<[u8; N], Error> {
        let (bytes, rest) = self.rest.split_first_chunk().ok_or_else(broken)?;
        *self.rest = rest;
        Ok(*bytes)
    }
}

impl<'de> Deserializer<'de> for RowField<'_, 'de> {
    type Error = Error;

    #[inline]
    fn deserialize_any<V: Visitor<'de>>(mut self, visitor: V) -> Result<V::Value, Error> {
        match self.kind {
            PACKED_INT => whole(i32::from_le_bytes(self.sized()?).into(), visitor),
            PACKED_WHOLE => whole(i64::from_le_bytes(self.sized()?), visitor),
            PACKED_REAL => visitor.visit_f64(f64::from_le_bytes(self.sized()?)),
            PACKED_SHORT => visitor.visit_f64(lengthened(f32::from_le_bytes(self.sized()?))?),
            PACKED_TRUE => {
                let [truth] = self.sized()?;
                visitor.visit_bool(truth == PACKED_TRUE)
            }
            _ => Err(broken()),
        }
    }

    #[inline]
    fn deserialize_f32<V: Visitor<'de>>(mut self, visitor: V) -> Result<V::Value, Error> {
        if self.kind == PACKED_SHORT {
            return visitor.visit_f32(f32::from_le_bytes(self.sized()?));
        }
        self.deserialize_any(visitor)
    }

    fn deserialize_option<V: Visitor<'de>>(self, visitor: V) -> Result<V::Value, Error> {
        visitor.visit_some(self)
    }

    fn deserialize_newtype_struct<V: Visitor<'de>>(
        self,
        name: &'static str,
        visitor: V,
    ) -> Result<V::Value, Error> {
        if name == RAW_JSON {
            let json = serde_json::Value::deserialize(self)?.to_string();
            return printed(&json, visitor);
        }
        visitor.visit_newtype_struct(self)
    }

    forward_to_deserialize_any! {
        bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f64 char str string bytes byte_buf unit
        unit_struct seq tuple tuple_struct map struct enum identifier ignored_any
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
