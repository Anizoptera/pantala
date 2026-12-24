//! A list of flat records, sent as one column per field. JavaScript builds the objects from it, so
//! nothing is printed and parsed as text.
//!
//! The answer must equal what JSON would give, because the caller cannot see which one crossed. A
//! list that JSON would change in another way, or that is not flat, is left to JSON.

use std::fmt;

use serde_core::ser::{self, Impossible, Serialize, SerializeSeq, SerializeStruct, Serializer};

/// The first byte of columns. No JSON starts with it.
const COLUMNS: usize = 1;
/// JavaScript spends longer on setting up columns than on parsing a shorter list.
const FEWEST_RECORDS: usize = 8;
/// The same for bare values. JSON has no names to repeat there, so it stays ahead for longer.
const FEWEST_VALUES: usize = 64;

/// This list has to cross as JSON.
#[derive(Debug)]
pub struct NotFlat;

impl fmt::Display for NotFlat {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("not a list of flat records")
    }
}

impl std::error::Error for NotFlat {}

impl ser::Error for NotFlat {
    fn custom<T: fmt::Display>(_: T) -> Self {
        Self
    }
}

/// Write the list as columns. JSON has to run the same `Serialize` again after an error.
pub fn write(list: &impl Serialize) -> Result<Vec<u8>, NotFlat> {
    list.serialize(List)
}

enum Cell<'a> {
    Number(f64),
    Truth(bool),
    Text(&'a str),
    Null,
}

#[derive(Clone, Copy, PartialEq)]
#[repr(u8)]
enum State {
    Value,
    Null,
    /// `skip_serializing_if` left the field out.
    Absent,
}

enum Values {
    /// Only nulls so far.
    Unknown,
    Numbers(Vec<f64>),
    Truths(Vec<u8>),
    /// The length of each text in UTF-16 units, because JavaScript cuts by those.
    Texts(Vec<u32>, String),
}

struct Column {
    key: &'static str,
    values: Values,
    /// Empty while every row has a value.
    states: Vec<u8>,
}

impl Column {
    fn push(&mut self, row: usize, cell: Option<Cell<'_>>) -> Result<(), NotFlat> {
        let state = match cell {
            Some(Cell::Null) => State::Null,
            Some(_) => State::Value,
            None => State::Absent,
        };
        if state != State::Value && self.states.is_empty() {
            self.states.resize(row, State::Value as u8);
        }
        if state != State::Value || !self.states.is_empty() {
            self.states.push(state as u8);
        }
        if let Values::Unknown = self.values {
            // Rows without a value still take their place.
            self.values = match cell {
                Some(Cell::Number(_)) => Values::Numbers(vec![0.0; row]),
                Some(Cell::Truth(_)) => Values::Truths(vec![0; row]),
                Some(Cell::Text(_)) => Values::Texts(vec![0; row], String::new()),
                Some(Cell::Null) | None => Values::Unknown,
            };
        }
        match (&mut self.values, cell) {
            (Values::Numbers(list), Some(Cell::Number(number))) => list.push(number),
            (Values::Truths(list), Some(Cell::Truth(truth))) => list.push(truth.into()),
            (Values::Texts(lengths, all), Some(Cell::Text(text))) => {
                let units = if text.is_ascii() {
                    text.len()
                } else {
                    text.encode_utf16().count()
                };
                lengths.push(u32::try_from(units).map_err(|_| NotFlat)?);
                all.push_str(text);
            }
            (Values::Numbers(list), Some(Cell::Null) | None) => list.push(0.0),
            (Values::Truths(list), Some(Cell::Null) | None) => list.push(0),
            (Values::Texts(lengths, _), Some(Cell::Null) | None) => lengths.push(0),
            (Values::Unknown, _) => {}
            _ => return Err(NotFlat),
        }
        Ok(())
    }

