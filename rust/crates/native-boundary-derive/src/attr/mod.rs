use std::collections::HashMap;

pub use r#enum::*;
pub use field::*;
use proc_macro2::{TokenStream, TokenTree};
use quote::quote;
pub use r#struct::*;
use syn::{
    Error, Expr, Ident, Lit, Path, Result, Token, WherePredicate, parenthesized,
    parse::{Parse, ParseStream},
    punctuated::Punctuated,
    token::Paren,
};
pub use variant::*;

use crate::DerivedTS;

mod r#enum;
mod field;
mod r#struct;
mod variant;

/// Which way a value crosses. Without one, the derive keeps the declaration `ts-rs` prints.
#[derive(Copy, Clone, Debug, PartialEq)]
pub enum Direction {
    IntoRust,
    FromRust,
}

#[derive(Copy, Clone, Debug)]
pub enum Inflection {
    Lower,
    Upper,
    Camel,
    Snake,
    Pascal,
    ScreamingSnake,
    Kebab,
    ScreamingKebab,
}

pub(super) trait Attr: Default {
    type Item;

    fn merge(self, other: Self) -> Self;
    fn assert_validity(&self, item: &Self::Item) -> Result<()>;
}

/// What `StructAttr` and `EnumAttr` share.
pub(super) trait ContainerAttr: Attr {
    fn crate_rename(&self) -> Path;

    /// A declaration with everything the attributes say. It needs nothing else, is no enum and
    /// cannot be flattened, so the caller sets the fields where its type differs.
    fn declare(&self, ts_name: Expr, inline: TokenStream) -> DerivedTS;
}

macro_rules! impl_container_attr {
    ($i:ident) => {
        impl ContainerAttr for $i {
            fn crate_rename(&self) -> syn::Path {
                self.crate_rename
                    .clone()
                    .unwrap_or_else(|| syn::parse_quote!(::native_boundary::types))
            }

            fn declare(
                &self,
                ts_name: syn::Expr,
                inline: proc_macro2::TokenStream,
            ) -> crate::DerivedTS {
                let crate_rename = self.crate_rename();
                crate::DerivedTS {
                    crate_rename: crate_rename.clone(),
                    ts_name,
                    docs: self.docs.clone(),
                    inline,
                    inline_flattened: None,
                    dependencies: crate::deps::Dependencies::new(crate_rename),
                    concrete: self.concrete.clone(),
                    bound: self.bound.clone(),
                    ts_enum: None,
                    is_enum: quote::quote!(false),
                    export: self.export,
                    export_to: self.export_to.clone(),
                }
            }
        }
    };
}
use impl_container_attr;

#[derive(Default)]
pub(super) struct Serde<T>(pub T)
where
    T: Attr;

impl<T> Serde<T>
where
    T: Attr,
{
    pub fn merge(self, other: Self) -> Self {
        Self(self.0.merge(other.0))
    }
}

impl Inflection {
    pub fn apply(self, string: &str) -> String {
        match self {
            Inflection::Lower => string.to_lowercase(),
            Inflection::Upper => string.to_uppercase(),
            Inflection::Camel => {
                let pascal = Inflection::apply(Inflection::Pascal, string);
                pascal[..1].to_ascii_lowercase() + &pascal[1..]
            }
            Inflection::Snake => {
                let mut s = String::new();

                for (i, ch) in string.char_indices() {
                    if ch.is_uppercase() && i != 0 {
                        s.push('_');
                    }
                    s.push(ch.to_ascii_lowercase());
                }

                s
            }
            Inflection::Pascal => {
                let mut s = String::with_capacity(string.len());

                let mut capitalize = true;
                for c in string.chars() {
                    if c == '_' {
                        capitalize = true;
                        continue;
                    } else if capitalize {
                        s.push(c.to_ascii_uppercase());
                        capitalize = false;
                    } else {
                        s.push(c)
                    }
                }

                s
            }
            Inflection::ScreamingSnake => Self::Snake.apply(string).to_ascii_uppercase(),
            Inflection::Kebab => Self::Snake.apply(string).replace('_', "-"),
            Inflection::ScreamingKebab => Self::Kebab.apply(string).to_ascii_uppercase(),
        }
    }
}

