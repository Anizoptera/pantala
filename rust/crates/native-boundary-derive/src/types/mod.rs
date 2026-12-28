use proc_macro2::TokenStream;
use quote::quote;
use syn::{Expr, Field, Fields, ItemStruct, Path, Result, Type, ext::IdentExt};

use crate::{
    DerivedTS,
    attr::{Attr, ContainerAttr, Direction, FieldAttr, StructAttr},
    deps::Dependencies,
};

mod r#enum;
mod named;
mod newtype;
mod stated;
mod tuple;
mod unit;

pub(crate) use r#enum::r#enum_def;

use crate::utils::make_string_literal;

pub(crate) fn struct_def(s: &ItemStruct, direction: Option<Direction>) -> Result<DerivedTS> {
    let attr = StructAttr::from_attrs(&s.attrs, direction)?;

    let ts_name = attr
        .rename
        .clone()
        .unwrap_or_else(|| make_string_literal(&s.ident.unraw().to_string(), s.ident.span()));
    type_def(&attr, ts_name, &s.fields)
}

fn type_def(attr: &StructAttr, ts_name: Expr, fields: &Fields) -> Result<DerivedTS> {
    attr.assert_validity(fields)?;

    if let Some(attr_type_override) = &attr.type_override {
        return Ok(stated::type_override(
            attr,
            ts_name,
            attr_type_override,
            false,
        ));
    }
    if let Some(attr_type_as) = &attr.type_as {
        return Ok(stated::type_as(attr, ts_name, attr_type_as));
    }

    if let Some(reason) = attr.unknown_shape() {
        let mut derived = unit::null(attr, ts_name);
        (derived.inline, derived.dependencies) = unknown_type(&attr.crate_rename(), &reason);
        return Ok(derived);
    }
    if let Some(only) = transparent_field(attr, fields)? {
        return newtype::newtype(attr, ts_name, only);
    }

    match fields {
        Fields::Named(named) => match named.named.len() {
            0 if attr.tag.is_none() => Ok(unit::empty_object(attr, ts_name)),
            _ => named::named(attr, ts_name, named),
        },
        Fields::Unnamed(unnamed) => match unnamed.unnamed.len() {
            0 => Ok(unit::empty_array(attr, ts_name)),
            1 => newtype::newtype(attr, ts_name, &unnamed.unnamed[0]),
            _ => tuple::tuple(attr, ts_name, unnamed),
        },
        Fields::Unit => Ok(unit::null(attr, ts_name)),
    }
}

/// What a type prints when its attributes hide the JSON. Exporting it reports the reason.
fn unknown_type(crate_rename: &Path, reason: &str) -> (TokenStream, Dependencies) {
    let mut dependencies = Dependencies::new(crate_rename.clone());
    dependencies.unknown_shape(reason);
    (quote!(#crate_rename::unknown_shape(#reason)), dependencies)
}

/// Print the type of one field and note what it needs. `place` names the field in a message.
fn field_type(
    attr: &StructAttr,
    field_attr: &FieldAttr,
    place: &str,
    ty: &Type,
    dependencies: &mut Dependencies,
) -> TokenStream {
    let krate = attr.crate_rename();
    if let Some(text) = &field_attr.type_override {
        return quote!(#text.to_owned());
    }
    let unknown = field_attr.unknown_shape(&attr.place(place));
    if let Some(reason) = &unknown {
        dependencies.unknown_shape(reason);
    }
    if field_attr.inline || field_attr.flatten {
        dependencies.append_from(ty);
    } else {
        dependencies.push(ty);
    }
    match unknown {
        Some(reason) => quote!(#krate::unknown_shape(#reason)),
        None if field_attr.inline => quote!(<#ty as #krate::TS>::inline(cfg)),
        None => quote!(<#ty as #krate::TS>::name(cfg)),
    }
}

/// The field a `#[serde(transparent)]` struct is written as. The legacy declaration keeps the
/// object `ts-rs` prints.
pub(crate) fn transparent_field<'a>(
    attr: &StructAttr,
    fields: &'a Fields,
) -> Result<Option<&'a Field>> {
    if attr.direction.is_none() || !attr.transparent {
        return Ok(None);
    }
    for field in fields {
        if !FieldAttr::from_field(field, attr.direction)?.skip {
            return Ok(Some(field));
        }
    }
    Ok(None)
}
