use std::fmt;

use serde_core::ser::{Impossible, Serialize, Serializer};

use super::{Config, ExportError, TS, escape, export};

/// A fieldless enum that is a finite list of strings on the wire.
///
/// Derive it. The derive also adds `ALL`, an array of every variant in declaration order.
///
/// ```
/// use native_boundary::types::WireValues;
///
/// #[derive(Clone, Copy, Debug, PartialEq, serde::Serialize, WireValues)]
/// #[serde(rename_all = "kebab-case")]
/// enum Carrier {
///     PlanMd,
///     TodoJson,
/// }
///
/// assert_eq!(Carrier::ALL, [Carrier::PlanMd, Carrier::TodoJson]);
/// assert_eq!(Carrier::wire_values().unwrap(), ["plan-md", "todo-json"]);
/// ```
pub trait WireValues: Sized + 'static {
    /// The Rust name and value of every variant Serde does not skip, in declaration order.
    #[doc(hidden)]
    fn variants() -> &'static [(&'static str, Self)];

    /// The strings Rust really writes, in declaration order. They come from running the type's own
    /// `Serialize`, so a rename or a custom writer cannot make this list wrong.
    ///
    /// # Errors
    /// Fails when a variant writes something other than a string, or two variants write the same one.
    fn wire_values() -> Result<Vec<String>, ExportError>
    where
        Self: Serialize,
    {
        let mut values = Vec::<String>::new();
        for (name, variant) in Self::variants() {
            let refuse = |reason: String| {
                ExportError::NotAValueList(format!(
                    "{}::{name} {reason}",
                    std::any::type_name::<Self>()
                ))
            };
            let value = variant.serialize(Text).map_err(|error| refuse(error.0))?;
            if let Some(at) = values.iter().position(|seen| *seen == value) {
                let twin = Self::variants()[at].0;
                return Err(refuse(format!(
                    "and {twin} both write {value:?}, so a reader cannot tell them apart"
                )));
            }
            values.push(value);
        }
        Ok(values)
    }

    /// Write `<Name>Values.ts` beside the exported type: a frozen `<Name>Values` list and an
    /// `is<Name>` check, so TypeScript needs no second copy of the vocabulary.
    ///
    /// Use the check for a closed field. For a field that must keep unknown strings, use the list
    /// to recognize known ones and leave the rest as they are.
    ///
    /// # Errors
    /// Fails before writing when the declared union and the strings Rust writes differ.
    fn export_values(cfg: &Config) -> Result<(), ExportError>
    where
        Self: TS + Serialize,
    {
        let quoted: Vec<_> = Self::wire_values()?
            .iter()
            .map(|value| format!("\"{}\"", escape(value)))
            .collect();
        let (declared, written) = (Self::inline(cfg), quoted.join(" | "));
        let name = Self::ident(cfg);
        if declared != written {
            return Err(ExportError::NotAValueList(format!(
                "{name} is declared as {declared} but Rust writes {written}. Give both the same names"
            )));
        }
        let of_type = export::destination::<Self>(cfg)?;
        let path = of_type.with_file_name(format!("{name}Values.ts"));
        let source = export::import_path(cfg, &path, &of_type)?;
        let list = quoted.join(", ");
        let text = format!(
            "{note}import type {{ {name} }} from \"{source}\";

/** Every `{name}` Rust writes, in declaration order. */
export const {name}Values = /* @__PURE__ */ Object.freeze([{list}] as const satisfies readonly {name}[]);

/** Whether Rust can write this value as a `{name}`. */
export function is{name}(value: unknown): value is {name} {{
  return ({name}Values as readonly unknown[]).includes(value);
}}
",
            note = export::NOTE,
        );
        let text = export::format_source(&path, text)?;
        export::write_files(&[(path, text)])
    }
}

/// Accepts exactly what JSON would show as a string and refuses everything else.
pub(crate) struct Text;

