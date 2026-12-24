use std::collections::HashSet;

use proc_macro2::TokenStream;
use quote::{ToTokens, format_ident, quote};
use syn::{
    FnArg, GenericArgument, Ident, Item, ItemFn, ItemMod, Pat, PathArguments, Result, ReturnType,
    Type, Visibility, ext::IdentExt, parse_quote,
};

use crate::{attr::Inflection, utils::extract_docs};

/// Raise this when the meaning of the bytes changes. It is part of every fingerprint, so old
/// JavaScript refuses a new library instead of misreading it.
const PROTOCOL: &str = "1";

fn method_name(function: &Ident) -> String {
    Inflection::Camel.apply(&function.unraw().to_string())
}

/// How one value crosses. The generated TypeScript and Rust both follow this choice, which rests on
/// the spelling alone. An alias of `Vec<u8>` therefore crosses as JSON on both sides.
enum Wire {
    Nothing,
    Text,
    Bytes,
    Json,
}

struct Argument {
    name: Ident,
    /// What serde builds before the call.
    owned: Type,
    borrowed: bool,
    wire: Wire,
    optional: bool,
}

pub(crate) fn export(module: ItemMod) -> Result<TokenStream> {
    let krate = quote!(::native_boundary);
    let ItemMod {
        attrs,
        vis,
        mod_token,
        ident,
        content,
        ..
    } = &module;
    let Some((_, items)) = content else {
        syn_err_spanned!(module; "Put the functions in this module's body. The macro cannot see another file");
    };
    let functions: Vec<_> = items
        .iter()
        .filter_map(|item| match item {
            Item::Fn(function) if matches!(function.vis, Visibility::Public(_)) => Some(function),
            _ => None,
        })
        .collect();
    if functions.is_empty() {
        syn_err_spanned!(ident; "Nothing to export. Mark at least one function `pub`");
    }

    let service = ident.unraw().to_string();
    let mut fingerprint = Fingerprint::new();
    fingerprint.add(PROTOCOL);
    let (mut arms, mut methods) = (Vec::new(), Vec::new());
    let mut names = HashSet::new();
    for (number, function) in (0u32..).zip(&functions) {
        fingerprint.add(&function.sig.to_token_stream().to_string());
        let name = method_name(&function.sig.ident);
        if ["close", "then"].contains(&name.as_str()) || !names.insert(name.clone()) {
            syn_err_spanned!(&function.sig.ident; "TypeScript cannot have this method: `{name}` is reserved or already taken here. Rename the function");
        }
        let (arm, method) = one_call(&krate, number, function)?;
        arms.push(arm);
        methods.push(method);
    }
    let symbol = format!("nb_{service}_{:016x}", fingerprint.0);
    let type_name = Inflection::Pascal.apply(&service);
    let constant = Inflection::Camel.apply(&service);
    let docs = docs(&krate, attrs);
    let test = format_ident!("export_service_{}", service);

    Ok(quote! {
        #(#attrs)*
        #vis #mod_token #ident {
            #(#items)*

            const _: () = {
                #[allow(unsafe_code)]
                #[unsafe(export_name = #symbol)]
                unsafe extern "C" fn entry(
                    call: ::core::primitive::u32,
                    request: *const ::core::primitive::u8,
                    request_length: ::core::primitive::u32,
                    reply: *mut ::core::primitive::u8,
                    capacity: ::core::primitive::u32,
                ) -> ::core::primitive::f64 {
                    fn dispatch(
                        call: ::core::primitive::u32,
                        request: &[::core::primitive::u8],
                        reply: &mut #krate::calls::Reply<'_>,
                    ) -> ::core::result::Result<#krate::calls::Outcome, #krate::calls::Failure> {
                        match call {
                            #(#arms)*
                            _ => #krate::calls::unknown_call(call),
                        }
                    }
                    // SAFETY: only the generated service calls this symbol, with its own buffers.
                    unsafe {
                        #krate::calls::answer(call, request, request_length, reply, capacity, dispatch)
                    }
                }
            };

            #[cfg(test)]
            #[test]
            fn #test() {
                #krate::calls::Service {
                    name: #constant,
                    type_name: #type_name,
                    docs: #docs,
                    symbol: #symbol,
                    methods: ::std::vec![#(#methods),*],
                }
                .export(&#krate::types::Config::from_env())
                .expect("could not export the service");
            }
        }
    })
}

