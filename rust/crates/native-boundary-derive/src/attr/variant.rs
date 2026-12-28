use syn::{Attribute, Expr, Fields, Ident, Result, Type, Variant, ext::IdentExt};

use super::{
    Attr, Direction, EnumAttr, Serde, parse_assign_expr, parse_sides, skip_value, unknown_shape,
};
use crate::{
    attr::{Inflection, parse_assign_from_str, parse_assign_inflection, parse_assign_str},
    optional::{Optional, parse_optional},
    utils::{make_string_literal, parse_attrs},
};

#[derive(Default)]
pub struct VariantAttr {
    pub type_as: Option<Type>,
    pub type_override: Option<String>,
    pub rename: Option<Expr>,
    pub rename_all: Option<Inflection>,
    pub inline: bool,
    pub skip: bool,
    pub untagged: bool,
    pub optional_fields: Optional,
    direction: Option<Direction>,

    // What Rust reads where that differs from what it writes.
    read_type_as: Option<Type>,
    read_type_override: Option<String>,
    read_rename: Option<Expr>,
    read_rename_all: Option<Inflection>,

    custom_writer: Option<&'static str>,
    custom_reader: Option<&'static str>,
    skip_serializing: bool,
    skip_deserializing: bool,
}

impl VariantAttr {
    /// The name of this variant in JSON.
    pub fn name(&self, among: &EnumAttr, ident: &Ident) -> Expr {
        let own = ident.unraw().to_string();
        match (&self.rename, &among.rename_all) {
            (Some(name), _) => name.clone(),
            (None, Some(rule)) => make_string_literal(&rule.apply(&own), ident.span()),
            (None, None) => make_string_literal(&own, ident.span()),
        }
    }

    pub fn from_attrs(attrs: &[Attribute], direction: Option<Direction>) -> Result<Self> {
        let mut result = parse_attrs::<Self>(attrs)?;
        if !result.skip {
            let serde_attr = crate::utils::parse_serde_attrs::<VariantAttr>(attrs).0;
            result = match direction {
                None => result.merge(serde_attr),
                Some(_) => serde_attr.merge(result),
            };
        }
        match direction {
            None => {}
            Some(Direction::FromRust) => result.skip |= result.skip_serializing,
            Some(Direction::IntoRust) => {
                result.skip |= result.skip_deserializing;
                result.type_as = result.read_type_as.take();
                result.type_override = result.read_type_override.take();
                result.rename = result.read_rename.take();
                result.rename_all = result.read_rename_all.take();
            }
        }
        result.direction = direction;
        Ok(result)
    }

    /// The reason this variant cannot be declared in its direction.
    pub fn unknown_shape(&self, place: &str) -> Option<String> {
        if self.type_as.is_some() || self.type_override.is_some() {
            return None;
        }
        let direction = self.direction?;
        let attribute = match direction {
            Direction::IntoRust => self.custom_reader,
            Direction::FromRust => self.custom_writer,
        }?;
        Some(unknown_shape(place, attribute, direction))
    }
}

impl Attr for VariantAttr {
    type Item = Variant;

    fn merge(self, other: Self) -> Self {
        Self {
            type_as: self.type_as.or(other.type_as),
            type_override: self.type_override.or(other.type_override),
            rename: self.rename.or(other.rename),
            rename_all: self.rename_all.or(other.rename_all),
            inline: self.inline || other.inline,
            skip: self.skip || other.skip,
            untagged: self.untagged || other.untagged,
            optional_fields: self.optional_fields.or(other.optional_fields),
            direction: self.direction.or(other.direction),
            read_type_as: self.read_type_as.or(other.read_type_as),
            read_type_override: self.read_type_override.or(other.read_type_override),
            read_rename: self.read_rename.or(other.read_rename),
            read_rename_all: self.read_rename_all.or(other.read_rename_all),
            custom_writer: self.custom_writer.or(other.custom_writer),
            custom_reader: self.custom_reader.or(other.custom_reader),
            skip_serializing: self.skip_serializing || other.skip_serializing,
            skip_deserializing: self.skip_deserializing || other.skip_deserializing,
        }
    }

    fn assert_validity(&self, item: &Self::Item) -> Result<()> {
        if self.type_as.is_some() {
            if self.type_override.is_some() {
                syn_err_spanned!(
                    item;
                    "`as` is not compatible with `type`"
                )
            }

            if self.rename_all.is_some() {
                syn_err_spanned!(
                    item;
                    "`as` is not compatible with `rename_all`"
                )
            }
        }

        if self.type_override.is_some() {
            if self.rename_all.is_some() {
                syn_err_spanned!(
                    item;
                    "`type` is not compatible with `rename_all`"
                )
            }

            if self.inline {
                syn_err_spanned!(
                    item;
                    "`type` is not compatible with `inline`"
                )
            }
        }

        if !matches!(item.fields, Fields::Named(_)) && self.rename_all.is_some() {
            syn_err_spanned!(
                item;
                "`rename_all` is not applicable to unit or tuple variants"
            )
        }

        Ok(())
    }
}

impl_parse! {
    VariantAttr(input, out) {
        "as" => (out.type_as, out.read_type_as) = parse_sides(input, parse_assign_from_str)?,
        "type" => (out.type_override, out.read_type_override) = parse_sides(input, parse_assign_str)?,
        "rename" => (out.rename, out.read_rename) = parse_sides(input, parse_assign_expr)?,
        "rename_all" => (out.rename_all, out.read_rename_all) = parse_sides(input, parse_assign_inflection)?,
        "inline" => out.inline = true,
        "skip" => out.skip = true,
        "untagged" => out.untagged = true,
        "optional_fields" => out.optional_fields = parse_optional(input)?,
    }
}

impl_parse! {
    Serde<VariantAttr>(input, out) {
        "rename" => (out.0.rename, out.0.read_rename) = parse_sides(input, parse_assign_expr)?,
        "rename_all" => (out.0.rename_all, out.0.read_rename_all) = parse_sides(input, parse_assign_inflection)?,
        "skip" => out.0.skip = true,
        "skip_serializing" => out.0.skip_serializing = true,
        "skip_deserializing" => out.0.skip_deserializing = true,
        "with" => {
            skip_value(input)?;
            out.0.custom_writer = Some("with");
            out.0.custom_reader = Some("with");
        },
        "serialize_with" => {
            skip_value(input)?;
            out.0.custom_writer = Some("serialize_with");
        },
        "deserialize_with" => {
            skip_value(input)?;
            out.0.custom_reader = Some("deserialize_with");
        },
        "untagged" => out.0.untagged = true,
        // `other` accepts every unknown tag. Callers get the names this enum declares.
        "borrow" | "alias" | "bound" | "other" => skip_value(input)?,
    }
}
