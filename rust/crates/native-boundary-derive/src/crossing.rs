//! How the values of a signature cross, judged by their spelling alone.

use proc_macro2::{Group, TokenStream, TokenTree};
use quote::{ToTokens, format_ident, quote};
use syn::{
    Attribute, Expr, FnArg, GenericArgument, Ident, Path, PathArguments, Result, ReturnType,
    Signature, Type, TypeParamBound, ext::IdentExt, parse_quote,
};

/// How one value crosses. The generated TypeScript and Rust both follow this choice, which rests on
/// the spelling alone. An alias of `Vec<u8>` therefore crosses as JSON on both sides.
pub(crate) enum Wire {
    Nothing,
    Text,
    /// Numbers of this type, as the memory of a typed array.
    Array(Ident),
    /// One number or boolean, by its name in TypeScript. It crosses as the eight bytes JavaScript
    /// keeps it in.
    Single(&'static str),
    /// Other values in a list. Flat records cross as columns when Rust answers.
    List,
    Json,
    /// An object of this module. Its number crosses.
    Object,
    /// Values of this type, read later. The number of the stream crosses.
    Stream(Box<Type>),
    /// A JavaScript function. Its number crosses.
    Function,
    /// An object of the caller. The number of its first function crosses.
    CallerObject(Box<CallerObject>),
}

/// `Arc<dyn Trait>` or `Box<dyn Trait>`, whose methods the caller writes.
pub(crate) struct CallerObject {
    /// As the function takes it.
    pub holder: Type,
    pub implements: Type,
    pub optional: bool,
}

impl CallerObject {
    pub fn of(ty: &Type) -> Option<Self> {
        let inside = type_arguments(ty, "Option").pop();
        let holder = inside.as_ref().unwrap_or(ty);
        let held = ["Arc", "Box"].map(|name| type_arguments(holder, name).pop());
        let implements = held.into_iter().flatten().next()?;
        // A closure behind `dyn Fn` is no trait of theirs.
        let Type::TraitObject(object) = &implements else {
            return None;
        };
        let named = |bound: &TypeParamBound| matches!(bound, TypeParamBound::Trait(_));
        object.bounds.iter().any(named).then(|| Self {
            holder: holder.clone(),
            implements: implements.clone(),
            optional: inside.is_some(),
        })
    }

