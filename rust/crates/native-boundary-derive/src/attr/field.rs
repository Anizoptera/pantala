use syn::{
    AngleBracketedGenericArguments, Expr, Field, GenericArgument, Ident, PathArguments, QSelf,
    Result, ReturnType, Type, TypeArray, TypeGroup, TypeParen, TypePath, TypePtr, TypeReference,
    TypeSlice, TypeTuple,
};

use super::{
    Attr, Direction, Serde, StructAttr, parse_assign_from_str, parse_assign_str,
    parse_optional_assign_str, parse_sides, skip_value, unknown_shape,
};
use crate::{
    optional::{Optional, parse_optional},
    utils::{extract_docs, parse_attrs},
};

#[derive(Default)]
pub struct FieldAttr {
    type_as: Option<Type>,
    pub type_override: Option<String>,
    pub rename: Option<String>,
    pub inline: bool,
    pub skip: bool,
    pub optional: Optional,
    pub flatten: bool,
    pub docs: Vec<Expr>,
    pub direction: Option<Direction>,
    pub named: bool,

    // What Rust reads where that differs from what it writes. `from_attrs` moves them into the
    // fields above for input, so the printers never choose a side.
    read_type_as: Option<Type>,
    read_type_override: Option<String>,
    read_rename: Option<String>,

    // serde-specific
    pub using_serde_with: bool,
    /// The attribute naming a function that writes or reads the field.
    custom_writer: Option<&'static str>,
    custom_reader: Option<&'static str>,
    skip_serializing: bool,
    skip_deserializing: bool,
    /// The `skip_serializing_if` predicate.
    pub omitted_when: Option<String>,
    pub has_default: bool,
}

impl FieldAttr {
    /// The name of this field in JSON. `own` is the one in Rust.
    pub fn name(&self, among: &StructAttr, own: &str) -> String {
        match (&self.rename, among.rename_all) {
            (Some(name), _) => name.clone(),
            (None, Some(rule)) => rule.apply(own),
            (None, None) => own.to_owned(),
        }
    }

    pub fn from_field(field: &Field, direction: Option<Direction>) -> Result<Self> {
        let attrs = &field.attrs;
        let mut result = parse_attrs::<Self>(attrs)?;

        if !result.skip {
            let serde_attr = crate::utils::parse_serde_attrs::<FieldAttr>(attrs).0;
            // A direction promises the real JSON, so there serde's own name wins.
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
            }
        }
        result.direction = direction;
        result.named = field.ident.is_some();
        result.docs = extract_docs(attrs);

        Ok(result)
    }

    /// Whether the field might be missing from what Rust writes.
    pub fn maybe_omitted(&self) -> bool {
        self.skip_serializing || self.omitted_when.is_some()
    }

    pub fn has_custom_reader(&self) -> bool {
        self.using_serde_with || self.custom_reader.is_some()
    }

    /// The reason this field cannot be declared in its direction.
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

    pub fn type_as(&self, original_type: &Type) -> Type {
        if let Some(mut ty) = self.type_as.clone() {
            replace_underscore(&mut ty, original_type);
            ty
        } else {
            original_type.clone()
        }
    }
}

impl Attr for FieldAttr {
    type Item = Field;

    fn merge(self, other: Self) -> Self {
        Self {
            type_as: self.type_as.or(other.type_as),
            type_override: self.type_override.or(other.type_override),
            rename: self.rename.or(other.rename),
            inline: self.inline || other.inline,
            skip: self.skip || other.skip,
            optional: self.optional.or(other.optional),
            flatten: self.flatten || other.flatten,
            direction: self.direction.or(other.direction),
            named: self.named || other.named,
            read_type_as: self.read_type_as.or(other.read_type_as),
            read_type_override: self.read_type_override.or(other.read_type_override),
            read_rename: self.read_rename.or(other.read_rename),

            using_serde_with: self.using_serde_with || other.using_serde_with,
            custom_writer: self.custom_writer.or(other.custom_writer),
            custom_reader: self.custom_reader.or(other.custom_reader),
            skip_serializing: self.skip_serializing || other.skip_serializing,
            skip_deserializing: self.skip_deserializing || other.skip_deserializing,
            omitted_when: self.omitted_when.or(other.omitted_when),
            has_default: self.has_default || other.has_default,

            // We can't emit TSDoc for a flattened field
            // and we cant make this invalid in assert_validity because
            // this documentation is totally valid in Rust
            docs: if self.flatten || other.flatten {
                vec![]
            } else {
                [self.docs, other.docs].concat()
            },
        }
    }