    fn write(&self, out: &mut Vec<u8>) -> Result<(), NotFlat> {
        let (kind, text) = match &self.values {
            Values::Unknown => (0, ""),
            Values::Numbers(_) => (1, ""),
            Values::Truths(_) => (2, ""),
            Values::Texts(_, text) => (3, &**text),
        };
        words(
            out,
            [kind, usize::from(!self.states.is_empty()), text.len()],
        )?;
        part(out, &self.states);
        match &self.values {
            Values::Unknown => {}
            Values::Numbers(list) => part(out, super::memory(list)),
            Values::Truths(list) => part(out, list),
            Values::Texts(lengths, _) => part(out, super::memory(lengths)),
        }
        part(out, text.as_bytes());
        Ok(())
    }
}

fn words<const N: usize>(out: &mut Vec<u8>, words: [usize; N]) -> Result<(), NotFlat> {
    for word in words {
        out.extend_from_slice(&u32::try_from(word).map_err(|_| NotFlat)?.to_le_bytes());
    }
    part(out, &[]);
    Ok(())
}

/// Every part starts at a multiple of eight, so JavaScript reads the numbers in place.
fn part(out: &mut Vec<u8>, bytes: &[u8]) {
    out.extend_from_slice(bytes);
    out.resize(out.len().next_multiple_of(8), 0);
}

/// Accepts the list itself and nothing else.
struct List;

#[derive(Default)]
struct Rows {
    columns: Vec<Column>,
    /// How many rows the list says it has.
    expected: usize,
    rows: usize,
    bare: bool,
}

impl SerializeSeq for Rows {
    type Ok = Vec<u8>;
    type Error = NotFlat;

    fn serialize_element<T: Serialize + ?Sized>(&mut self, row: &T) -> Result<(), NotFlat> {
        row.serialize(Row(self))?;
        self.rows += 1;
        Ok(())
    }

    fn end(self) -> Result<Vec<u8>, NotFlat> {
        // Without a row there is no name to send.
        if self.rows == 0 {
            return Err(NotFlat);
        }
        // One text for all names, because each one JavaScript decodes takes time. It also finds the
        // code that builds these objects.
        let keys = if self.bare {
            String::new()
        } else {
            let keys: Vec<_> = self.columns.iter().map(|column| column.key).collect();
            serde_json::to_string(&keys).map_err(|_| NotFlat)?
        };
        let mut out = Vec::new();
        words(
            &mut out,
            [COLUMNS, self.rows, self.columns.len(), keys.len()],
        )?;
        part(&mut out, keys.as_bytes());
        for column in &self.columns {
            column.write(&mut out)?;
        }
        Ok(out)
    }
}

/// One element: a record or a bare value.
struct Row<'a>(&'a mut Rows);

impl Row<'_> {
    fn cell(self, cell: Cell<'_>) -> Result<(), NotFlat> {
        let Rows {
            columns,
            expected,
            rows,
            bare,
        } = self.0;
        if *rows == 0 {
            if *expected < FEWEST_VALUES {
                return Err(NotFlat);
            }
            *bare = true;
            columns.push(Column {
                key: "",
                values: Values::Unknown,
                states: Vec::new(),
            });
        }
        match columns.as_mut_slice() {
            [only] if *bare => only.push(*rows, Some(cell)),
            _ => Err(NotFlat),
        }
    }
}

/// The fields of one record. They must come in the same order in every row.
struct Fields<'a> {
    all: &'a mut Rows,
    next: usize,
}

impl Fields<'_> {
    fn put(&mut self, key: &'static str, cell: Option<Cell<'_>>) -> Result<(), NotFlat> {
        let Rows { columns, rows, .. } = &mut *self.all;
        if *rows == 0 {
            // Assigning this name in JavaScript would replace the prototype.
            if key == "__proto__" || columns.iter().any(|column| column.key == key) {
                return Err(NotFlat);
            }
            columns.push(Column {
                key,
                values: Values::Unknown,
                states: Vec::new(),
            });
        }
        let column = columns.get_mut(self.next).ok_or(NotFlat)?;
        // Nearly always the same constant, which is quicker to see than equal text.
        if !std::ptr::eq(column.key, key) && column.key != key {
            return Err(NotFlat);
        }
        self.next += 1;
        column.push(*rows, cell)
    }
}

