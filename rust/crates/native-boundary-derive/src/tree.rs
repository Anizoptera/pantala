//! Describes a type as data, for the languages whose code is not printed by `TS`.
//!
//! It walks the same attributes as [`types`](crate::types), so serde's rules are parsed once. A
//! description says what JSON holds and leaves every word of another language out.

use proc_macro2::TokenStream;
use quote::quote;
use syn::{Expr, Field, Fields, Generics, ItemEnum, ItemStruct, Path, Result, Type, ext::IdentExt};

use crate::{
    attr::{
        Attr, ContainerAttr, Direction, EnumAttr, FieldAttr, Repr, StructAttr, Tagged, VariantAttr,
    },
    types::transparent_field,
    utils::{make_string_literal, to_ts_ident},
};

/// The function of the trait, for both directions.
pub(crate) fn describe(
    krate: &Path,
    generics: &Generics,
    concrete: &std::collections::HashMap<syn::Ident, Type>,
    of: impl Fn(Direction) -> Result<TokenStream>,
) -> Result<TokenStream> {
    let (into_rust, from_rust) = (of(Direction::IntoRust)?, of(Direction::FromRust)?);
    let form = if into_rust.to_string() == from_rust.to_string() {
        into_rust
    } else {
        quote!(match d.direction() {
            #krate::Direction::IntoRust => { #into_rust }
            #krate::Direction::FromRust => { #from_rust }
        })
    };
    let filled = generics
        .type_params()
        .filter(|ty| !concrete.contains_key(&ty.ident))
        .map(|ty| &ty.ident);
    Ok(quote! {
        fn describe(d: &mut #krate::tree::Describer) -> #krate::tree::Form
        where
            Self: 'static,
        {
            #[allow(unused_variables)]
            let filled = |d: &mut #krate::tree::Describer| -> ::std::vec::Vec<#krate::tree::Form> {
                ::std::vec![#(<#filled as #krate::TS>::describe(d)),*]
            };
            #form
        }
    })
}

fn form_of(krate: &Path, ty: &Type) -> TokenStream {
    quote!(<#ty as #krate::TS>::describe(d))
}

fn docs_of(docs: &[Expr]) -> TokenStream {
    quote!(<[::std::string::String]>::join(&[#(::std::string::ToString::to_string(&#docs)),*], "\n"))
}

/// A type with a name of its own, which can stand inside itself.
fn defined(docs: &[Expr], body: &TokenStream) -> TokenStream {
    let docs = docs_of(docs);
    quote!(d.define::<Self>(#docs, filled, |d| #body))
}

/// What the attributes of a type say instead of its fields.
fn stated(
    krate: &Path,
    type_override: Option<&str>,
    type_as: Option<&Type>,
    unknown: Option<String>,
) -> Option<TokenStream> {
    if let Some(text) = type_override {
        return Some(quote!(#krate::tree::Form::stated(#text)));
    }
    if let Some(ty) = type_as {
        let form = form_of(krate, ty);
        return Some(quote!(d.alias::<Self>(|d| #form)));
    }
    unknown.map(|reason| quote!(#krate::tree::Form::Unknown(#reason.to_owned())))
}

pub(crate) fn of_struct(s: &ItemStruct, direction: Direction) -> Result<TokenStream> {
    let attr = StructAttr::from_attrs(&s.attrs, Some(direction))?;
    let krate = attr.crate_rename();
    if let Some(form) = stated(
        &krate,
        attr.type_override.as_deref(),
        attr.type_as.as_ref(),
        attr.unknown_shape(),
    ) {
        return Ok(form);
    }
    let name = attr
        .rename
        .clone()
        .unwrap_or_else(|| make_string_literal(&s.ident.unraw().to_string(), s.ident.span()));
    if let Some(only) = transparent_field(&attr, &s.fields)? {
        let (form, _) = field_form(&krate, &attr, only, "0")?;
        return Ok(quote!(d.alias::<Self>(|d| #form)));
    }
    match &s.fields {
        Fields::Named(_) => {
            let fields = fields_of(&krate, &attr, &s.fields)?;
            let tag = match &attr.tag {
                Some(tag) => quote!(::core::option::Option::Some(
                    (#tag.to_owned(), ::std::string::ToString::to_string(&#name))
                )),
                None => quote!(::core::option::Option::None),
            };
            let body = quote!(#krate::tree::Body::Record { tag: #tag, fields: #fields });
            Ok(defined(&attr.docs, &body))
        }
        Fields::Unnamed(unnamed) if unnamed.unnamed.len() == 1 => {
            let (form, skipped) = field_form(&krate, &attr, &unnamed.unnamed[0], "0")?;
            if skipped {
                return Ok(quote!(#krate::tree::Form::Nothing));
            }
            Ok(quote!(d.alias::<Self>(|d| #form)))
        }
        Fields::Unnamed(_) => {
            let forms = tuple_of(&krate, &attr, &s.fields)?;
            let body = quote!(#krate::tree::Body::Tuple(#forms));
            Ok(defined(&attr.docs, &body))
        }
        Fields::Unit => Ok(quote!(#krate::tree::Form::Nothing)),
    }
}

/// How the value of a field crosses, and whether it is left out altogether.
fn field_form(
    krate: &Path,
    attr: &StructAttr,
    field: &Field,
    place: &str,
) -> Result<(TokenStream, bool)> {
    let field_attr = FieldAttr::from_field(field, attr.direction)?;
    field_attr.assert_validity(field)?;
    if let Some(text) = &field_attr.type_override {
        return Ok((quote!(#krate::tree::Form::stated(#text)), field_attr.skip));
    }
    if let Some(reason) = field_attr.unknown_shape(&attr.place(place)) {
        return Ok((
            quote!(#krate::tree::Form::Unknown(#reason.to_owned())),
            field_attr.skip,
        ));
    }
    Ok((
        form_of(krate, &field_attr.type_as(&field.ty)),
        field_attr.skip,
    ))
}

fn tuple_of(krate: &Path, attr: &StructAttr, fields: &Fields) -> Result<TokenStream> {
    let mut forms = Vec::new();
    for (index, field) in fields.iter().enumerate() {
        let (form, skipped) = field_form(krate, attr, field, &index.to_string())?;
        if !skipped {
            forms.push(form);
        }
    }
    Ok(quote!(::std::vec![#(#forms),*]))
}

fn fields_of(krate: &Path, attr: &StructAttr, fields: &Fields) -> Result<TokenStream> {
    let direction = attr
        .direction
        .expect("a description is made for one direction");
    let mut described = Vec::new();
    for field in fields {
        let field_attr = FieldAttr::from_field(field, attr.direction)?;
        let own = to_ts_ident(field.ident.as_ref().expect("only named fields come here"));
        let (stated, skipped) = field_form(krate, attr, field, &own)?;
        if skipped {
            continue;
        }
        let (optional, ty) = crate::optional::in_direction(
            direction,
            &field.ty,
            field_attr.type_as(&field.ty),
            &field_attr,
            attr.has_default,
        );
        let known = field_attr.type_override.is_none()
            && field_attr.unknown_shape(&attr.place(&own)).is_none();
        let form = if known { form_of(krate, &ty) } else { stated };
        let flat = field_attr.flatten;
        let name = match (field_attr.rename, attr.rename_all) {
            (Some(name), _) => name,
            (None, Some(rename)) => rename.apply(&own),
            (None, None) => own,
        };
        let docs = docs_of(&field_attr.docs);
        described.push(quote!(#krate::tree::Field {
            name: #name.to_owned(),
            docs: #docs,
            form: #form,
            optional: #optional,
            flat: #flat,
        }));
    }
    Ok(quote!(::std::vec![#(#described),*]))
}

pub(crate) fn of_enum(s: &ItemEnum, direction: Direction) -> Result<TokenStream> {
    let attr = EnumAttr::from_attrs(&s.attrs, Some(direction))?;
    attr.assert_validity(s)?;
    let krate = attr.crate_rename();
    if let Some(form) = stated(
        &krate,
        attr.type_override.as_deref(),
        attr.type_as.as_ref(),
        attr.unknown_shape(),
    ) {
        return Ok(form);
    }
    let mut variants = Vec::new();
    for variant in &s.variants {
        let variant_attr = VariantAttr::from_attrs(&variant.attrs, Some(direction))?;
        if variant_attr.skip {
            continue;
        }
        let own = variant.ident.unraw().to_string();
        let name: Expr = match (variant_attr.rename.clone(), &attr.rename_all) {
            (Some(name), _) => name,
            (None, Some(rename)) => make_string_literal(&rename.apply(&own), variant.ident.span()),
            (None, None) => make_string_literal(&own, variant.ident.span()),
        };
        let name = quote!(::std::string::ToString::to_string(&#name));
        if matches!(attr.repr, Some(Repr::Int)) {
            let number = match &variant.discriminant {
                Some((_, value)) => quote!(::core::option::Option::Some((#value) as i64)),
                None => quote!(::core::option::Option::None),
            };
            variants.push(quote!((#own.to_owned(), #number)));
            continue;
        }
        let struct_attr =
            StructAttr::from_variant(&attr, &variant_attr, &variant.fields, own.clone());
        let body = if let Some(form) = stated_variant(&krate, &variant_attr, &own) {
            quote!(#krate::tree::Content::One(#form))
        } else {
            match &variant.fields {
                Fields::Unit => quote!(#krate::tree::Content::Nothing),
                Fields::Unnamed(unnamed) if unnamed.unnamed.len() == 1 => {
                    let (form, skipped) =
                        field_form(&krate, &struct_attr, &unnamed.unnamed[0], "0")?;
                    if skipped {
                        quote!(#krate::tree::Content::Nothing)
                    } else {
                        quote!(#krate::tree::Content::One(#form))
                    }
                }
                Fields::Unnamed(_) => {
                    let forms = tuple_of(&krate, &struct_attr, &variant.fields)?;
                    quote!(#krate::tree::Content::Tuple(#forms))
                }
                Fields::Named(_) => {
                    let fields = fields_of(&krate, &struct_attr, &variant.fields)?;
                    quote!(#krate::tree::Content::Record(#fields))
                }
            }
        };
        let untagged = variant_attr.untagged;
        let docs = docs_of(&crate::utils::extract_docs(&variant.attrs));
        variants.push(quote!(#krate::tree::Variant {
            own: #own.to_owned(),
            name: #name,
            docs: #docs,
            untagged: #untagged,
            content: #body,
        }));
    }
    let body = if matches!(attr.repr, Some(Repr::Int)) {
        quote!(#krate::tree::Body::Numbered(#krate::tree::numbered(&[#(#variants),*])))
    } else {
        let tagging = match attr.tagged()? {
            Tagged::Externally => quote!(External),
            Tagged::Internally { tag } => quote!(Internal { tag: #tag.to_owned() }),
            Tagged::Adjacently { tag, content } => {
                quote!(Adjacent { tag: #tag.to_owned(), content: #content.to_owned() })
            }
            Tagged::Untagged => quote!(Untagged),
        };
        quote!(#krate::tree::Body::Choice {
            tagging: #krate::tree::Tagging::#tagging,
            variants: ::std::vec![#(#variants),*],
        })
    };
    Ok(defined(&attr.docs, &body))
}

fn stated_variant(krate: &Path, attr: &VariantAttr, own: &str) -> Option<TokenStream> {
    if let Some(text) = &attr.type_override {
        return Some(quote!(#krate::tree::Form::stated(#text)));
    }
    if let Some(ty) = &attr.type_as {
        return Some(form_of(krate, ty));
    }
    let reason = attr.unknown_shape(&format!("`{own}`"))?;
    Some(quote!(#krate::tree::Form::Unknown(#reason.to_owned())))
}
