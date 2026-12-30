//! A value sent as columns. JavaScript builds the objects from it, so nothing is printed and parsed
//! as text.
//!
//! A column holds one field of every record. The column of a nested record holds a column for each
//! of its fields, and the column of a list holds the lengths and one column with all elements.
//!
//! The answer must equal what `Reply::json` would give, because the caller cannot see which one crossed.
//! Whatever has no column, or would look different in JSON, leaves the whole list to JSON.

use std::fmt;

use serde_core::ser::{
    self, Impossible, Serialize, SerializeSeq, SerializeStruct, SerializeTuple, Serializer,
};

use super::exact_numbers::{exact_integer, is_private};
use super::wire::{ABSENT, COLUMNS, LISTS, NOTHING, NULL, NUMBERS, RECORDS, TEXTS, TRUTHS};

/// JavaScript spends longer on setting up columns than on parsing a shorter list.
const FEWEST_RECORDS: usize = 8;
/// The same for bare values. JSON has no names to repeat there, so it stays ahead for longer.
const FEWEST_VALUES: usize = 64;

/// Columns inside columns. JavaScript reads each level with a nested call, and its stack is small.
const DEEPEST: u8 = 64;

/// This answer has to cross as JSON.
#[derive(Debug)]
pub enum NoColumns {
    ForValue,
    /// A longer list from the same function can still have them.
    ForShortList,
}

impl fmt::Display for NoColumns {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::ForValue => "a value without a column",
            Self::ForShortList => "a list too short for columns",
        })
    }
}

impl std::error::Error for NoColumns {}

impl ser::Error for NoColumns {
    fn custom<T: fmt::Display>(_: T) -> Self {
        Self::ForValue
    }
}

/// Write the value as columns. JSON has to run the same `Serialize` again after an error.
pub fn write(value: &(impl Serialize + ?Sized)) -> Result<Vec<u8>, NoColumns> {
    let mut whole = Column::default();
    value.serialize(Cell {
        column: &mut whole,
        depth: 0,
    })?;
    encode(&whole)
}

fn encode(whole: &Column) -> Result<Vec<u8>, NoColumns> {
    let mut out = Vec::new();
    words(&mut out, [COLUMNS.into(), 0])?;
    whole.write(&mut out)?;
    Ok(out)
}

// Wasm has no worker or clock import. Give the JS driver a chance to
// deliver siblings and observe cancellation between groups of rows.
// Borrow exclusively so the executor needs Send on rows, never Sync.
#[cfg(any(target_family = "wasm", test))]
pub(super) async fn write_list<T: Serialize>(values: &mut [T]) -> Result<Vec<u8>, NoColumns> {
    use std::{future::poll_fn, task::Poll};
    let mut whole = Column::default();
    let mut elements = Cell {
        column: &mut whole,
        depth: 0,
    }
    .serialize_seq(Some(values.len()))?;
    // Match the granularity of the receiving column reader. Each group
    // costs another poll, so small replies stay on the immediate path.
    let mut batches = values.chunks_mut(1024);
    poll_fn(|cx| {
        if let Some(batch) = batches.next() {
            for value in batch {
                elements.push(value)?;
            }
        }
        if batches.len() == 0 {
            Poll::Ready(Ok(()))
        } else {
            cx.waker().wake_by_ref();
            Poll::Pending
        }
    })
    .await?;
    encode(&whole)
}

/// Why a row has no value.
#[derive(Clone, Copy)]
#[repr(u8)]
enum Gap {
    Null = NULL,
    /// `skip_serializing_if` left the field out.
    Absent = ABSENT,
}

#[derive(Default)]
struct Column {
    /// Values so far. Rows without one have none here.
    filled: usize,
    /// Zero for a value or a [`Gap`], for each row. Empty while every row has a value.
    gaps: Vec<u8>,
    values: Values,
}

