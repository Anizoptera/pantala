use std::collections::{HashMap, HashSet};

use proc_macro2::{Ident, Span, TokenStream};
use quote::quote;
use syn::{
    Attribute, Error, Expr, ExprLit, GenericParam, Generics, Lit, LitStr, Meta, MetaNameValue,
    Path, Result, Token, Type, parse_quote, punctuated::Punctuated,
};

use super::attr::{Attr, Serde};
use crate::deps::Dependencies;

macro_rules! syn_err {
    ($l:literal $(, $a:expr)*) => {
        syn_err!(proc_macro2::Span::call_site(); $l $(, $a)*)
    };
    ($s:expr; $l:literal $(, $a:expr)*) => {
        return Err(syn::Error::new($s, format!($l $(, $a)*)))
    };
}

macro_rules! syn_err_spanned {
    ($s:expr; $l:literal $(, $a:expr)*) => {
        return Err(syn::Error::new_spanned($s, format!($l $(, $a)*)))
    };
}

macro_rules! impl_parse {
    ($i:ident ($input:ident, $out:ident) { $($k:pat => $e:expr),* $(,)? }) => {
        impl std::convert::TryFrom<&syn::Attribute> for $i {
            type Error = syn::Error;

            fn try_from(attr: &syn::Attribute) -> syn::Result<Self> { attr.parse_args() }
        }

        impl syn::parse::Parse for $i {
            fn parse($input: syn::parse::ParseStream) -> syn::Result<Self> {
                let mut $out = Self::default();
                loop {
                    let span = $input.span();
                    let key: Ident = $input.call(syn::ext::IdentExt::parse_any)?;
                    match &*key.to_string() {
                        $($k => $e,)*
                        #[allow(unreachable_patterns)]
                        x => syn_err!(
                            span;
                            "Unknown attribute \"{x}\". Allowed attributes are: {}",
                            [$(stringify!($k),)*].join(", ")
                        )
                    }

                    if $input.is_empty() {
                        break;
                    }

                    $input.parse::<syn::Token![,]>()?;
                }

                Ok($out)
            }
        }
    };
    ($i:ident<$inner: ident> ($input:ident, $out:ident) { $($k:pat => $e:expr),* $(,)? }) => {
        impl std::convert::TryFrom<&syn::Attribute> for $i<$inner> {
            type Error = syn::Error;

            fn try_from(attr: &syn::Attribute) -> syn::Result<Self> { attr.parse_args() }
        }

        impl syn::parse::Parse for $i<$inner> {
            fn parse($input: syn::parse::ParseStream) -> syn::Result<Self> {
                let mut $out = Self::default();
                loop {
                    let key: syn::Ident = $input.call(syn::ext::IdentExt::parse_any)?;
                    match &*key.to_string() {
                        $($k => $e,)*
                        #[allow(unreachable_patterns)]
                        x => {
                            let tokens = crate::attr::skip_until_next_comma($input);
                            crate::utils::warn_unsupported_serde(format_args!("{x} {tokens}"));
                        }
                    }

                    if $input.is_empty() {
                        break;
                    }

                    $input.parse::<syn::Token![,]>()?;
                }

                Ok($out)
            }
        }
    };
}

/// Converts a rust identifier to a typescript identifier.
pub fn to_ts_ident(ident: &Ident) -> String {
    let ident = ident.to_string();
    if ident.starts_with("r#") {
        ident.trim_start_matches("r#").to_owned()
    } else {
        ident
    }
}