    fn assert_validity(&self, field: &Self::Item) -> Result<()> {
        if self.using_serde_with && !(self.type_as.is_some() || self.type_override.is_some()) {
            syn_err_spanned!(
                field;
                r#"using `#[serde(with = "...")]` requires the use of `#[ts(as = "...")]` or `#[ts(type = "...")]`"#
            )
        }

        if self.type_override.is_some() {
            if self.type_as.is_some() {
                syn_err_spanned!(field; "`type` is not compatible with `as`")
            }

            if self.inline {
                syn_err_spanned!(field; "`type` is not compatible with `inline`")
            }

            if self.flatten {
                syn_err_spanned!(
                    field;
                    "`type` is not compatible with `flatten`"
                );
            }
        }

        if self.flatten {
            if self.type_as.is_some() {
                syn_err_spanned!(
                    field;
                    "`as` is not compatible with `flatten`"
                );
            }

            if self.rename.is_some() {
                syn_err_spanned!(
                    field;
                    "`rename` is not compatible with `flatten`"
                );
            }

            if self.inline {
                syn_err_spanned!(
                    field;
                    "`inline` is not compatible with `flatten`"
                );
            }

            if let Optional::Optional { .. } = self.optional {
                syn_err_spanned!(
                    field;
                    "`optional` is not compatible with `flatten`"
                );
            }
        }

        if field.ident.is_none() {
            if self.flatten {
                syn_err_spanned!(
                    field;
                    "`flatten` cannot be used with tuple struct fields"
                );
            }

            if self.rename.is_some() {
                syn_err_spanned!(
                    field;
                    "`rename` cannot be used with tuple struct fields"
                );
            }
        }

        Ok(())
    }
}

impl_parse! {
    FieldAttr(input, out) {
        "as" => (out.type_as, out.read_type_as) = parse_sides(input, parse_assign_from_str)?,
        "type" => (out.type_override, out.read_type_override) = parse_sides(input, parse_assign_str)?,
        "rename" => (out.rename, out.read_rename) = parse_sides(input, parse_assign_str)?,
        "inline" => out.inline = true,
        "skip" => out.skip = true,
        "optional" => out.optional = parse_optional(input)?,
        "flatten" => out.flatten = true,
    }
}

impl_parse! {
    Serde<FieldAttr>(input, out) {
        "rename" => (out.0.rename, out.0.read_rename) = parse_sides(input, parse_assign_str)?,
        "skip" => out.0.skip = true,
        "skip_serializing_if" => out.0.omitted_when = Some(parse_assign_str(input)?),
        "skip_serializing" => out.0.skip_serializing = true,
        "skip_deserializing" => out.0.skip_deserializing = true,
        "serialize_with" => {
            skip_value(input)?;
            out.0.custom_writer = Some("serialize_with");
        },
        "deserialize_with" => {
            skip_value(input)?;
            out.0.custom_reader = Some("deserialize_with");
        },
        "flatten" => out.0.flatten = true,
        // parse #[serde(default)] to make the TS field optional if `skip_serializing(_if)` is also present.
        "default" => {
            parse_optional_assign_str(input)?;
            out.0.has_default = true;
        },
        // An alias is another accepted spelling. Callers get the one Rust also writes.
        "borrow" | "alias" | "bound" | "getter" => skip_value(input)?,
        "with" => {
            parse_assign_str(input)?;
            out.0.using_serde_with = true;
        },
    }
}

fn replace_underscore(ty: &mut Type, with: &Type) {
    match ty {
        Type::Infer(_) => *ty = with.clone(),
        Type::Array(TypeArray { elem, .. })
        | Type::Group(TypeGroup { elem, .. })
        | Type::Paren(TypeParen { elem, .. })
        | Type::Ptr(TypePtr { elem, .. })
        | Type::Reference(TypeReference { elem, .. })
        | Type::Slice(TypeSlice { elem, .. }) => {
            replace_underscore(elem, with);
        }
        Type::Tuple(TypeTuple { elems, .. }) => {
            for elem in elems {
                replace_underscore(elem, with);
            }
        }
        Type::Path(TypePath { path, qself, .. }) => {
            if let Some(QSelf { ty, .. }) = qself {
                replace_underscore(ty, with);
            }

            for segment in &mut path.segments {
                match &mut segment.arguments {
                    PathArguments::None => (),
                    PathArguments::AngleBracketed(a) => {
                        replace_underscore_in_angle_bracketed(a, with);
                    }
                    PathArguments::Parenthesized(p) => {
                        for input in &mut p.inputs {
                            replace_underscore(&mut input.ty, with);
                        }
                        if let ReturnType::Type(_, output) = &mut p.output {
                            replace_underscore(output, with);
                        }
                    }
                }
            }
        }
        _ => (),
    }
}

fn replace_underscore_in_angle_bracketed(args: &mut AngleBracketedGenericArguments, with: &Type) {
    for arg in &mut args.args {
        match arg {
            GenericArgument::Type(ty) => {
                replace_underscore(ty, with);
            }
            GenericArgument::AssocType(assoc_ty) => {
                replace_underscore(&mut assoc_ty.ty, with);
                if let Some(g) = &mut assoc_ty.generics {
                    replace_underscore_in_angle_bracketed(g, with);
                }
            }
            _ => (),
        }
    }
}