#[derive(Default)]
enum Values {
    #[default]
    Unknown,
    Numbers(Vec<f64>),
    Truths(Vec<u8>),
    /// The length of each text in UTF-16 units, because JavaScript cuts by those.
    Texts(Vec<u32>, String),
    /// The names and their columns.
    Records(Vec<&'static str>, Vec<Column>),
    /// The length of each list.
    Lists(Vec<u32>, Box<Column>),
}

impl Column {
    fn skip(&mut self, gap: Gap) {
        if self.gaps.is_empty() {
            self.gaps.resize(self.filled, 0);
        }
        self.gaps.push(gap as u8);
    }

    /// Count one more value and return where it goes.
    fn fill(&mut self) -> &mut Values {
        self.filled += 1;
        if !self.gaps.is_empty() {
            self.gaps.push(0);
        }
        &mut self.values
    }

    fn write(&self, out: &mut Vec<u8>) -> Result<(), NoColumns> {
        // One text for all names, because each one JavaScript decodes takes time. It also finds the
        // code that builds these objects.
        let keys = match &self.values {
            Values::Records(keys, _) => {
                serde_json::to_string(keys).map_err(|_| NoColumns::ForValue)?
            }
            _ => String::new(),
        };
        let (kind, size) = match &self.values {
            Values::Unknown => (NOTHING, 0),
            Values::Numbers(_) => (NUMBERS, 0),
            Values::Truths(_) => (TRUTHS, 0),
            Values::Texts(_, text) => (TEXTS, text.len()),
            Values::Records(..) => (RECORDS, keys.len()),
            Values::Lists(..) => (LISTS, 0),
        };
        words(out, [kind.into(), self.filled, self.gaps.len(), size])?;
        part(out, &self.gaps);
        match &self.values {
            Values::Unknown => {}
            Values::Numbers(list) => part(out, super::memory(list)),
            Values::Truths(list) => part(out, list),
            Values::Texts(lengths, text) => {
                part(out, super::memory(lengths));
                part(out, text.as_bytes());
            }
            Values::Records(_, columns) => {
                part(out, keys.as_bytes());
                for column in columns {
                    column.write(out)?;
                }
            }
            Values::Lists(lengths, elements) => {
                part(out, super::memory(lengths));
                elements.write(out)?;
            }
        }
        Ok(())
    }
}

fn small(length: usize) -> Result<u32, NoColumns> {
    u32::try_from(length).map_err(|_| NoColumns::ForValue)
}

fn words<const N: usize>(out: &mut Vec<u8>, words: [usize; N]) -> Result<(), NoColumns> {
    for word in words {
        out.extend_from_slice(&small(word)?.to_le_bytes());
    }
    Ok(())
}

/// Every part starts at a multiple of eight, so JavaScript reads the numbers in place.
fn part(out: &mut Vec<u8>, bytes: &[u8]) {
    out.extend_from_slice(bytes);
    out.resize(out.len().next_multiple_of(8), 0);
}

/// Where the next value of a column goes.
struct Cell<'a> {
    column: &'a mut Column,
    /// How many lists and records are around the value. None around the whole answer.
    depth: u8,
}

impl Cell<'_> {
    fn inside(&self) -> Result<u8, NoColumns> {
        if self.depth == DEEPEST {
            return Err(NoColumns::ForValue);
        }
        Ok(self.depth + 1)
    }

    fn number(self, number: f64) -> Result<(), NoColumns> {
        match self.column.fill() {
            Values::Numbers(list) => list.push(number),
            values @ Values::Unknown => *values = Values::Numbers(vec![number]),
            _ => return Err(NoColumns::ForValue),
        }
        Ok(())
    }

    fn text(self, text: &str) -> Result<(), NoColumns> {
        let units = if text.is_ascii() {
            text.len()
        } else {
            text.encode_utf16().count()
        };
        let units = small(units)?;
        match self.column.fill() {
            Values::Texts(lengths, all) => {
                lengths.push(units);
                all.push_str(text);
            }
            values @ Values::Unknown => *values = Values::Texts(vec![units], text.to_owned()),
            _ => return Err(NoColumns::ForValue),
        }
        Ok(())
    }

    fn null(self) -> Result<(), NoColumns> {
        self.column.skip(Gap::Null);
        Ok(())
    }
}