#[derive(Debug)]
pub(crate) struct NotText(String);

impl fmt::Display for NotText {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for NotText {}

impl serde_core::ser::Error for NotText {
    fn custom<T: fmt::Display>(message: T) -> Self {
        Self(format!("cannot be written: {message}"))
    }
}

fn not_text<T>(kind: &str) -> Result<T, NotText> {
    Err(NotText(format!("writes {kind}, not a string")))
}

macro_rules! refuse_scalars {
    ($($method:ident: $ty:ty => $kind:literal),* $(,)?) => {
        $(fn $method(self, _: $ty) -> Result<String, NotText> { not_text($kind) })*
    };
}

impl Serializer for Text {
    type Ok = String;
    type Error = NotText;
    type SerializeSeq = Impossible<String, NotText>;
    type SerializeTuple = Impossible<String, NotText>;
    type SerializeTupleStruct = Impossible<String, NotText>;
    type SerializeTupleVariant = Impossible<String, NotText>;
    type SerializeMap = Impossible<String, NotText>;
    type SerializeStruct = Impossible<String, NotText>;
    type SerializeStructVariant = Impossible<String, NotText>;

    fn serialize_str(self, value: &str) -> Result<String, NotText> {
        Ok(value.to_owned())
    }

    fn serialize_char(self, value: char) -> Result<String, NotText> {
        Ok(value.to_string())
    }

    fn serialize_unit_variant(
        self,
        _: &'static str,
        _: u32,
        variant: &'static str,
    ) -> Result<String, NotText> {
        Ok(variant.to_owned())
    }

    refuse_scalars! {
        serialize_bool: bool => "a boolean",
        serialize_i8: i8 => "a number", serialize_i16: i16 => "a number",
        serialize_i32: i32 => "a number", serialize_i64: i64 => "a number",
        serialize_u8: u8 => "a number", serialize_u16: u16 => "a number",
        serialize_u32: u32 => "a number", serialize_u64: u64 => "a number",
        serialize_f32: f32 => "a number", serialize_f64: f64 => "a number",
        serialize_bytes: &[u8] => "bytes", serialize_unit_struct: &'static str => "null",
    }

    fn serialize_none(self) -> Result<String, NotText> {
        not_text("null")
    }

    fn serialize_unit(self) -> Result<String, NotText> {
        not_text("null")
    }

    fn serialize_some<T: Serialize + ?Sized>(self, value: &T) -> Result<String, NotText> {
        value.serialize(self)
    }

    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        value: &T,
    ) -> Result<String, NotText> {
        value.serialize(self)
    }

    fn serialize_newtype_variant<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        _: u32,
        _: &'static str,
        _: &T,
    ) -> Result<String, NotText> {
        not_text("an object")
    }

    fn serialize_seq(self, _: Option<usize>) -> Result<Self::SerializeSeq, NotText> {
        not_text("an array")
    }

    fn serialize_tuple(self, _: usize) -> Result<Self::SerializeTuple, NotText> {
        not_text("an array")
    }

    fn serialize_tuple_struct(
        self,
        _: &'static str,
        _: usize,
    ) -> Result<Self::SerializeTupleStruct, NotText> {
        not_text("an array")
    }

    fn serialize_tuple_variant(
        self,
        _: &'static str,
        _: u32,
        _: &'static str,
        _: usize,
    ) -> Result<Self::SerializeTupleVariant, NotText> {
        not_text("an object")
    }

    fn serialize_map(self, _: Option<usize>) -> Result<Self::SerializeMap, NotText> {
        not_text("an object")
    }

    fn serialize_struct(self, _: &'static str, _: usize) -> Result<Self::SerializeStruct, NotText> {
        not_text("an object")
    }

    fn serialize_struct_variant(
        self,
        _: &'static str,
        _: u32,
        _: &'static str,
        _: usize,
    ) -> Result<Self::SerializeStructVariant, NotText> {
        not_text("an object")
    }
}