/// The match arm that runs a function, and its description for TypeScript.
fn one_call(
    krate: &TokenStream,
    number: u32,
    function: &ItemFn,
) -> Result<(TokenStream, TokenStream)> {
    let sig = &function.sig;
    if let Some(generic) = sig.generics.params.first() {
        syn_err_spanned!(generic; "JavaScript cannot choose a type or lifetime parameter. Export a function with concrete types");
    }
    if let Some(token) = &sig.asyncness {
        syn_err_spanned!(token; "An exported function runs to completion on the calling thread. Remove `async`");
    }
    let mut arguments = Vec::new();
    for input in &sig.inputs {
        let FnArg::Typed(input) = input else {
            syn_err_spanned!(input; "Export a function without `self`");
        };
        let Pat::Ident(name) = &*input.pat else {
            syn_err_spanned!(&input.pat; "Give this argument a plain name. TypeScript callers see it");
        };
        let (owned, borrowed) = owned(&input.ty);
        arguments.push(Argument {
            name: name.ident.clone(),
            wire: match wire(&owned) {
                Wire::Text if sig.inputs.len() > 1 => Wire::Json,
                Wire::Nothing => Wire::Json,
                wire => wire,
            },
            optional: false,
            owned,
            borrowed,
        });
    }
    if let Some((_, others)) = arguments.split_last()
        && let Some(early) = others.iter().find(|a| matches!(a.wire, Wire::Bytes))
    {
        syn_err_spanned!(&early.name; "Put the one byte argument last. It crosses after the others without being encoded");
    }
    // TypeScript allows an omitted argument only when every later one can be omitted too.
    for argument in arguments.iter_mut().rev() {
        argument.optional = is_named(&argument.owned, "Option");
        if !argument.optional {
            break;
        }
    }

    let (decode, takes, then_bytes) = decode(krate, &arguments);
    let passed = arguments.iter().map(|argument| {
        let name = &argument.name;
        match (argument.borrowed, &argument.wire, arguments.len()) {
            // These already borrow from the request.
            (true, Wire::Bytes, _) | (true, Wire::Text, 1) => quote!(#name),
            (true, ..) => quote!(&#name),
            (false, Wire::Bytes, _) => quote!(#name.to_vec()),
            (false, Wire::Text, 1) => quote!(#name.to_owned()),
            (false, ..) => quote!(#name),
        }
    });
    let ident = &sig.ident;
    let unit: Type = parse_quote!(());
    let returned = match &sig.output {
        ReturnType::Default => unit,
        ReturnType::Type(_, ty) => (**ty).clone(),
    };
    let call = quote!(#ident(#(#passed),*));
    let (run, value, error) = match result_sides(&returned) {
        None => {
            let write = write(&wire(&returned));
            (
                quote!({ let value = #call; #write #krate::calls::Outcome::Value }),
                returned,
                None,
            )
        }
        Some((value, error)) => {
            let write_value = write(&wire(&value));
            (
                quote!(match #call {
                    ::core::result::Result::Ok(value) => { #write_value #krate::calls::Outcome::Value }
                    ::core::result::Result::Err(value) => { reply.json(&value)?; #krate::calls::Outcome::Error }
                }),
                value,
                Some(error),
            )
        }
    };
    let arm = quote!(#number => { #decode ::core::result::Result::Ok(#run) });

    let returns = match wire(&value) {
        Wire::Nothing => "nothing",
        Wire::Text => "text",
        Wire::Bytes => "bytes",
        Wire::Json => "json",
    };
    let form = format!(
        "takes: {takes}, bytes: {then_bytes}, returns: \"{returns}\", fails: {}",
        error.is_some()
    );
    let name = method_name(ident);
    let docs = docs(krate, &function.attrs);
    let described = arguments.iter().map(|argument| {
        let name = Inflection::Camel.apply(&argument.name.unraw().to_string());
        let shape = shape(krate, &argument.owned, &argument.wire);
        let optional = argument.optional;
        quote!((#name, #shape, #optional))
    });
    let value = shape(krate, &static_references(&value), &wire(&value));
    let error = match error {
        None => quote!(::core::option::Option::None),
        Some(error) => {
            let shape = shape(krate, &static_references(&error), &Wire::Json);
            quote!(::core::option::Option::Some(#shape))
        }
    };
    let method = quote!(#krate::calls::Method {
        name: #name,
        docs: #docs,
        arguments: const { &[#(#described),*] },
        value: #value,
        error: #error,
        form: #form,
    });
    Ok((arm, method))
}

/// The statements that bind every argument, then how JavaScript encodes them.
fn decode(krate: &TokenStream, arguments: &[Argument]) -> (TokenStream, String, bool) {
    if let [only] = arguments {
        let name = &only.name;
        match only.wire {
            Wire::Text => {
                return (
                    quote!(let #name = #krate::calls::text(request)?;),
                    "\"text\"".into(),
                    false,
                );
            }
            Wire::Bytes => return (quote!(let #name = request;), "0".into(), true),
            _ => {}
        }
    }
    let (json, bytes) = match arguments.split_last() {
        Some((last, others)) if matches!(last.wire, Wire::Bytes) => (others, Some(&last.name)),
        _ => (arguments, None),
    };
    let split =
        bytes.map(|name| quote!(let (request, #name) = #krate::calls::split_bytes(request)?;));
    let (names, types) = (
        json.iter().map(|argument| &argument.name),
        json.iter().map(|argument| &argument.owned),
    );
    let read = (!json.is_empty())
        .then(|| quote!(let (#(#names,)*): (#(#types,)*) = #krate::calls::arguments(request)?;));
    (
        quote!(#split #read),
        json.len().to_string(),
        bytes.is_some(),
    )
}

fn write(wire: &Wire) -> TokenStream {
    match wire {
        Wire::Nothing => quote!(let () = value;),
        Wire::Text => quote!(reply.bytes(value.as_bytes());),
        Wire::Bytes => quote!(reply.bytes(&value);),
        Wire::Json => quote!(reply.json(&value)?;),
    }
}

fn shape(krate: &TokenStream, ty: &Type, wire: &Wire) -> TokenStream {
    match wire {
        Wire::Nothing => quote!(#krate::calls::Shape::VOID),
        Wire::Bytes => quote!(#krate::calls::Shape::BYTES),
        Wire::Text | Wire::Json => quote!(#krate::calls::Shape::of::<#ty>()),
    }
}

fn docs(krate: &TokenStream, attrs: &[syn::Attribute]) -> TokenStream {
    let docs = extract_docs(attrs);
    if docs.is_empty() {
        return quote!(::core::option::Option::None);
    }
    quote!(::core::option::Option::Some(#krate::types::format_docs(&[#(#docs),*])))
}

/// The type to decode for an argument, and whether the function wants a reference to it.
fn owned(ty: &Type) -> (Type, bool) {
    let Type::Reference(reference) = ty else {
        return (ty.clone(), false);
    };
    let owned = match &*reference.elem {
        Type::Slice(slice) => {
            let element = &slice.elem;
            parse_quote!(::std::vec::Vec<#element>)
        }
        elem if is_named(elem, "str") => parse_quote!(::std::string::String),
        elem => elem.clone(),
    };
    (owned, true)
}

fn wire(ty: &Type) -> Wire {
    match ty {
        Type::Tuple(tuple) if tuple.elems.is_empty() => Wire::Nothing,
        Type::Reference(reference) => match &*reference.elem {
            Type::Slice(slice) if is_named(&slice.elem, "u8") => Wire::Bytes,
            elem if is_named(elem, "str") => Wire::Text,
            _ => Wire::Json,
        },
        ty if is_named(ty, "String") => Wire::Text,
        ty if matches!(&*type_arguments(ty, "Vec"), [only] if is_named(only, "u8")) => Wire::Bytes,
        _ => Wire::Json,
    }
}

fn result_sides(ty: &Type) -> Option<(Type, Type)> {
    match &*type_arguments(ty, "Result") {
        [value, error] => Some((value.clone(), error.clone())),
        _ => None,
    }
}

fn is_named(ty: &Type, name: &str) -> bool {
    matches!(ty, Type::Path(path) if path.path.segments.last().is_some_and(|last| last.ident == name))
}

fn type_arguments(ty: &Type, name: &str) -> Vec<Type> {
    let Type::Path(path) = ty else { return vec![] };
    match path.path.segments.last() {
        Some(last) if last.ident == name => match &last.arguments {
            PathArguments::AngleBracketed(list) => list
                .args
                .iter()
                .filter_map(|argument| match argument {
                    GenericArgument::Type(ty) => Some(ty.clone()),
                    _ => None,
                })
                .collect(),
            _ => vec![],
        },
        _ => vec![],
    }
}

/// A returned reference has an elided lifetime that a description outside the function cannot name.
fn static_references(ty: &Type) -> Type {
    match ty {
        Type::Reference(reference) => {
            let elem = &reference.elem;
            parse_quote!(&'static #elem)
        }
        ty => ty.clone(),
    }
}

/// FNV-1a. It only has to change when a signature does, and the same source must always agree.
struct Fingerprint(u64);

impl Fingerprint {
    fn new() -> Self {
        Self(0xcbf2_9ce4_8422_2325)
    }

    fn add(&mut self, text: &str) {
        // The zero byte keeps neighbouring texts apart.
        for byte in text.bytes().chain([0]) {
            self.0 = (self.0 ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
        }
    }
}
