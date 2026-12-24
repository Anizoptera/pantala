use std::collections::HashMap;

use syn::{
    Attribute, Expr, Fields, Ident, ItemEnum, Path, Result, Type, WherePredicate, parse_quote,
};

use super::{
    Attr, ContainerAttr, Direction, Serde, parse_assign_expr, parse_assign_from_str, parse_bound,
    parse_repr, parse_serde_bound, parse_sides, skip_value, unknown_shape,
};
use crate::{
    attr::{Inflection, parse_assign_inflection, parse_assign_str, parse_concrete},
    optional::{Optional, parse_optional},
    utils::{extract_docs, parse_attrs},
};

#[derive(Default)]
pub struct EnumAttr {
    crate_rename: Option<Path>,
    pub type_as: Option<Type>,
    pub type_override: Option<String>,
    pub rename_all: Option<Inflection>,
    pub rename_all_fields: Option<Inflection>,
    pub rename: Option<Expr>,
    pub export_to: Option<Expr>,
    pub export: bool,
    pub docs: Vec<Expr>,
    pub concrete: HashMap<Ident, Type>,
    pub bound: Option<Vec<WherePredicate>>,
    pub tag: Option<String>,
    pub untagged: bool,
    pub content: Option<String>,
    pub repr: Option<Repr>,
    pub optional_fields: Optional,
    pub direction: Option<Direction>,

    // What Rust reads where that differs from what it writes.
    read_type_as: Option<Type>,
    read_type_override: Option<String>,
    read_rename: Option<Expr>,
    read_rename_all: Option<Inflection>,
    read_rename_all_fields: Option<Inflection>,

    /// The attribute that swaps this type for another one on the wire.
    custom_writer: Option<&'static str>,
    custom_reader: Option<&'static str>,
}

#[derive(Copy, Clone)]
pub enum Tagged<'a> {
    Externally,
    Adjacently { tag: &'a str, content: &'a str },
    Internally { tag: &'a str },
    Untagged,
}

#[derive(Copy, Clone)]
pub enum Repr {
    Int,
    Name,
}

impl EnumAttr {
    pub fn tagged(&self) -> Result<Tagged<'_>> {
        match (self.untagged, &self.tag, &self.content) {
            (false, None, None) => Ok(Tagged::Externally),
            (false, Some(tag), None) => Ok(Tagged::Internally { tag }),
            (false, Some(tag), Some(content)) => Ok(Tagged::Adjacently { tag, content }),
            (true, None, None) => Ok(Tagged::Untagged),
            (true, Some(_), None) => syn_err!("untagged cannot be used with tag"),
            (true, _, Some(_)) => syn_err!("untagged cannot be used with content"),
            (false, None, Some(_)) => syn_err!("content cannot be used without tag"),
        }
    }

    pub fn from_attrs(attrs: &[Attribute], direction: Option<Direction>) -> Result<Self> {
        let mut result = parse_attrs::<Self>(attrs)?;

        let serde_attr = crate::utils::parse_serde_attrs::<EnumAttr>(attrs).0;
        if direction.is_some() {
            // `ts(rename)` names the TypeScript type. Serde never sees it.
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
            result.rename_all_fields = result.read_rename_all_fields.take();
        }
        result.direction = direction;
        result.docs = extract_docs(attrs);

        Ok(result)
    }

    pub fn crate_rename(&self) -> Path {
        self.crate_rename
            .clone()
            .unwrap_or_else(|| parse_quote!(::native_boundary::types))
    }
}

impl Attr for EnumAttr {
    type Item = ItemEnum;

    fn merge(self, other: Self) -> Self {
        Self {
            crate_rename: self.crate_rename.or(other.crate_rename),
            type_as: self.type_as.or(other.type_as),
            type_override: self.type_override.or(other.type_override),
            rename: self.rename.or(other.rename),
            rename_all: self.rename_all.or(other.rename_all),
            rename_all_fields: self.rename_all_fields.or(other.rename_all_fields),
            tag: self.tag.or(other.tag),
            untagged: self.untagged || other.untagged,
            content: self.content.or(other.content),
            export: self.export || other.export,
            export_to: self.export_to.or(other.export_to),
            docs: other.docs,
            concrete: self.concrete.into_iter().chain(other.concrete).collect(),
            bound: match (self.bound, other.bound) {
                (Some(a), Some(b)) => Some(a.into_iter().chain(b).collect()),
                (Some(bound), None) | (None, Some(bound)) => Some(bound),
                (None, None) => None,
            },
            repr: self.repr.or(other.repr),
            optional_fields: self.optional_fields.or(other.optional_fields),
            direction: self.direction.or(other.direction),
            read_type_as: self.read_type_as.or(other.read_type_as),
            read_type_override: self.read_type_override.or(other.read_type_override),
            read_rename: self.read_rename.or(other.read_rename),
            read_rename_all: self.read_rename_all.or(other.read_rename_all),
            read_rename_all_fields: self.read_rename_all_fields.or(other.read_rename_all_fields),
            custom_writer: self.custom_writer.or(other.custom_writer),
            custom_reader: self.custom_reader.or(other.custom_reader),
        }
    }