/// Convert an arbitrary name to a valid Typescript field name.
///
/// If the name contains special characters or if its first character
/// is a number it will be wrapped in quotes.
pub fn raw_name_to_ts_field(crate_rename: &Path, value: &str) -> TokenStream {
    let valid_chars = value
        .chars()
        .all(|c| c.is_alphanumeric() || c == '_' || c == '$');

    let valid_start = value
        .chars()
        .next()
        .is_some_and(|first| !first.is_numeric());

    let valid = valid_chars && valid_start;

    if valid {
        quote!(#value)
    } else {
        quote!(::std::format!("\"{}\"", #crate_rename::escape(#value)))
    }
}

/// Parse all `#[ts(..)]` attributes from the given slice.
pub(crate) fn parse_attrs<'a, A>(attrs: &'a [Attribute]) -> Result<A>
where
    A: TryFrom<&'a Attribute, Error = Error> + Attr,
{
    Ok(attrs
        .iter()
        .filter(|a| a.path().is_ident("ts"))
        .map(A::try_from)
        .collect::<Result<Vec<A>>>()?
        .into_iter()
        .fold(A::default(), |acc, cur| acc.merge(cur)))
}

/// Parse all `#[serde(..)]` attributes from the given slice.
pub fn parse_serde_attrs<'a, A>(attrs: &'a [Attribute]) -> Serde<A>
where
    A: Attr,
    Serde<A>: TryFrom<&'a Attribute, Error = Error>,
{
    attrs
        .iter()
        .filter(|a| a.path().is_ident("serde"))
        .filter_map(|attr| {
            Serde::<A>::try_from(attr)
                .inspect_err(|error| warn_unsupported_serde(error))
                .ok()
        })
        .fold(Serde::<A>::default(), |acc, cur| acc.merge(cur))
}

/// Extracts doc comments from the given attributes, returning a `syn::Expr` for every `#[doc]`
/// attribute. These `syn::Expr`s are expected to evaluate to `&str`.
/// `#[deprecated]` becomes the tag that editors read.
pub fn extract_docs(attrs: &[Attribute]) -> Vec<Expr> {
    attrs
        .iter()
        .filter_map(|attr| match &attr.meta {
            Meta::NameValue(doc) if doc.path.is_ident("doc") => Some(doc.value.clone()),
            meta if meta.path().is_ident("deprecated") => {
                let tag = format!(" @deprecated {}", replacement(meta).unwrap_or_default());
                let tag = tag.trim_end();
                Some(parse_quote!(#tag))
            }
            _ => None,
        })
        .collect()
}

/// What `#[deprecated]` tells the caller to do.
fn replacement(deprecated: &Meta) -> Option<String> {
    let text = |value: &Expr| match value {
        Expr::Lit(ExprLit {
            lit: Lit::Str(text),
            ..
        }) => Some(text.value()),
        _ => None,
    };
    match deprecated {
        Meta::Path(_) => None,
        Meta::NameValue(note) => text(&note.value),
        Meta::List(list) => list
            .parse_args_with(Punctuated::<MetaNameValue, Token![,]>::parse_terminated)
            .ok()?
            .iter()
            .find(|part| part.path.is_ident("note"))
            .and_then(|note| text(&note.value)),
    }
}

// A derive cannot raise a compiler warning on stable Rust. Losing an attribute
// silently would publish a type that contradicts the wire, so print it.
pub(crate) fn warn_unsupported_serde(attribute: impl std::fmt::Display) {
    // Each type is read once per direction. Say it once.
    thread_local!(static SAID: std::cell::RefCell<HashSet<String>> = std::cell::RefCell::default());
    let attribute = attribute.to_string();
    if cfg!(not(feature = "no-serde-warnings"))
        && SAID.with_borrow_mut(|said| said.insert(attribute.clone()))
    {
        eprintln!(
            "warning: native-boundary ignores the serde attribute `{attribute}`.\n  = note: check the exported type against the JSON and add `#[ts(as = \"..\")]` or `#[ts(type = \"..\")]` where they differ"
        );
    }
}

/// formats the generic arguments (like A, B in struct X<A, B>{..}) as "<X>" where x is a comma
/// seperated list of generic arguments, or an empty string if there are no type generics (lifetime/const generics are ignored).
/// this expands to an expression which evaluates to a `String`.
///
/// If a default type arg is encountered, it will be added to the dependencies.
pub fn format_generics(
    deps: &mut Dependencies,
    crate_rename: &Path,
    generics: &Generics,
    concrete: &HashMap<Ident, Type>,
) -> TokenStream {
    let mut expanded_params = generics
        .params
        .iter()
        .filter_map(|param| match param {
            GenericParam::Type(type_param) => {
                if concrete.contains_key(&type_param.ident) {
                    return None;
                }
                let ty = type_param.ident.to_string();
                if let Some((_, default)) = &type_param.default {
                    deps.push(default);
                    Some(quote!(
                        ::std::format!("{} = {}", #ty, <#default as #crate_rename::TS>::name(cfg))
                    ))
                } else {
                    Some(quote!(#ty.to_owned()))
                }
            }
            _ => None,
        })
        .peekable();

    if expanded_params.peek().is_none() {
        return quote!("");
    }

    let comma_separated = quote!([#(#expanded_params),*].join(", "));
    quote!(::std::format!("<{}>", #comma_separated))
}

pub fn make_string_literal(content: &str, span: Span) -> Expr {
    Expr::Lit(ExprLit {
        attrs: vec![],
        lit: Lit::Str(LitStr::new(content, span)),
    })
}