fn skip_until_next_comma(input: ParseStream) -> proc_macro2::TokenStream {
    input
        .step(|cursor| {
            let mut stuff = quote!();
            let mut rest = *cursor;

            if let Some((TokenTree::Punct(ref punct), _)) = cursor.token_tree()
                && punct.as_char() == ','
            {
                return Ok((stuff, rest));
            }

            while let Some((tt, next)) = rest.token_tree() {
                if let Some((TokenTree::Punct(punct), _)) = next.token_tree()
                    && punct.as_char() == ','
                {
                    return Ok((stuff, next));
                }

                rest = next;
                stuff = quote!(#stuff #tt)
            }

            Ok((stuff, rest))
        })
        .unwrap()
}

/// `= X` for both directions or `(serialize = X, deserialize = Y)` as serde spells it.
/// Returns what Rust writes, then what it reads.
fn parse_sides<T: Clone>(
    input: ParseStream,
    value: fn(ParseStream) -> Result<T>,
) -> Result<(Option<T>, Option<T>)> {
    if !input.peek(Paren) {
        let both = value(input)?;
        return Ok((Some(both.clone()), Some(both)));
    }
    let content;
    parenthesized!(content in input);
    let (mut written, mut read) = (None, None);
    while !content.is_empty() {
        let side: Ident = content.parse()?;
        match side.to_string().as_str() {
            "serialize" => written = Some(value(&content)?),
            "deserialize" => read = Some(value(&content)?),
            _ => syn_err!(side.span(); "expected `serialize` or `deserialize`"),
        }
        if !content.is_empty() {
            content.parse::<Token![,]>()?;
        }
    }
    Ok((written, read))
}

/// Accept an attribute that does not change the declaration, in any form serde allows.
fn skip_value(input: ParseStream) -> Result<()> {
    if input.peek(Paren) {
        let content;
        parenthesized!(content in input);
        content.parse::<proc_macro2::TokenStream>()?;
    } else {
        parse_optional_assign_str(input)?;
    }
    Ok(())
}

/// Why a declaration cannot say what crosses here, and how to state it. `reader` and `writer` are
/// the attributes that swap the value for another one.
pub fn unknown_shape(
    place: &str,
    direction: Option<Direction>,
    reader: Option<&str>,
    writer: Option<&str>,
) -> Option<String> {
    let (attribute, crosses, side, fact) = match direction? {
        Direction::IntoRust => (reader?, "reads", "deserialize", "accepts"),
        Direction::FromRust => (writer?, "writes", "serialize", "writes"),
    };
    Some(format!(
        "{place} {crosses} through `{attribute}`, which hides the JSON from the derive. State what Rust {fact} with `#[ts(type({side} = \"..\"))]` or `#[ts(as({side} = \"..\"))]`"
    ))
}

fn parse_assign_expr(input: ParseStream) -> Result<Expr> {
    input.parse::<Token![=]>()?;
    Expr::parse(input)
}

fn parse_assign_str(input: ParseStream) -> Result<String> {
    input.parse::<Token![=]>()?;
    match Lit::parse(input)? {
        Lit::Str(string) => Ok(string.value()),
        other => Err(Error::new(other.span(), "expected string")),
    }
}

fn parse_optional_assign_str(input: ParseStream) -> Result<Option<String>> {
    if input.peek(Token![=]) {
        Some(parse_assign_str(input))
    } else {
        None
    }
    .transpose()
}

fn parse_concrete(input: ParseStream) -> Result<HashMap<syn::Ident, syn::Type>> {
    struct Concrete {
        ident: syn::Ident,
        _equal_token: Token![=],
        ty: syn::Type,
    }

    impl Parse for Concrete {
        fn parse(input: ParseStream) -> Result<Self> {
            Ok(Self {
                ident: input.parse()?,
                _equal_token: input.parse()?,
                ty: input.parse()?,
            })
        }
    }

    let content;
    parenthesized!(content in input);

    Ok(
        Punctuated::<Concrete, Token![,]>::parse_terminated(&content)?
            .into_iter()
            .map(|concrete| (concrete.ident, concrete.ty))
            .collect(),
    )
}

fn parse_assign_inflection(input: ParseStream) -> Result<Inflection> {
    input.parse::<Token![=]>()?;

    match Lit::parse(input)? {
        Lit::Str(string) => Ok(match &*string.value() {
            "lowercase" => Inflection::Lower,
            "UPPERCASE" => Inflection::Upper,
            "camelCase" => Inflection::Camel,
            "snake_case" => Inflection::Snake,
            "PascalCase" => Inflection::Pascal,
            "SCREAMING_SNAKE_CASE" => Inflection::ScreamingSnake,
            "kebab-case" => Inflection::Kebab,
            "SCREAMING-KEBAB-CASE" => Inflection::ScreamingKebab,
            other => {
                syn_err!(
                    string.span();
                    r#"Value "{other}" is not valid for "rename_all". Accepted values are: "lowercase", "UPPERCASE", "camelCase", "snake_case", "PascalCase", "SCREAMING_SNAKE_CASE", "kebab-case" and "SCREAMING-KEBAB-CASE""#
                )
            }
        }),
        other => Err(Error::new(other.span(), "expected string")),
    }
}

fn parse_assign_from_str<T>(input: ParseStream) -> Result<T>
where
    T: Parse,
{
    input.parse::<Token![=]>()?;
    match Lit::parse(input)? {
        Lit::Str(string) => string.parse(),
        other => Err(Error::new(other.span(), "expected string")),
    }
}

fn parse_bound(input: ParseStream) -> Result<Vec<WherePredicate>> {
    input.parse::<Token![=]>()?;
    match Lit::parse(input)? {
        Lit::Str(string) => {
            let parser = Punctuated::<WherePredicate, Token![,]>::parse_terminated;

            Ok(string.parse_with(parser)?.into_iter().collect())
        }
        other => Err(Error::new(other.span(), "expected string")),
    }
}

/// Bounds stated per direction are about serde's own impls and say nothing about `TS`.
fn parse_serde_bound(input: ParseStream) -> Result<Option<Vec<WherePredicate>>> {
    if input.peek(Paren) {
        skip_value(input)?;
        return Ok(None);
    }
    parse_bound(input).map(Some)
}

fn parse_repr(input: ParseStream) -> Result<Repr> {
    let content;
    parenthesized!(content in input);

    content.parse::<Token![enum]>()?;

    if content.is_empty() {
        return Ok(Repr::Int);
    }

    content.parse::<Token![=]>()?;

    let span = content.span();
    let ident = content.parse::<Ident>()?;
    match ident.to_string().as_str() {
        "name" => Ok(Repr::Name),
        _ => syn_err!(span; "expected `name`"),
    }
}