impl SerializeStruct for Fields<'_> {
    type Ok = ();
    type Error = NotFlat;

    fn serialize_field<T: Serialize + ?Sized>(
        &mut self,
        key: &'static str,
        value: &T,
    ) -> Result<(), NotFlat> {
        value.serialize(Field(self, key))
    }

    fn skip_field(&mut self, key: &'static str) -> Result<(), NotFlat> {
        self.put(key, None)
    }

    fn end(self) -> Result<(), NotFlat> {
        // A record without fields has no column to count its rows by.
        if self.next == self.all.columns.len() && self.next > 0 {
            Ok(())
        } else {
            Err(NotFlat)
        }
    }
}

struct Field<'a, 'b>(&'a mut Fields<'b>, &'static str);

/// Refuse these. Only JSON can carry them.
macro_rules! not_flat {
    ($($method:ident($($argument:ty),*) -> $ok:ty;)*) => {
        $(fn $method(self, $(_: $argument),*) -> Result<$ok, NotFlat> { Err(NotFlat) })*
    };
}

macro_rules! no_compounds {
    ($ok:ty) => {
        type Ok = $ok;
        type Error = NotFlat;
        type SerializeTuple = Impossible<$ok, NotFlat>;
        type SerializeTupleStruct = Impossible<$ok, NotFlat>;
        type SerializeTupleVariant = Impossible<$ok, NotFlat>;
        type SerializeMap = Impossible<$ok, NotFlat>;
        type SerializeStructVariant = Impossible<$ok, NotFlat>;
        not_flat! {
            serialize_bytes(&[u8]) -> $ok;
            serialize_unit_struct(&'static str) -> $ok;
            serialize_tuple(usize) -> Self::SerializeTuple;
            serialize_tuple_struct(&'static str, usize) -> Self::SerializeTupleStruct;
            serialize_tuple_variant(&'static str, u32, &'static str, usize) -> Self::SerializeTupleVariant;
            serialize_map(Option<usize>) -> Self::SerializeMap;
            serialize_struct_variant(&'static str, u32, &'static str, usize) -> Self::SerializeStructVariant;
        }
        fn serialize_newtype_variant<T: Serialize + ?Sized>(
            self,
            _: &'static str,
            _: u32,
            _: &'static str,
            _: &T,
        ) -> Result<$ok, NotFlat> {
            Err(NotFlat)
        }
        fn serialize_newtype_struct<T: Serialize + ?Sized>(
            self,
            _: &'static str,
            value: &T,
        ) -> Result<$ok, NotFlat> {
            value.serialize(self)
        }
        fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<$ok, NotFlat> {
            value.serialize(self)
        }
    };
}

impl Serializer for List {
    type SerializeSeq = Rows;
    type SerializeStruct = Impossible<Vec<u8>, NotFlat>;
    no_compounds!(Vec<u8>);

    fn serialize_seq(self, rows: Option<usize>) -> Result<Rows, NotFlat> {
        let expected = rows.unwrap_or(usize::MAX);
        if expected < FEWEST_RECORDS {
            return Err(NotFlat);
        }
        Ok(Rows {
            expected,
            ..Rows::default()
        })
    }

    not_flat! {
        serialize_bool(bool) -> Vec<u8>;
        serialize_i8(i8) -> Vec<u8>;
        serialize_i16(i16) -> Vec<u8>;
        serialize_i32(i32) -> Vec<u8>;
        serialize_i64(i64) -> Vec<u8>;
        serialize_u8(u8) -> Vec<u8>;
        serialize_u16(u16) -> Vec<u8>;
        serialize_u32(u32) -> Vec<u8>;
        serialize_u64(u64) -> Vec<u8>;
        serialize_f32(f32) -> Vec<u8>;
        serialize_f64(f64) -> Vec<u8>;
        serialize_char(char) -> Vec<u8>;
        serialize_str(&str) -> Vec<u8>;
        serialize_none() -> Vec<u8>;
        serialize_unit() -> Vec<u8>;
        serialize_unit_variant(&'static str, u32, &'static str) -> Vec<u8>;
        serialize_struct(&'static str, usize) -> Self::SerializeStruct;
    }
}

macro_rules! small_integers {
    ($($method:ident($ty:ty);)*) => {
        $(fn $method(self, value: $ty) -> Result<(), NotFlat> {
            self.cell(Cell::Number(value.into()))
        })*
    };
}

/// A value inside a row.
macro_rules! cells {
    () => {
        no_compounds!(());
        small_integers! {
            serialize_i8(i8);
            serialize_i16(i16);
            serialize_i32(i32);
            serialize_u8(u8);
            serialize_u16(u16);
            serialize_u32(u32);
        }

        fn serialize_bool(self, value: bool) -> Result<(), NotFlat> {
            self.cell(Cell::Truth(value))
        }

        // JSON reports an integer that JavaScript would round.
        fn serialize_i64(self, value: i64) -> Result<(), NotFlat> {
            super::exact(value.unsigned_abs().into()).map_err(|_| NotFlat)?;
            self.cell(Cell::Number(value as f64))
        }

        fn serialize_u64(self, value: u64) -> Result<(), NotFlat> {
            super::exact(value.into()).map_err(|_| NotFlat)?;
            self.cell(Cell::Number(value as f64))
        }

        // JSON prints 0.1 for a number whose exact value is 0.10000000149011612.
        fn serialize_f32(self, _: f32) -> Result<(), NotFlat> {
            Err(NotFlat)
        }

        fn serialize_f64(self, value: f64) -> Result<(), NotFlat> {
            // JSON has no NaN and no infinity, and its writer puts null there.
            self.cell(if value.is_finite() {
                Cell::Number(value)
            } else {
                Cell::Null
            })
        }

        fn serialize_char(self, value: char) -> Result<(), NotFlat> {
            self.cell(Cell::Text(value.encode_utf8(&mut [0; 4])))
        }

        fn serialize_str(self, value: &str) -> Result<(), NotFlat> {
            self.cell(Cell::Text(value))
        }

        fn serialize_none(self) -> Result<(), NotFlat> {
            self.cell(Cell::Null)
        }

        fn serialize_unit(self) -> Result<(), NotFlat> {
            self.cell(Cell::Null)
        }

        fn serialize_unit_variant(
            self,
            _: &'static str,
            _: u32,
            name: &'static str,
        ) -> Result<(), NotFlat> {
            self.cell(Cell::Text(name))
        }

        fn serialize_seq(self, _: Option<usize>) -> Result<Self::SerializeSeq, NotFlat> {
            Err(NotFlat)
        }
    };
}

impl Field<'_, '_> {
    fn cell(self, cell: Cell<'_>) -> Result<(), NotFlat> {
        self.0.put(self.1, Some(cell))
    }
}

impl Serializer for Field<'_, '_> {
    type SerializeSeq = Impossible<(), NotFlat>;
    type SerializeStruct = Impossible<(), NotFlat>;
    cells!();

    fn serialize_struct(self, _: &'static str, _: usize) -> Result<Self::SerializeStruct, NotFlat> {
        Err(NotFlat)
    }
}

impl<'a> Serializer for Row<'a> {
    type SerializeSeq = Impossible<(), NotFlat>;
    type SerializeStruct = Fields<'a>;
    cells!();

    fn serialize_struct(self, name: &'static str, _: usize) -> Result<Fields<'a>, NotFlat> {
        // serde_json passes raw JSON and exact numbers as records that only its own writer unpacks.
        if self.0.bare || name.starts_with("$serde_json::") {
            return Err(NotFlat);
        }
        Ok(Fields {
            all: self.0,
            next: 0,
        })
    }
}

#[cfg(test)]
mod tests {
    use serde_json::value::RawValue;

    #[test]
    fn raw_json_is_no_record() {
        let raw = || RawValue::from_string("[1]".to_owned()).unwrap();
        assert!(super::write(&[(); 9].map(|()| raw())).is_err());
    }
}