/// The elements of one list.
struct Elements<'a> {
    length: &'a mut u32,
    column: &'a mut Column,
    /// The list is the whole answer and too short for bare values.
    short: bool,
    depth: u8,
}

impl Elements<'_> {
    fn push<T: Serialize + ?Sized>(&mut self, element: &T) -> Result<(), NoColumns> {
        element.serialize(Cell {
            column: self.column,
            depth: self.depth,
        })?;
        *self.length = self.length.checked_add(1).ok_or(NoColumns::ForValue)?;
        if self.short && !matches!(self.column.values, Values::Records(..) | Values::Lists(..)) {
            return Err(NoColumns::ForShortList);
        }
        Ok(())
    }
}

impl SerializeSeq for Elements<'_> {
    type Ok = ();
    type Error = NoColumns;

    fn serialize_element<T: Serialize + ?Sized>(&mut self, element: &T) -> Result<(), NoColumns> {
        self.push(element)
    }

    fn end(self) -> Result<(), NoColumns> {
        Ok(())
    }
}

/// A tuple whose values have one kind looks like a list in JSON.
impl SerializeTuple for Elements<'_> {
    type Ok = ();
    type Error = NoColumns;

    fn serialize_element<T: Serialize + ?Sized>(&mut self, element: &T) -> Result<(), NoColumns> {
        self.push(element)
    }

    fn end(self) -> Result<(), NoColumns> {
        Ok(())
    }
}

/// The fields of one record. They must come in the same order in every record.
struct Fields<'a> {
    keys: &'a mut Vec<&'static str>,
    columns: &'a mut Vec<Column>,
    first: bool,
    next: usize,
    depth: u8,
}

impl Fields<'_> {
    fn field(&mut self, key: &'static str) -> Result<&mut Column, NoColumns> {
        if self.first {
            // Assigning this name in JavaScript would replace the prototype.
            if key == "__proto__" || self.keys.contains(&key) {
                return Err(NoColumns::ForValue);
            }
            self.keys.push(key);
            self.columns.push(Column::default());
        }
        let known = self.keys.get(self.next).ok_or(NoColumns::ForValue)?;
        // Nearly always the same constant, which is quicker to see than equal text.
        if !std::ptr::eq(*known, key) && *known != key {
            return Err(NoColumns::ForValue);
        }
        self.next += 1;
        Ok(&mut self.columns[self.next - 1])
    }
}

impl SerializeStruct for Fields<'_> {
    type Ok = ();
    type Error = NoColumns;

    fn serialize_field<T: Serialize + ?Sized>(
        &mut self,
        key: &'static str,
        value: &T,
    ) -> Result<(), NoColumns> {
        let depth = self.depth;
        value.serialize(Cell {
            column: self.field(key)?,
            depth,
        })
    }

    fn skip_field(&mut self, key: &'static str) -> Result<(), NoColumns> {
        self.field(key)?.skip(Gap::Absent);
        Ok(())
    }

    fn end(self) -> Result<(), NoColumns> {
        if self.next == self.keys.len() {
            Ok(())
        } else {
            Err(NoColumns::ForValue)
        }
    }
}

macro_rules! numbers {
    ($($method:ident($ty:ty);)*) => {
        $(fn $method(self, value: $ty) -> Result<(), NoColumns> {
            self.number(value.into())
        })*
    };
}

/// Only JSON can carry these.
macro_rules! no_columns {
    ($($method:ident($($argument:ty),*) -> $ok:ty;)*) => {
        $(fn $method(self, $(_: $argument),*) -> Result<$ok, NoColumns> { Err(NoColumns::ForValue) })*
    };
}

impl<'a> Serializer for Cell<'a> {
    type Ok = ();
    type Error = NoColumns;
    type SerializeSeq = Elements<'a>;
    type SerializeTuple = Elements<'a>;
    type SerializeStruct = Fields<'a>;
    type SerializeTupleStruct = Impossible<(), NoColumns>;
    type SerializeTupleVariant = Impossible<(), NoColumns>;
    type SerializeMap = Impossible<(), NoColumns>;
    type SerializeStructVariant = Impossible<(), NoColumns>;

