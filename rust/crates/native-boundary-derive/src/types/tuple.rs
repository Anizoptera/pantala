use proc_macro2::TokenStream;
use quote::quote;
use syn::{Expr, Field, FieldsUnnamed, Path, Result, Type, parse_quote, spanned::Spanned};

use crate::{
    DerivedTS,
    attr::{Attr, ContainerAttr, FieldAttr, StructAttr},
    deps::Dependencies,
};

pub(crate) fn tuple(attr: &StructAttr, ts_name: Expr, fields: &FieldsUnnamed) -> Result<DerivedTS> {
    let crate_rename = attr.crate_rename();
    let mut formatted_fields = Vec::new();
    let mut dependencies = Dependencies::new(crate_rename.clone());
    for (index, field) in fields.unnamed.iter().enumerate() {
        format_field(
            &crate_rename,
            &mut formatted_fields,
            &mut dependencies,
            field,
            index,
            attr,
        )?;
    }

    Ok(DerivedTS {
        crate_rename,
        inline: quote! {
            format!(
                "{}[{}]",
                cfg.readonly("readonly "),
                [#(#formatted_fields),*].join(", ")
            )
        },
        inline_flattened: None,
        docs: attr.docs.clone(),
        dependencies,
        export: attr.export,
        export_to: attr.export_to.clone(),
        ts_name,
        concrete: attr.concrete.clone(),
        bound: attr.bound.clone(),
        ts_enum: None,
        is_enum: quote!(false),
    })
}

fn format_field(
    crate_rename: &Path,
    formatted_fields: &mut Vec<TokenStream>,
    dependencies: &mut Dependencies,
    field: &Field,
    index: usize,
    attr: &StructAttr,
) -> Result<()> {
    let field_attr = FieldAttr::from_field(field, attr.direction)?;
    field_attr.assert_validity(field)?;

    if field_attr.skip {
        return Ok(());
    }

    let unknown = field_attr.unknown_shape(&attr.place(&index.to_string()));
    if let Some(reason) = &unknown {
        dependencies.unknown_shape(reason);
    }
    let ty = field_attr.type_as(&field.ty);
    let (is_optional, ty): (Expr, Type) = match attr.direction {
        None => crate::optional::apply(
            crate_rename,
            attr.optional_fields,
            &ty,
            &field_attr,
            field.span(),
        ),
        Some(direction) => {
            let (optional, ty) = crate::optional::in_direction(
                direction,
                &field.ty,
                ty,
                &field_attr,
                attr.has_default,
            );
            (parse_quote!(#optional), ty)
        }
    };

    if field_attr.type_override.is_none() {
        if field_attr.inline {
            dependencies.append_from(&ty);
        } else {
            dependencies.push(&ty);
        }
    }

    let formatted_ty = unknown
        .map(|reason| quote!(#crate_rename::unknown_shape(#reason)))
        .or(field_attr.type_override.map(|t| quote!(#t.to_owned())))
        .unwrap_or_else(|| {
            if field_attr.inline {
                quote!(<#ty as #crate_rename::TS>::inline(cfg))
            } else {
                quote!(<#ty as #crate_rename::TS>::name(cfg))
            }
        });

    formatted_fields.push(quote! {
        if #is_optional {
            format!("({})?", #formatted_ty)
        } else {
            #formatted_ty
        }
    });

    Ok(())
}
