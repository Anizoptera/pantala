use proc_macro2::Span;
use syn::{
    Error, Expr, Field, GenericArgument, Ident, Path, PathArguments, Token, Type, ext::IdentExt,
    parse::ParseStream, parse_quote, parse_quote_spanned, spanned::Spanned,
};

use crate::attr::{ContainerAttr, Direction, FieldAttr, StructAttr};

/// Indicates whether the field is marked with `#[ts(optional)]`.
/// `#[ts(optional)]` turns an `t: Option<T>` into `t?: T`, while
/// `#[ts(optional = nullable)]` turns it into `t?: T | null`.
#[derive(Default, Clone, Copy)]
pub enum Optional {
    /// Explicitly marked as optional with `#[ts(optional)]`
    #[allow(clippy::enum_variant_names)]
    Optional { nullable: bool },

    /// Explicitly marked as not optional with `#[ts(optional = false)]`
    #[allow(clippy::enum_variant_names)]
    NotOptional,

    #[default]
    Inherit,
}

impl Optional {
    pub fn or(self, other: Optional) -> Self {
        match (self, other) {
            (Self::Inherit, other) | (other, Self::Inherit) => other,
            (Self::Optional { nullable: a }, Self::Optional { nullable: b }) => {
                Self::Optional { nullable: a || b }
            }
            _ => other,
        }
    }
}

pub fn parse_optional(input: ParseStream) -> syn::Result<Optional> {
    let optional = if input.peek(Token![=]) {
        input.parse::<Token![=]>()?;
        let span = input.span();

        match Ident::parse_any(input)?.to_string().as_str() {
            "nullable" => Optional::Optional { nullable: true },
            "false" => Optional::NotOptional,
            _ => Err(Error::new(span, "expected 'nullable'"))?,
        }
    } else {
        Optional::Optional { nullable: false }
    };

    Ok(optional)
}

/// Whether a field can be missing, as a Rust expression, and its type while present.
pub fn of_field(attr: &StructAttr, field: &Field, field_attr: &FieldAttr) -> (Expr, Type) {
    let ty = field_attr.type_as(&field.ty);
    let Some(direction) = attr.direction else {
        return apply(
            &attr.crate_rename(),
            attr.optional_fields,
            &ty,
            field_attr,
            field.span(),
        );
    };
    let (optional, ty) = in_direction(direction, &field.ty, ty, field_attr, attr.has_default);
    (parse_quote!(#optional), ty)
}

/// Given a field, return a tuple `(is_optional, type)`.  
///
/// `is_optional`:  
/// An expression evaluating to bool, indicating whether the field should be annotated with `?`.
///
/// `type`:  
/// The transformed type of the field after applying the `#[ts(optional)]` annotation.
/// This will be either  
/// - the unmodified type of the field (no optional or `#[ts(optional = nullable)]`) or  
/// - if the field is an `Option<T>`, its inner type `T´ (`#[ts(optional)]`)
fn apply(
    crate_rename: &Path,
    for_struct: Optional,
    field_ty: &Type,
    attr: &FieldAttr,
    span: Span,
) -> (Expr, Type) {
    match (for_struct, attr.optional) {
        // explicit `#[ts(optional = false)]` on field, or inherited from struct.
        (Optional::NotOptional, Optional::Inherit) | (_, Optional::NotOptional) => {
            (parse_quote!(false), field_ty.clone())
        }
        // explicit `#[ts(optional)]` on field.
        // It takes precedence over the struct attribute, and is enforced **AT COMPILE TIME**
        (_, Optional::Optional { nullable }) => (
            parse_quote!(true),
            if nullable {
                field_ty.clone()
            } else {
                // expression that evaluates to the the Option's inner type,
                // but fails to compile if `field_ty` is not an `Option`.
                parse_quote_spanned! {
                    span => <#field_ty as #crate_rename::IsOption>::Inner
                }
            },
        ),
        // Inherited `#[ts(optional)]` from the struct.
        // Acts like `#[ts(optional)]` on a field, but does not error on non-`Option` fields.
        // Instead, it is a no-op.
        (Optional::Optional { nullable }, Optional::Inherit) if attr.type_override.is_none() => (
            parse_quote! {
                <#field_ty as #crate_rename::TS>::IS_OPTION
            },
            if nullable {
                field_ty.clone()
            } else {
                unwrap_option(crate_rename, field_ty)
            },
        ),
        // no applicable `#[ts(optional)]` attributes
        _ => {
            // field may be omitted during serialization and has a default value, so the field can be
            // treated as `#[ts(optional = nullable)]`.
            let is_optional = attr.maybe_omitted() && attr.has_default;
            (parse_quote!(#is_optional), field_ty.clone())
        }
    }
}

/// Whether a field can be missing in one direction, and its type while present. Serde decides both.
/// `#[ts(optional)]` is a claim about the legacy declaration and is not consulted.
pub fn in_direction(
    direction: Direction,
    /* The type serde sees, before `#[ts(as)]`. */ rust_ty: &Type,
    ty: Type,
    attr: &FieldAttr,
    container_default: bool,
) -> (bool, Type) {
    match direction {
        Direction::FromRust => match &attr.omitted_when {
            // The predicate removes every null, so the reader never sees one.
            Some(predicate) if predicate.ends_with("Option::is_none") => {
                (true, option_inner(&ty).cloned().unwrap_or(ty))
            }
            omitted => (omitted.is_some(), ty),
        },
        Direction::IntoRust => {
            // Serde reads a missing Option as None, but only through its own reader. A tuple has no
            // names to miss, so only a default shortens it.
            let none_when_missing =
                attr.named && !attr.has_custom_reader() && option_inner(rust_ty).is_some();
            (
                attr.has_default || container_default || none_when_missing,
                ty,
            )
        }
    }
}

/// `T` when the type is spelled `Option<T>`. An alias is not seen through, so its field stays
/// required, which Rust also accepts.
fn option_inner(ty: &Type) -> Option<&Type> {
    let path = match ty {
        Type::Group(group) => return option_inner(&group.elem),
        Type::Paren(paren) => return option_inner(&paren.elem),
        Type::Path(path) => &path.path,
        _ => return None,
    };
    let last = path
        .segments
        .last()
        .filter(|segment| segment.ident == "Option")?;
    match &last.arguments {
        PathArguments::AngleBracketed(arguments) => match arguments.args.first()? {
            GenericArgument::Type(inner) => Some(inner),
            _ => None,
        },
        _ => None,
    }
}

/// Unwraps the given option type, turning `Option<T>` into `T`.
/// otherwise, return the provided type as-is.
fn unwrap_option(crate_rename: &Path, ty: &Type) -> Type {
    parse_quote! {<#ty as #crate_rename::TS>::OptionInnerType}
}