    /// What reads its number.
    pub fn read_as(&self, krate: &TokenStream) -> Type {
        let implements = &self.implements;
        let object = quote!(#krate::calls::CallerObject<#implements>);
        if self.optional {
            parse_quote!(::core::option::Option<#object>)
        } else {
            parse_quote!(#object)
        }
    }

    /// What the function gets.
    pub fn passed(&self, name: &Ident) -> TokenStream {
        let holder = &self.holder;
        let mut pointer = holder.clone();
        if let Type::Path(path) = &mut pointer
            && let Some(last) = path.path.segments.last_mut()
        {
            last.arguments = PathArguments::None;
        }
        let hold = quote!(|object| -> #holder { #pointer::new(object) });
        if self.optional {
            quote!(#name.map(#hold))
        } else {
            quote!((#hold)(#name))
        }
    }
}

/// Declares `name`, which reads and writes JSON with the library an author named, or with ours.
pub(crate) fn json_library(
    krate: &TokenStream,
    name: &Ident,
    library: Option<&Path>,
) -> TokenStream {
    let Some(library) = library else {
        return quote!(#[doc(hidden)] use #krate::calls::SerdeJson as #name;);
    };
    quote! {
        #[doc(hidden)]
        pub struct #name;

        impl #krate::calls::Json for #name {
            fn read<'de, T: #krate::calls::Deserialize<'de>>(
                text: &'de ::core::primitive::str,
            ) -> ::core::result::Result<T, ::std::string::String> {
                #library::from_str(#krate::calls::whole_letters(text)?).map_err(|error| ::std::string::ToString::to_string(&error))
            }

            fn write(
                value: &(impl #krate::calls::Serialize + ?::core::marker::Sized),
                reply: &mut #krate::calls::Reply<'_>,
            ) -> ::core::result::Result<(), ::std::string::String> {
                let written = #library::to_vec(&#krate::calls::exact(value))
                    .map_err(|error| ::std::string::ToString::to_string(&error))?;
                reply.finished(written);
                ::core::result::Result::Ok(())
            }
        }
    }
}

/// The module named in `json = path`.
pub(crate) fn library_path(value: &Expr) -> Result<Path> {
    match value {
        Expr::Path(path) if path.qself.is_none() => Ok(path.path.clone()),
        _ => {
            syn_err_spanned!(value; "Name a module with the functions `from_str` and `to_vec`, such as `json = sonic_rs`")
        }
    }
}

/// Describes a value for the exporter and adds the types it names to `types`.
pub(crate) fn shape(
    krate: &TokenStream,
    ty: &Type,
    wire: &Wire,
    types: &mut Vec<Type>,
) -> TokenStream {
    match wire {
        Wire::Nothing => quote!(#krate::calls::Shape::VOID),
        Wire::Array(element) => {
            let name = match element.to_string().split_at(1) {
                ("u", bits) => format!("Uint{bits}Array"),
                ("i", bits) => format!("Int{bits}Array"),
                (_, bits) => format!("Float{bits}Array"),
            };
            quote!(#krate::calls::Shape::Array(#name))
        }
        Wire::Object => match type_arguments(ty, "Option").as_slice() {
            [inner] => {
                let name = object_name(inner);
                quote!(#krate::calls::Shape::Object { name: #name, nullable: true })
            }
            _ => {
                let name = object_name(ty);
                quote!(#krate::calls::Shape::Object { name: #name, nullable: false })
            }
        },
        Wire::Stream(item) => {
            let item = shape(krate, item, &self::wire(item), types);
            quote!(#krate::calls::Shape::Stream(const { &#item }))
        }
        Wire::Function => {
            let mut parts = type_arguments(ty, "Callback").into_iter();
            let given = match parts.next() {
                Some(Type::Tuple(tuple)) => tuple.elems.into_iter().collect(),
                other => other.into_iter().collect::<Vec<_>>(),
            };
            let given: Vec<_> = given
                .iter()
                .map(|ty| shape(krate, ty, &Wire::Json, types))
                .collect();
            let answer = match parts.next() {
                Some(ty) if !matches!(self::wire(&ty), Wire::Nothing) => {
                    shape(krate, &ty, &Wire::Json, types)
                }
                _ => quote!(#krate::calls::Shape::VOID),
            };
            quote!(#krate::calls::Shape::Function {
                arguments: &[#(#given),*],
                value: &#answer,
            })
        }
        Wire::CallerObject(object) => {
            let CallerObject {
                implements,
                optional,
                ..
            } = &**object;
            // Its signatures change the fingerprint as any other type does.
            let signatures = parse_quote!(#krate::calls::SignaturesOf<#implements>);
            if !types.contains(&signatures) {
                types.push(signatures);
            }
            quote!(#krate::calls::Shape::CallerObject {
                interface: &<#implements as #krate::calls::ImplementedByCaller>::INTERFACE,
                optional: #optional,
            })
        }
        Wire::Text | Wire::Single(_) | Wire::List | Wire::Json => {
            if !types.contains(ty) {
                types.push(ty.clone());
            }
            quote!(#krate::calls::Shape::of::<#ty>())
        }
    }
}

/// The class of an object in the generated code, which no path or `r#` can be a part of.
fn object_name(ty: &Type) -> String {
    match ty {
        Type::Path(path) => path
            .path
            .segments
            .last()
            .map(|last| last.ident.unraw().to_string()),
        _ => None,
    }
    .unwrap_or_else(|| ty.to_token_stream().to_string())
}

/// The type to decode for an argument, and whether the function wants a reference to it.
pub(crate) fn owned(ty: &Type) -> (Type, bool) {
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

/// Whether JavaScript passes more than one value.
pub(crate) fn others(sig: &Signature) -> bool {
    let hidden = |input: &&FnArg| !matches!(input, FnArg::Typed(input) if is_named(&input.ty, "Cancellation"));
    sig.inputs.iter().filter(hidden).count() > 1
}

pub(crate) fn optional_value(ty: &Type) -> Option<Type> {
    type_arguments(ty, "Option").pop()
}

pub(crate) fn wire(ty: &Type) -> Wire {
    match ty {
        Type::Tuple(tuple) if tuple.elems.is_empty() => Wire::Nothing,
        Type::Reference(reference) => match &*reference.elem {
            Type::Slice(slice) => array_of(&slice.elem),
            elem if is_named(elem, "str") => Wire::Text,
            _ => Wire::Json,
        },
        ty if is_named(ty, "String") => Wire::Text,
        ty if is_named(ty, "bool") => Wire::Single("boolean"),
        ty if SINGLES.iter().any(|name| is_named(ty, name)) => Wire::Single("number"),
        ty => match &*type_arguments(ty, "Vec") {
            [only] => array_of(only),
            _ => Wire::Json,
        },
    }
}

/// The numbers of `calls::Single`.
pub(crate) const SINGLES: [&str; 11] = [
    "u8", "i8", "u16", "i16", "u32", "i32", "u64", "i64", "usize", "isize", "f64",
];

/// How a list of these crosses. 64-bit integers stay JSON, because their arrays hold `bigint`.
pub(crate) fn array_of(element: &Type) -> Wire {
    const NUMBERS: [&str; 8] = ["u8", "i8", "u16", "i16", "u32", "i32", "f32", "f64"];
    match NUMBERS.iter().find(|name| is_named(element, name)) {
        Some(name) => Wire::Array(format_ident!("{name}")),
        None => Wire::List,
    }
}

/// The value and the error of a `Result`. An alias such as `type Result<T> = ..` names no error, so
/// the compiler looks it up.
pub(crate) fn result_sides(ty: &Type) -> Option<(Type, Type)> {
    match &*type_arguments(ty, "Result") {
        [value, error] => Some((value.clone(), error.clone())),
        [value] => {
            let error = parse_quote!(<#ty as ::native_boundary::calls::Fallible>::Error);
            Some((value.clone(), error))
        }
        _ => None,
    }
}

pub(crate) fn is_named(ty: &Type, name: &str) -> bool {
    matches!(ty, Type::Path(path) if path.path.segments.last().is_some_and(|last| last.ident == name))
}

pub(crate) fn type_arguments(ty: &Type, name: &str) -> Vec<Type> {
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

/// Refuses what a signature can say and no caller could tell apart or write out.
pub(crate) fn check_signature(sig: &Signature) -> Result<()> {
    for input in &sig.inputs {
        let attrs = match input {
            FnArg::Typed(input) => &input.attrs,
            FnArg::Receiver(receiver) => &receiver.attrs,
        };
        // A macro cannot tell whether the condition holds.
        let chosen = |attr: &&Attribute| {
            ["cfg", "cfg_attr"]
                .iter()
                .any(|name| attr.path().is_ident(name))
        };
        if let Some(chosen) = attrs.iter().find(chosen) {
            syn_err_spanned!(chosen; "Put this condition on the whole function, and write one function for each case");
        }
        if let FnArg::Typed(input) = input {
            check_nothing(&input.ty)?;
        }
    }
    match &sig.output {
        ReturnType::Type(_, ty) => check_nothing(ty),
        ReturnType::Default => Ok(()),
    }
}

/// `None` is `null` in every language. A second kind of nothing inside the same `Option` is too, and
/// `Some(None)` would arrive as `None`. A field of a record may do this, because serde can leave it out.
fn check_nothing(ty: &Type) -> Result<()> {
    match ty {
        Type::Path(path) => {
            if let [inner] = &*type_arguments(ty, "Option")
                && is_nothing(inner)
            {
                syn_err_spanned!(ty; "`None` and `Some` of nothing both arrive as `null`. Return or take an enum with a variant for each case, or a `bool` for `Option<()>`");
            }
            for segment in &path.path.segments {
                if let PathArguments::AngleBracketed(list) = &segment.arguments {
                    for argument in &list.args {
                        if let GenericArgument::Type(ty) = argument {
                            check_nothing(ty)?;
                        }
                    }
                }
            }
            Ok(())
        }
        Type::Reference(reference) => check_nothing(&reference.elem),
        Type::Paren(paren) => check_nothing(&paren.elem),
        Type::Slice(slice) => check_nothing(&slice.elem),
        Type::Array(array) => check_nothing(&array.elem),
        Type::Tuple(tuple) => tuple.elems.iter().try_for_each(check_nothing),
        _ => Ok(()),
    }
}

fn is_nothing(ty: &Type) -> bool {
    match ty {
        Type::Tuple(tuple) => tuple.elems.is_empty(),
        Type::Reference(reference) => is_nothing(&reference.elem),
        Type::Paren(paren) => is_nothing(&paren.elem),
        ty if is_named(ty, "Option") => true,
        ty => ["Box", "Arc", "Rc"]
            .iter()
            .any(|holder| type_arguments(ty, holder).first().is_some_and(is_nothing)),
    }
}

/// Serde reads and writes a tuple of up to 16 values, and so the arguments that cross as JSON.
pub(crate) fn check_count(sig: &Signature, arguments: usize) -> Result<()> {
    if arguments > 16 {
        syn_err_spanned!(&sig.ident; "Take a record. At most 16 arguments can cross beside each other, and this one has {arguments}");
    }
    Ok(())
}

/// The generated code stands outside the `impl`, where `Self` means nothing.
pub(crate) fn name_self(sig: &Signature, object: &Ident) -> Result<Signature> {
    fn replace(tokens: TokenStream, object: &Ident) -> TokenStream {
        let named = tokens.into_iter().map(|token| match token {
            TokenTree::Ident(name) if name == "Self" => {
                let mut object = object.clone();
                object.set_span(name.span());
                object.into()
            }
            TokenTree::Group(group) => {
                Group::new(group.delimiter(), replace(group.stream(), object)).into()
            }
            other => other,
        });
        named.collect()
    }
    syn::parse2(replace(sig.to_token_stream(), object))
}

/// A returned reference has an elided lifetime that a description outside the function cannot name.
pub(crate) fn static_references(ty: &Type) -> Type {
    match ty {
        Type::Reference(reference) => {
            let elem = &reference.elem;
            parse_quote!(&'static #elem)
        }
        ty => ty.clone(),
    }
}