    fn assert_validity(&self, item: &Self::Item) -> Result<()> {
        if self.type_override.is_some() {
            if self.type_as.is_some() {
                syn_err_spanned!(
                    item;
                    "`as` is not compatible with `type`"
                );
            }

            if self.rename_all.is_some() {
                syn_err_spanned!(
                    item;
                    "`rename_all` is not compatible with `type`"
                );
            }

            if self.rename_all_fields.is_some() {
                syn_err_spanned!(
                    item;
                    "`rename_all_fields` is not compatible with `type`"
                );
            }

            if self.tag.is_some() {
                syn_err_spanned!(
                    item;
                    "`tag` is not compatible with `type`"
                );
            }

            if self.content.is_some() {
                syn_err_spanned!(
                    item;
                    "`content` is not compatible with `type`"
                );
            }

            if self.untagged {
                syn_err_spanned!(
                    item;
                    "`untagged` is not compatible with `type`"
                );
            }

            if self.repr.is_some() {
                syn_err_spanned!(
                    item;
                    "`repr` is not compatible with `type`"
                );
            }

            if let Optional::Optional { .. } = self.optional_fields {
                syn_err!("`optional_fields` is not compatible with `type`");
            }
        }

        if self.type_as.is_some() {
            if self.rename_all.is_some() {
                syn_err_spanned!(
                    item;
                    "`rename_all` is not compatible with `as`"
                );
            }

            if self.rename_all_fields.is_some() {
                syn_err_spanned!(
                    item;
                    "`rename_all_fields` is not compatible with `as`"
                );
            }

            if self.tag.is_some() {
                syn_err_spanned!(
                    item;
                    "`tag` is not compatible with `as`"
                );
            }

            if self.content.is_some() {
                syn_err_spanned!(
                    item;
                    "`content` is not compatible with `as`"
                );
            }

            if self.untagged {
                syn_err_spanned!(
                    item;
                    "`untagged` is not compatible with `as`"
                );
            }

            if self.repr.is_some() {
                syn_err_spanned!(
                    item;
                    "`repr` is not compatible with `as`"
                );
            }
        }

        if self.untagged && self.repr.is_some() {
            syn_err_spanned!(item; "`untagged` is not compatible with `repr`");
        }

        if self.tag.is_some() && self.repr.is_some() {
            syn_err_spanned!(item; "`tag` is not compatible with `repr`");
        }

        if self.repr.is_some() {
            if item.generics.type_params().next().is_some() {
                syn_err_spanned!(item; "`repr` enums cannot have generic type parameters");
            }

            for variant in item.variants.iter() {
                if !matches!(variant.fields, Fields::Unit) {
                    syn_err_spanned!(variant; "All variants of an enum marked as `#[ts(repr(enum))]` must be unit variants");
                }
            }

            if let Optional::Optional { .. } = self.optional_fields {
                syn_err!("`optional_fields` is not compatible with `as`");
            }
        }

        match (self.untagged, &self.tag, &self.content) {
            (true, Some(_), None) => syn_err_spanned!(
                item;
                "untagged cannot be used with tag"
            ),
            (true, _, Some(_)) => syn_err_spanned!(
                item;
                "untagged cannot be used with content"
            ),
            (false, None, Some(_)) => syn_err_spanned!(
                item;
                "content cannot be used without tag"
            ),
            (false, Some(_), None) => {
                for variant in item.variants.iter() {
                    if let Fields::Unnamed(ref unnamed) = variant.fields
                        && unnamed.unnamed.len() > 1
                    {
                        syn_err_spanned!(variant; r#"`#[ts(tag = "...")]` cannot be used with tuple variants"#);
                    }
                }
            }
            _ => (),
        };

        Ok(())
    }
}

impl EnumAttr {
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

impl ContainerAttr for EnumAttr {
    fn crate_rename(&self) -> Path {
        self.crate_rename
            .clone()
            .unwrap_or_else(|| parse_quote!(::native_boundary::types))
    }
}

impl_parse! {
    EnumAttr(input, out) {
        "crate" => out.crate_rename = Some(parse_assign_from_str(input)?),
        "as" => (out.type_as, out.read_type_as) = parse_sides(input, parse_assign_from_str)?,
        "type" => (out.type_override, out.read_type_override) = parse_sides(input, parse_assign_str)?,
        "rename" => {
            out.rename = Some(parse_assign_expr(input)?);
            out.read_rename.clone_from(&out.rename);
        },
        "rename_all" => (out.rename_all, out.read_rename_all) = parse_sides(input, parse_assign_inflection)?,
        "rename_all_fields" => (out.rename_all_fields, out.read_rename_all_fields) = parse_sides(input, parse_assign_inflection)?,
        "export_to" => out.export_to = Some(parse_assign_expr(input)?),
        "export" => out.export = true,
        "tag" => out.tag = Some(parse_assign_str(input)?),
        "content" => out.content = Some(parse_assign_str(input)?),
        "untagged" => out.untagged = true,
        "concrete" => out.concrete = parse_concrete(input)?,
        "bound" => out.bound = Some(parse_bound(input)?),
        "repr" => out.repr = Some(parse_repr(input)?),
        "optional_fields" => out.optional_fields = parse_optional(input)?,
    }
}

impl_parse! {
    Serde<EnumAttr>(input, out) {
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
        "rename_all_fields" => (out.0.rename_all_fields, out.0.read_rename_all_fields) = parse_sides(input, parse_assign_inflection)?,
        "tag" => out.0.tag = Some(parse_assign_str(input)?),
        "content" => out.0.content = Some(parse_assign_str(input)?),
        "untagged" => out.0.untagged = true,
        "bound" => out.0.bound = parse_serde_bound(input)?,
        // These do not change the declaration.
        "deny_unknown_fields" | "default" | "crate" | "expecting" | "remote" => skip_value(input)?,
    }
}
