use proc_macro2::TokenStream;
use quote::quote;
use syn::{Expr, Field, FieldsNamed, Path, Result};

use crate::{
    DerivedTS,
    attr::{Attr, ContainerAttr, FieldAttr, StructAttr},
    deps::Dependencies,
    utils::{raw_name_to_ts_field, to_ts_ident},
};

pub(crate) fn named(attr: &StructAttr, ts_name: Expr, fields: &FieldsNamed) -> Result<DerivedTS> {
    let crate_rename = attr.crate_rename();

    let mut formatted_fields = Vec::new();
    let mut flattened_fields = Vec::new();
    let mut dependencies = Dependencies::new(crate_rename.clone());

    if let Some(tag) = &attr.tag {
        formatted_fields.push(quote! {
            ::std::format!("\"{}\": \"{}\",", #crate_rename::escape(#tag), #ts_name)
        });
    }

    for field in &fields.named {
        format_field(
            &crate_rename,
            &mut formatted_fields,
            &mut flattened_fields,
            &mut dependencies,
            field,
            attr,
        )?;
    }

    let fields = quote!(<[::std::string::String]>::join(&[#(#formatted_fields),*], " "));
    let flattened = quote!(<[::std::string::String]>::join(&[#(#flattened_fields),*], " & "));

    let inline = match (formatted_fields.len(), flattened_fields.len()) {
        (0, 0) => quote!("{  }".to_owned()),
        (_, 0) => quote!(::std::format!("{{ {} }}", #fields)),
        (0, 1) => quote! {{
            if #flattened.starts_with('(') && #flattened.ends_with(')') {
                #flattened[1..#flattened.len() - 1].trim().to_owned()
            } else {
                #flattened.trim().to_owned()
            }
        }},
        (0, _) => quote!(#flattened),
        (_, _) => quote!(::std::format!("{{ {} }} & {}", #fields, #flattened)),
    };

    let inline_flattened = match (formatted_fields.len(), flattened_fields.len()) {
        (0, 0) => quote!("{  }".to_owned()),
        (_, 0) => quote!(::std::format!("{{ {} }}", #fields)),
        (0, _) => quote!(#flattened),
        (_, _) => quote!(::std::format!("{{ {} }} & {}", #fields, #flattened)),
    };

    Ok(DerivedTS {
        inline_flattened: Some(quote!(#inline_flattened.replace(" } & { ", " "))),
        dependencies,
        // the `replace` combines `{ ... } & { ... }` into just one `{ ... }`. Not necessary, but it
        // results in simpler type definitions.
        ..attr.declare(ts_name, quote!(#inline.replace(" } & { ", " ")))
    })
}

// build an expression which expands to a string, representing a single field of a struct.
//
// formatted_fields will contain all the fields that do not contain the flatten
// attribute, in the format
// key: type,
//
// flattened_fields will contain all the fields that contain the flatten attribute
// in their respective formats, which for a named struct is the same as formatted_fields,
// but for enums is
// ({ /* variant data */ } | { /* variant data */ })
fn format_field(
    crate_rename: &Path,
    formatted_fields: &mut Vec<TokenStream>,
    flattened_fields: &mut Vec<TokenStream>,
    dependencies: &mut Dependencies,
    field: &Field,
    attr: &StructAttr,
) -> Result<()> {
    let field_attr = FieldAttr::from_field(field, attr.direction)?;

    field_attr.assert_validity(field)?;

    if field_attr.skip {
        return Ok(());
    }

    let field_name = to_ts_ident(field.ident.as_ref().unwrap());
    let (is_optional, ty) = crate::optional::of_field(attr, field, &field_attr);
    let optional_annotation = quote!(if #is_optional { "?" } else { "" });

    let formatted_ty = super::field_type(attr, &field_attr, &field_name, &ty, dependencies);

    if field_attr.flatten {
        flattened_fields.push(quote!(<#ty as #crate_rename::TS>::inline_flattened(cfg)));
        return Ok(());
    }

    let name = field_attr.name(attr, &field_name);
    let valid_name = raw_name_to_ts_field(crate_rename, &name);

    // Start every doc string with a newline, because when other characters are in front, it is not "understood" by VSCode
    let docs = match &*field_attr.docs {
        &[] => quote!(""),
        docs => quote!(::std::format!("\n{}", #crate_rename::format_docs(&[#(#docs),*]))),
    };

    formatted_fields.push(quote! {
        ::std::format!("{}{}{}: {},", #docs, #valid_name, #optional_annotation, #formatted_ty)
    });

    Ok(())
}