    numbers! {
        serialize_i8(i8);
        serialize_i16(i16);
        serialize_i32(i32);
        serialize_u8(u8);
        serialize_u16(u16);
        serialize_u32(u32);
    }

    no_columns! {
        // JSON prints 0.1 for a number whose exact value is 0.10000000149011612.
        serialize_f32(f32) -> ();
        serialize_bytes(&[u8]) -> ();
        serialize_unit_struct(&'static str) -> ();
        serialize_tuple_struct(&'static str, usize) -> Self::SerializeTupleStruct;
        serialize_tuple_variant(&'static str, u32, &'static str, usize) -> Self::SerializeTupleVariant;
        serialize_map(Option<usize>) -> Self::SerializeMap;
        serialize_struct_variant(&'static str, u32, &'static str, usize) -> Self::SerializeStructVariant;
    }

    // JSON reports an integer that JavaScript would round.
    fn serialize_i64(self, value: i64) -> Result<(), NoColumns> {
        exact_integer(value.unsigned_abs().into()).map_err(|_| NoColumns::ForValue)?;
        self.number(value as f64)
    }

    fn serialize_u64(self, value: u64) -> Result<(), NoColumns> {
        exact_integer(value.into()).map_err(|_| NoColumns::ForValue)?;
        self.number(value as f64)
    }

    fn serialize_f64(self, value: f64) -> Result<(), NoColumns> {
        self.number(value)
    }

    fn serialize_bool(self, value: bool) -> Result<(), NoColumns> {
        match self.column.fill() {
            Values::Truths(list) => list.push(value.into()),
            values @ Values::Unknown => *values = Values::Truths(vec![value.into()]),
            _ => return Err(NoColumns::ForValue),
        }
        Ok(())
    }

    fn serialize_char(self, value: char) -> Result<(), NoColumns> {
        self.text(value.encode_utf8(&mut [0; 4]))
    }

    fn serialize_str(self, value: &str) -> Result<(), NoColumns> {
        self.text(value)
    }

    fn serialize_unit_variant(
        self,
        _: &'static str,
        _: u32,
        name: &'static str,
    ) -> Result<(), NoColumns> {
        self.text(name)
    }

    fn serialize_none(self) -> Result<(), NoColumns> {
        self.null()
    }

    fn serialize_unit(self) -> Result<(), NoColumns> {
        self.null()
    }

    fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<(), NoColumns> {
        value.serialize(self)
    }

    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        name: &'static str,
        value: &T,
    ) -> Result<(), NoColumns> {
        if is_private(name) {
            return Err(NoColumns::ForValue);
        }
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

    fn serialize_seq(self, length: Option<usize>) -> Result<Elements<'a>, NoColumns> {
        let depth = self.inside()?;
        let whole = self.depth == 0;
        let expected = length.unwrap_or(usize::MAX);
        if whole && expected < FEWEST_RECORDS {
            return Err(NoColumns::ForShortList);
        }
        let values = self.column.fill();
        if let Values::Unknown = values {
            *values = Values::Lists(Vec::new(), Box::default());
        }
        let Values::Lists(lengths, column) = values else {
            return Err(NoColumns::ForValue);
        };
        lengths.push(0);
        Ok(Elements {
            length: lengths.last_mut().ok_or(NoColumns::ForValue)?,
            column,
            short: whole && expected < FEWEST_VALUES,
            depth,
        })
    }

    fn serialize_tuple(self, length: usize) -> Result<Elements<'a>, NoColumns> {
        self.serialize_seq(Some(length))
    }

    fn serialize_struct(self, name: &'static str, _: usize) -> Result<Fields<'a>, NoColumns> {
        if is_private(name) {
            return Err(NoColumns::ForValue);
        }
        let depth = self.inside()?;
        let values = self.column.fill();
        let first = matches!(values, Values::Unknown);
        if first {
            *values = Values::Records(Vec::new(), Vec::new());
        }
        let Values::Records(keys, columns) = values else {
            return Err(NoColumns::ForValue);
        };
        Ok(Fields {
            keys,
            columns,
            first,
            next: 0,
            depth,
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
