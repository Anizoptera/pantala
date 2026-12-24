use std::collections::HashMap;

use syn::{Attribute, Expr, Fields, Ident, Path, Result, Type, WherePredicate, parse_quote};

use super::{
    Attr, ContainerAttr, Direction, Serde, Tagged, parse_assign_expr, parse_assign_from_str,
    parse_assign_inflection, parse_bound, parse_concrete, parse_serde_bound, parse_sides,
    skip_value, unknown_shape,
};
use crate::{
    attr::{EnumAttr, Inflection, VariantAttr, parse_assign_str},
    optional::{Optional, parse_optional},
    utils::{extract_docs, parse_attrs},
};

#[derive(Default, Clone)]
pub struct StructAttr {
    crate_rename: Option<Path>,
    pub type_as: Option<Type>,
    pub type_override: Option<String>,
    pub rename_all: Option<Inflection>,
    pub rename: Option<Expr>,
    pub export_to: Option<Expr>,
    pub export: bool,
    pub tag: Option<String>,
    pub docs: Vec<Expr>,
    pub concrete: HashMap<Ident, Type>,
    pub bound: Option<Vec<WherePredicate>>,
    pub optional_fields: Optional,
    pub direction: Option<Direction>,

    // What Rust reads where that differs from what it writes.
    read_type_as: Option<Type>,
    read_type_override: Option<String>,
    read_rename: Option<Expr>,
    read_rename_all: Option<Inflection>,

    /// Serde fills every missing field.
    pub has_default: bool,
    /// Serde passes the only field through without an object around it.
    pub transparent: bool,
    /// The variant these fields belong to, for messages.
    pub variant: Option<String>,

    /// The attribute that swaps this type for another one on the wire.
    custom_writer: Option<&'static str>,
    custom_reader: Option<&'static str>,
}

impl StructAttr {
    pub fn from_attrs(attrs: &[Attribute], direction: Option<Direction>) -> Result<Self> {
        let mut result = parse_attrs::<Self>(attrs)?;

        let serde_attr = crate::utils::parse_serde_attrs::<StructAttr>(attrs).0;
        if direction.is_some() && serde_attr.tag.is_some() {
            // `ts(rename)` names the TypeScript type. Serde still writes its own name as the tag.
            result.rename = None;
            result.read_rename = None;
        }
        result = match direction {
            None => result.merge(serde_attr),
            Some(_) => serde_attr.merge(result),
        };
        if direction == Some(Direction::IntoRust) {
            result.type_as = result.read_type_as.take();
            result.type_override = result.read_type_override.take();
            result.rename = result.read_rename.take();
            result.rename_all = result.read_rename_all.take();
        }
        result.direction = direction;
        result.docs = extract_docs(attrs);

        Ok(result)
    }

    pub fn from_variant(
        enum_attr: &EnumAttr,
        variant_attr: &VariantAttr,
        variant_fields: &Fields,
        variant: String,
    ) -> Self {
        Self {
            crate_rename: Some(enum_attr.crate_rename()),
            rename: variant_attr.rename.clone(),
            rename_all: variant_attr.rename_all.or(match variant_fields {
                Fields::Named(_) => enum_attr.rename_all_fields,
                Fields::Unnamed(_) | Fields::Unit => None,
            }),
            tag: match variant_fields {
                Fields::Named(_) => match enum_attr
                    .tagged()
                    .expect("The variant attribute is known to be valid at this point")
                {
                    Tagged::Internally { tag } => Some(tag.to_owned()),
                    _ => None,
                },
                _ => None,
            },
            optional_fields: match (enum_attr.optional_fields, variant_attr.optional_fields) {
                (parent, Optional::Inherit) => parent,
                (_, child) => child,
            },
            direction: enum_attr.direction,
            variant: Some(variant),

            // inline and skip are not supported on StructAttr
            ..Self::default()
        }
    }
}

impl Attr for StructAttr {
    type Item = Fields;

    fn merge(self, other: Self) -> Self {
        Self {
            crate_rename: self.crate_rename.or(other.crate_rename),
            type_as: self.type_as.or(other.type_as),
            type_override: self.type_override.or(other.type_override),
            rename: self.rename.or(other.rename),
            rename_all: self.rename_all.or(other.rename_all),
            export_to: self.export_to.or(other.export_to),
            export: self.export || other.export,
            tag: self.tag.or(other.tag),
            docs: other.docs,
            concrete: self.concrete.into_iter().chain(other.concrete).collect(),
            bound: match (self.bound, other.bound) {
                (Some(a), Some(b)) => Some(a.into_iter().chain(b).collect()),
                (Some(bound), None) | (None, Some(bound)) => Some(bound),
                (None, None) => None,
            },
            optional_fields: self.optional_fields.or(other.optional_fields),
            direction: self.direction.or(other.direction),
            read_type_as: self.read_type_as.or(other.read_type_as),
            read_type_override: self.read_type_override.or(other.read_type_override),
            read_rename: self.read_rename.or(other.read_rename),
            read_rename_all: self.read_rename_all.or(other.read_rename_all),
            has_default: self.has_default || other.has_default,
            transparent: self.transparent || other.transparent,
            variant: self.variant.or(other.variant),
            custom_writer: self.custom_writer.or(other.custom_writer),
            custom_reader: self.custom_reader.or(other.custom_reader),
        }
    }

