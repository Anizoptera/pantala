//! A trait whose methods the caller writes in its own language.

use proc_macro2::TokenStream;
use quote::{format_ident, quote};
use syn::{
    FnArg, ItemTrait, Meta, Pat, ReceiverKind, Result, ReturnType, Token, TraitItem, TraitItemFn,
    Type, ext::IdentExt, parse::Parser, parse_quote, punctuated::Punctuated,
};

use crate::{
    conditional,
    crossing::{
        Wire, check_count, check_signature, is_named, json_library, library_path, result_sides,
        shape, static_references, wire,
    },
    export::{docs, method_name, parameter_name},
    fingerprint::Fingerprint,
};

pub(crate) fn implemented_by_caller(options: TokenStream, item: &ItemTrait) -> Result<TokenStream> {
    let again = quote!(::native_boundary::calls::implemented_by_caller(#options));
    if let Some(both) = conditional::split(item, &again) {
        return Ok(both);
    }
    let krate = quote!(::native_boundary);
    let mut library = None;
    for option in Punctuated::<Meta, Token![,]>::parse_terminated.parse2(options)? {
        match &option {
            Meta::NameValue(option) if option.path.is_ident("json") => {
                library = Some(library_path(&option.value)?);
            }
            _ => syn_err_spanned!(option; "Write `json = a::module` or nothing"),
        }
    }
    let library = json_library(&krate, &format_ident!("__Json"), library.as_ref());
    if let Some(generic) = item.generics.params.first() {
        syn_err_spanned!(generic; "The caller cannot choose a type or lifetime parameter. Use concrete types");
    }
    // It turns `async fn` into what `dyn` can hold, and the implementation needs the same change.
    let boxes: Vec<_> = item
        .attrs
        .iter()
        .filter(|attr| {
            let last = attr.path().segments.last();
            last.is_some_and(|last| last.ident == "async_trait")
        })
        .collect();
    let (mut methods, mut asked, mut types) = (Vec::new(), Vec::new(), Vec::new());
    let mut fingerprint = Fingerprint::new();
    for inside in &item.items {
        let TraitItem::Fn(method) = inside else {
            syn_err_spanned!(inside; "The caller writes functions only. Move this out of the trait");
        };
        // Rust has its own, so nobody needs to write it.
        if method.default.is_some() {
            continue;
        }
        if method.sig.asyncness.is_some() && boxes.is_empty() {
            syn_err_spanned!(&method.sig; "Put `#[async_trait::async_trait]` below this attribute. Without it `dyn` cannot hold an `async fn`");
        }
        fingerprint.add_signature(&method.sig);
        let (body, description) = one_method(&krate, asked.len(), method, &mut types)?;
        methods.push(body);
        asked.push(description);
    }
    if asked.is_empty() {
        syn_err_spanned!(&item.ident; "Give this trait at least one method without a body, or remove the attribute");
    }
    let (ident, shape) = (&item.ident, fingerprint.0);
    let name = ident.unraw().to_string();
    let docs = docs(&item.attrs);
    Ok(quote! {
        #item

        const _: () = {
            #library

            #(#boxes)*
            impl #ident for #krate::calls::CallerObject<dyn #ident> {
                #(#methods)*
            }
        };

        impl #krate::calls::ImplementedByCaller for dyn #ident {
            const INTERFACE: #krate::calls::Interface = #krate::calls::Interface {
                name: #name,
                id: || ::core::any::TypeId::of::<dyn #ident>(),
                docs: #docs,
                methods: &[#(#asked),*],
            };
            const SHAPE: ::core::primitive::u64 = #shape;

            fn visit_types(v: &mut impl #krate::types::TypeVisitor) {
                #(v.visit::<#types>();)*
            }
        }
    })
}

/// The method that asks the caller, and its description.
fn one_method(
    krate: &TokenStream,
    number: usize,
    method: &TraitItemFn,
    types: &mut Vec<Type>,
) -> Result<(TokenStream, TokenStream)> {
    let sig = &method.sig;
    check_signature(sig)?;
    if let Some(generic) = sig.generics.params.first() {
        syn_err_spanned!(generic; "The caller cannot choose a type or lifetime parameter. If this comes from `async_trait`, put that attribute below `implemented_by_caller`");
    }
    match sig.receiver() {
        Some(receiver) if matches!(receiver.kind, ReceiverKind::Reference(_, _, None)) => {}
        _ => {
            syn_err_spanned!(&sig.ident; "Take `&self`. Rust asks one object of the caller, from any thread");
        }
    }
    let ReturnType::Type(_, returned) = &sig.output else {
        syn_err_spanned!(&sig.ident; "Return `Result<(), calls::CallbackFailed>`. The caller's code can fail, and only this answer says so");
    };
    let Some((value, error)) = result_sides(returned) else {
        syn_err_spanned!(returned; "Return `Result<_, calls::CallbackFailed>`, or an error of your own with `From<calls::CallbackFailed>`. The caller's code can fail, and only this answer says so");
    };
    // The caller has no word for this one. Its function throws instead.
    let own_error = !is_named(&error, "CallbackFailed");

    let (mut passed, mut described) = (Vec::new(), Vec::new());
    for input in &sig.inputs {
        let FnArg::Typed(input) = input else { continue };
        let Pat::Ident(name) = &*input.pat else {
            syn_err_spanned!(&input.pat; "Give this argument a plain name. The caller sees it");
        };
        let ident = &name.ident;
        passed.push(quote!(#ident));
        let name = parameter_name(ident);
        let shape = shape(krate, &static_references(&input.ty), &Wire::Json, types);
        described.push(quote!((#name, #shape)));
    }
    check_count(sig, passed.len())?;
    let arguments = if passed.is_empty() {
        quote!(())
    } else {
        quote!((#(#passed,)*))
    };
    let (attrs, number) = (&method.attrs, number as u32);
    let later = sig.asyncness.is_some();
    let (ask, wait) = if later {
        (quote!(request), Some(quote!(.await)))
    } else {
        (quote!(call), None)
    };
    let answer: Type = if own_error {
        parse_quote!(::core::result::Result<#value, #error>)
    } else {
        value.clone()
    };
    let asking = quote!(self.#ask::<__Json, #answer>(#number, #arguments) #wait);
    let body = if own_error {
        quote!(#asking.unwrap_or_else(|failed| {
            ::core::result::Result::Err(::core::convert::From::from(failed))
        }))
    } else {
        asking
    };
    // Only what changes how the method compiles, because its comment stands in the trait.
    let conditions = attrs.iter().filter(|attr| attr.path().is_ident("cfg"));
    let body = quote!(#(#conditions)* #sig { #body });

    let name = method_name(&sig.ident);
    let docs = docs(attrs);
    let value = match wire(&value) {
        Wire::Nothing => quote!(#krate::calls::Shape::VOID),
        _ => shape(krate, &value, &Wire::Json, types),
    };
    let error = if own_error {
        let error = shape(krate, &error, &Wire::Json, types);
        quote!(::core::option::Option::Some(#error))
    } else {
        quote!(::core::option::Option::None)
    };
    let description = quote!(#krate::calls::Asked {
        name: #name,
        docs: #docs,
        arguments: &[#(#described),*],
        value: #value,
        error: #error,
        later: #later,
    });
    Ok((body, description))
}
