use proc_macro2::TokenStream;
use quote::quote;
use syn::{Fields, ItemEnum, Result, spanned::Spanned};

use crate::attr::{ContainerAttr, EnumAttr, VariantAttr};

/// `ALL` and the `WireValues` impl. The strings are not derived here: the trait runs the type's
/// real `Serialize`, so renames and custom writers need no second interpretation.
pub(crate) fn wire_values(item: &ItemEnum) -> Result<TokenStream> {
    let krate = EnumAttr::from_attrs(&item.attrs, None)?.crate_rename();
    if !item.generics.params.is_empty() {
        syn_err_spanned!(&item.generics; "WireValues needs one fixed list, so the enum cannot be generic");
    }
    if item.variants.is_empty() {
        syn_err_spanned!(item; "WireValues needs at least one variant");
    }
    let mut written = Vec::with_capacity(item.variants.len());
    for variant in &item.variants {
        if !matches!(variant.fields, Fields::Unit) {
            syn_err!(variant.span(); "WireValues needs variants without fields. Use TS alone for this enum");
        }
        if !VariantAttr::from_attrs(&variant.attrs, None)?.skip {
            let ident = &variant.ident;
            let name = ident.to_string();
            written.push(quote!((#name, Self::#ident)));
        }
    }
    let ItemEnum {
        ident,
        vis,
        variants,
        ..
    } = item;
    let all = variants.iter().map(|variant| &variant.ident);
    let count = variants.len();
    Ok(quote! {
        #[automatically_derived]
        impl #ident {
            /// Every variant, in declaration order.
            #[allow(dead_code)]
            #vis const ALL: [Self; #count] = [#(Self::#all),*];
        }

        #[automatically_derived]
        impl #krate::WireValues for #ident {
            fn variants() -> &'static [(&'static str, Self)] {
                const { &[#(#written),*] }
            }
        }
    })
}