    fn assert_validity(&self, item: &Self::Item) -> Result<()> {
        if self.type_override.is_some() {
            if self.type_as.is_some() {
                syn_err!("`as` is not compatible with `type`");
            }

            if self.rename_all.is_some() {
                syn_err!("`rename_all` is not compatible with `type`");
            }

            if self.tag.is_some() {
                syn_err!("`tag` is not compatible with `type`");
            }

            if let Optional::Optional { .. } = self.optional_fields {
                syn_err!("`optional_fields` is not compatible with `type`");
            }
        }

        if self.type_as.is_some() {
            if self.tag.is_some() {
                syn_err!("`tag` is not compatible with `as`");
            }

            if self.rename_all.is_some() {
                syn_err!("`rename_all` is not compatible with `as`");
            }

            if let Optional::Optional { .. } = self.optional_fields {
                syn_err!("`optional_fields` is not compatible with `as`");
            }
        }

        if !matches!(item, Fields::Named(_)) && self.tag.is_some() {
            syn_err!("`tag` cannot be used with unit or tuple structs");
        }

        Ok(())
    }
}

impl StructAttr {
    /// How a message names one of these fields.
    pub fn place(&self, field: &str) -> String {
        match &self.variant {
            Some(variant) => format!("`{variant}.{field}`"),
            None => format!("`{field}`"),
        }
    }

    /// The reason this type cannot be declared in its direction.
    pub fn unknown_shape(&self) -> Option<String> {
        if self.type_as.is_some() || self.type_override.is_some() {
            return None;
        }
        let direction = self.direction?;
        let attribute = match direction {
            Direction::IntoRust => self.custom_reader,
            Direction::FromRust => self.custom_writer,
        }?;
        Some(unknown_shape("The whole type", attribute, direction))
    }
}

impl ContainerAttr for StructAttr {
    fn crate_rename(&self) -> Path {
        self.crate_rename
            .clone()
            .unwrap_or_else(|| parse_quote!(::native_boundary::types))
    }
}

impl_parse! {
    StructAttr(input, out) {
        "crate" => out.crate_rename = Some(parse_assign_from_str(input)?),
        "as" => (out.type_as, out.read_type_as) = parse_sides(input, parse_assign_from_str)?,
        "type" => (out.type_override, out.read_type_override) = parse_sides(input, parse_assign_str)?,
        "rename" => {
            out.rename = Some(parse_assign_expr(input)?);
            out.read_rename.clone_from(&out.rename);
        },
        "rename_all" => (out.rename_all, out.read_rename_all) = parse_sides(input, parse_assign_inflection)?,
        "tag" => out.tag = Some(parse_assign_str(input)?),
        "export" => out.export = true,
        "export_to" => out.export_to = Some(parse_assign_expr(input)?),
        "concrete" => out.concrete = parse_concrete(input)?,
        "bound" => out.bound = Some(parse_bound(input)?),
        "optional_fields" => out.optional_fields = parse_optional(input)?,
    }
}

impl_parse! {
    Serde<StructAttr>(input, out) {
        "rename" => (out.0.rename, out.0.read_rename) = parse_sides(input, parse_assign_expr)?,
        "rename_all" => (out.0.rename_all, out.0.read_rename_all) = parse_sides(input, parse_assign_inflection)?,
        "into" => {
            skip_value(input)?;
            out.0.custom_writer = Some("into");
        },
        "from" => {
            skip_value(input)?;
            out.0.custom_reader = Some("from");
        },
        "try_from" => {
            skip_value(input)?;
            out.0.custom_reader = Some("try_from");
        },
        "tag" => out.0.tag = Some(parse_assign_str(input)?),
        "bound" => out.0.bound = parse_serde_bound(input)?,
        "default" => {
            skip_value(input)?;
            out.0.has_default = true;
        },
        "transparent" => out.0.transparent = true,
        // These do not change the declaration.
        "deny_unknown_fields" | "crate" | "expecting" | "remote" => skip_value(input)?,
    }
}
