//! `#[java::class("..")]`: a trait without bodies becomes a Rust type that stands for a Java class.

use proc_macro2::TokenStream;
use quote::{ToTokens, quote};
use syn::{
    Attribute, FnArg, ItemTrait, LitStr, Pat, ReceiverKind, Result, ReturnType, TraitItem,
    TraitItemFn, ext::IdentExt, spanned::Spanned,
};

use crate::attr::Inflection;

/// What `#[java(..)]` says about one member.
#[derive(Default)]
struct Said {
    new: bool,
    field: bool,
    name: Option<String>,
}

impl Said {
    fn of(attributes: &[Attribute]) -> Result<Self> {
        let mut said = Self::default();
        for attribute in attributes.iter().filter(|it| it.path().is_ident("java")) {
            attribute.parse_nested_meta(|meta| {
                if meta.path.is_ident("new") {
                    said.new = true;
                } else if meta.path.is_ident("field") {
                    said.field = true;
                } else if meta.path.is_ident("name") {
                    said.name = Some(meta.value()?.parse::<LitStr>()?.value());
                } else {
                    return Err(meta.error("expected `new`, `field` or `name = \"..\"`"));
                }
                Ok(())
            })?;
        }
        Ok(said)
    }
}

pub fn class(name: &LitStr, item: &ItemTrait) -> Result<TokenStream> {
    let java = quote!(::native_boundary::calls::java);
    if let Some(extended) = item.supertraits.first() {
        syn_err!(extended.span(); "a Java class says nothing of what it extends here. Turn an object into another of its classes with `object().cast()`");
    }
    if !item.generics.params.is_empty() {
        syn_err!(item.generics.span(); "Java forgets type parameters before it runs. Take and answer `java::Object`, and use `cast`");
    }
    let (visibility, ident, attributes) = (&item.vis, &item.ident, &item.attrs);
    let mut members = Vec::new();
    let mut methods = Vec::new();
    for item in &item.items {
        let TraitItem::Fn(function) = item else {
            syn_err!(item.span(); "a Java class is declared with functions alone");
        };
        let (member, method) = member(&java, visibility, members.len(), function)?;
        members.push(member);
        methods.push(method);
    }
    Ok(quote! {
        #(#attributes)*
        #[derive(Clone, Debug)]
        #visibility struct #ident(#java::Object);

        impl #java::Class for #ident {
            fn object(&self) -> &#java::Object {
                &self.0
            }

            fn declared() -> &'static #java::Declared {
                static DECLARED: #java::Declared = #java::Declared::new(#name, &[#(#members),*]);
                &DECLARED
            }

            fn from_object(object: #java::Object) -> Self {
                Self(object)
            }
        }

        impl #ident {
            #(#methods)*
        }
    })
}

/// Its entry in the table and its Rust function.
fn member(
    java: &TokenStream,
    visibility: &syn::Visibility,
    number: usize,
    function: &TraitItemFn,
) -> Result<(TokenStream, TokenStream)> {
    let signature = &function.sig;
    if let Some(body) = &function.default {
        syn_err!(body.span(); "Java has the body of this method");
    }
    if !signature.generics.params.is_empty() || signature.asyncness.is_some() {
        syn_err!(signature.span(); "a Java method is neither generic nor `async` here");
    }
    let said = Said::of(&function.attrs)?;
    let mut target = quote!(::core::option::Option::None);
    let (mut names, mut types) = (Vec::new(), Vec::new());
    for input in &signature.inputs {
        match input {
            FnArg::Receiver(receiver) => {
                if !matches!(receiver.kind, ReceiverKind::Reference(_, _, None)) {
                    syn_err!(receiver.span(); "take `&self`. A Java object is shared");
                }
                target = quote!(::core::option::Option::Some(&self.0));
            }
            FnArg::Typed(typed) => {
                let Pat::Ident(name) = &*typed.pat else {
                    syn_err!(typed.pat.span(); "give this argument a name");
                };
                names.push(&name.ident);
                types.push(&typed.ty);
            }
        }
    }
    let on_object = signature.receiver().is_some();
    let kind = match (said.new, said.field, on_object) {
        (true, true, _) => syn_err!(signature.span(); "it is `new` or a `field`"),
        (true, false, true) => syn_err!(signature.span(); "a constructor has no `self`"),
        (true, false, false) => quote!(New),
        (false, true, on_object) => {
            if let Some(ty) = types.first() {
                syn_err!(ty.span(); "reading a field takes nothing");
            }
            if on_object {
                quote!(Field)
            } else {
                quote!(StaticField)
            }
        }
        (false, false, true) => quote!(Method),
        (false, false, false) => quote!(Static),
    };
    let ReturnType::Type(_, answer) = &signature.output else {
        syn_err!(signature.span(); "a Java method can always throw, so return `java::Result<()>`");
    };
    let answered = quote!(<#answer as #java::Returned>::Value);
    let own = signature.ident.unraw().to_string();
    let name = match said.name {
        _ if said.new => "<init>".to_owned(),
        Some(name) => name,
        // A constant is written the same way in both languages.
        None if own.chars().any(char::is_uppercase) => own,
        None => Inflection::Camel.apply(&own),
    };
    let written = if said.field {
        quote!(<#answered as #java::Answer>::signature(out);)
    } else {
        let last = if said.new {
            quote!(out.push('V');)
        } else {
            quote!(<#answered as #java::Answer>::signature(out);)
        };
        quote! {
            out.push('(');
            #(<#types as #java::Argument>::signature(out);)*
            out.push(')');
            #last
        }
    };
    let kept = function
        .attrs
        .iter()
        .filter(|it| !it.path().is_ident("java"))
        .map(ToTokens::to_token_stream);
    let entry = quote! {
        #java::Member { name: #name, kind: #java::Kind::#kind, signature: |out| { #written } }
    };
    let method = quote! {
        #(#kept)*
        #visibility #signature {
            <Self as #java::Class>::declared().call::<#answered>(#number, #target, &[#(&#names),*])
        }
    };
    Ok((entry, method))
}
