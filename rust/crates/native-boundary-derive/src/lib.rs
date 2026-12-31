//! Derive macros for `native-boundary`. Depend on that crate, which re-exports them
//! next to the traits they implement.
#![deny(unused)]

use std::collections::HashMap;

use indexmap::IndexSet;

use proc_macro2::{Ident, TokenStream};
use quote::{ToTokens, format_ident, quote};
use syn::{
    ConstParam, Expr, GenericParam, Generics, Item, LifetimeParam, Path, QSelf, Result, Type,
    TypeArray, TypeParam, TypeParen, TypePath, TypeReference, TypeSlice, TypeTuple, WhereClause,
    WherePredicate, parse_quote, spanned::Spanned,
};

use crate::{
    attr::{Direction, Repr},
    deps::Dependencies,
    fingerprint::Fingerprint,
    utils::format_generics,
};

#[macro_use]
mod utils;
mod attr;
mod by_caller;
mod conditional;
mod crossing;
mod deps;
mod export;
mod filled_in;
mod fingerprint;
#[cfg(feature = "java")]
mod java_class;
mod optional;
#[cfg(feature = "described")]
mod tree;
mod types;
mod values;

struct DerivedTS {
    crate_rename: Path,
    ts_name: Expr,
    docs: Vec<Expr>,
    inline: TokenStream,
    inline_flattened: Option<TokenStream>,
    dependencies: Dependencies,
    concrete: HashMap<Ident, Type>,
    bound: Option<Vec<WherePredicate>>,
    ts_enum: Option<Repr>,
    is_enum: TokenStream,

    export: bool,
    export_to: Option<Expr>,
}

impl DerivedTS {
    /// Join the three declarations of one type. Its name, file and docs come from the legacy one,
    /// so both directions export the same names.
    fn by_direction(mut self, into_rust: Self, from_rust: Self) -> Self {
        let krate = self.crate_rename.clone();
        let flat = |shape: &Self| {
            shape.inline_flattened.clone().unwrap_or_else(|| {
                quote!(::std::panic!("{} cannot be flattened", <Self as #krate::TS>::name(cfg)))
            })
        };
        let cfg = quote!(cfg.direction());
        let visits =
            [&self, &into_rust, &from_rust].map(|shape| shape.dependencies.to_token_stream());
        if [&self, &into_rust, &from_rust]
            .iter()
            .any(|shape| shape.inline_flattened.is_some())
        {
            let flattened = [flat(&self), flat(&into_rust), flat(&from_rust)];
            self.inline_flattened = Some(choose(&krate, &cfg, flattened));
        }
        self.inline = choose(
            &krate,
            &cfg,
            [self.inline, into_rust.inline, from_rust.inline],
        );
        let visits = choose(&krate, &quote!(v.direction()), visits);
        self.dependencies
            .choose_by_direction(visits, [into_rust.dependencies, from_rust.dependencies]);
        self
    }

    fn into_impl(
        mut self,
        rust_ty: Ident,
        generics: Generics,
        shape: u64,
        describe: Option<TokenStream>,
    ) -> TokenStream {
        let export = self
            .export
            .then(|| self.generate_export_test(&rust_ty, &generics));

        let output_path_fn = {
            let ts_name = &self.ts_name;
            // expression of type `String` containing the file path
            let path_string = match &self.export_to {
                Some(dir_or_file) => quote![{
                    let dir_or_file = ::std::format!("{}", #dir_or_file);
                    if dir_or_file.ends_with('/') {
                        // export into directory
                        ::std::format!("{dir_or_file}{}.ts", #ts_name)
                    } else {
                        // export into provided file
                        ::std::format!("{dir_or_file}")
                    }
                }],
                None => quote![::std::format!("{}.ts", #ts_name)],
            };

            quote! {
                fn output_path() -> ::core::option::Option<::std::path::PathBuf> {
                    ::core::option::Option::Some(::core::convert::From::from(#path_string))
                }
            }
        };

        let crate_rename = self.crate_rename.clone();
        let docs = match &*self.docs {
            [] => None,
            docs => Some(quote! {
                fn docs() -> ::core::option::Option<::std::string::String> {
                    ::core::option::Option::Some(#crate_rename::format_docs(&[#(#docs),*]))
                }
            }),
        };

        let ident = self.ts_name.clone();
        let impl_start = generate_impl_block_header(
            &crate_rename,
            &rust_ty,
            &generics,
            self.bound.as_deref(),
            &self.dependencies,
        );
        let assoc_type = generate_assoc_type(&rust_ty, &crate_rename, &generics, &self.concrete);
        let name = self.generate_name_fn(&generics);
        let is_enum = self.is_enum.clone();
        let inline = self.generate_inline_fn();
        let decl = self.generate_decl_fn(&rust_ty, &generics);
        let dependencies = &self.dependencies;
        let generics_fn = self.generate_generics_fn(&generics);

        // The code around the derive may have types of its own called `Option` or `String`, or no prelude.
        // Every name here is therefore a full path, and these bring in methods without a name.
        quote! {
            const _: () = {
            #[allow(unused_imports)]
            use ::std::{borrow::ToOwned as _, convert::Into as _, iter::Iterator as _, string::ToString as _};

            #[automatically_derived]
            #impl_start {
                #assoc_type
                type OptionInnerType = Self;

                const IS_ENUM: bool = #is_enum;
                const SHAPE: u64 = #shape;

                fn ident(cfg: &#crate_rename::Config) -> ::std::string::String {
                    (#ident).to_string()
                }

                #docs
                #name
                #decl
                #inline
                #generics_fn
                #output_path_fn
                #describe

                fn visit_dependencies(v: &mut impl #crate_rename::TypeVisitor)
                where
                    Self: 'static,
                {
                    #dependencies
                }
            }
            };

            #export
        }
    }

    /// Returns an expression which evaluates to the TypeScript name of the type, including generic
    /// parameters.
    fn name_with_generics(&self, generics: &Generics) -> TokenStream {
        let name = &self.ts_name;
        let crate_rename = &self.crate_rename;
        let mut generics_ts_names = generics
            .type_params()
            .filter(|ty| !self.concrete.contains_key(&ty.ident))
            .map(|ty| &ty.ident)
            .map(|generic| quote!(<#generic as #crate_rename::TS>::name(cfg)))
            .peekable();

        if generics_ts_names.peek().is_some() {
            quote! {
                ::std::format!(
                    "{}<{}>",
                    cfg.local_name((#name).to_string(), <Self as #crate_rename::TS>::output_path),
                    ::std::vec![#(#generics_ts_names),*].join(", "),
                )
            }
        } else {
            quote!(cfg.local_name((#name).to_string(), <Self as #crate_rename::TS>::output_path))
        }
    }

    /// Generate a dummy unit struct for every generic type parameter of this type.
    /// # Example:
    /// ```compile_fail
    /// struct Generic<A, B, const C: usize> { /* ... */ }
    /// ```
    /// has two generic type parameters, `A` and `B`. This function will therefore generate
    /// ```compile_fail
    /// struct A;
    /// impl native_boundary::types::TS for A { /* .. */ }
    ///
    /// struct B;
    /// impl native_boundary::types::TS for B { /* .. */ }
    /// ```
    fn generate_generic_types(&self, generics: &Generics) -> TokenStream {
        let crate_rename = &self.crate_rename;
        let generics = generics
            .type_params()
            .filter(|ty| !self.concrete.contains_key(&ty.ident))
            .map(|ty| ty.ident.clone());
        let name = quote![<Self as #crate_rename::TS>::name(cfg)];
        quote! {
            #(
                #[derive(
                    ::core::marker::Copy, ::core::clone::Clone, ::core::fmt::Debug, ::core::hash::Hash,
                    ::core::cmp::Eq, ::core::cmp::PartialEq, ::core::cmp::Ord, ::core::cmp::PartialOrd
                )]
                struct #generics;
                impl ::core::fmt::Display for #generics {
                    fn fmt(&self, f: &mut ::core::fmt::Formatter<'_>) -> ::core::fmt::Result {
                        ::std::write!(f, "{:?}", self)
                    }
                }
                impl #crate_rename::TS for #generics {
                    type WithoutGenerics = #generics;
                    type OptionInnerType = Self;
                    fn name(cfg: &#crate_rename::Config) -> ::std::string::String { ::std::stringify!(#generics).to_owned() }
                    fn inline(cfg: &#crate_rename::Config) -> ::std::string::String { ::std::panic!("{} cannot be inlined", #name) }
                    fn inline_flattened(cfg: &#crate_rename::Config) -> ::std::string::String { ::std::stringify!(#generics).to_owned() }
                    fn decl(cfg: &#crate_rename::Config) -> ::std::string::String { ::std::panic!("{} cannot be declared", #name) }
                    fn decl_concrete(cfg: &#crate_rename::Config) -> ::std::string::String { ::std::panic!("{} cannot be declared", #name) }
                }
            )*
        }
    }

    fn generate_export_test(&self, rust_ty: &Ident, generics: &Generics) -> TokenStream {
        let test_fn = format_ident!(
            "export_bindings_{}",
            rust_ty.to_string().to_lowercase().replace("r#", "")
        );
        let crate_rename = &self.crate_rename;
        let generic_params = generics
            .type_params()
            .map(|ty| match self.concrete.get(&ty.ident) {
                None => quote! { #crate_rename::Dummy },
                Some(ty) => quote! { #ty },
            });
        let ty = quote!(<#rust_ty<#(#generic_params),*> as #crate_rename::TS>);

        quote! {
            #[cfg(test)]
            #[test]
            fn #test_fn() {
                let cfg = #crate_rename::Config::from_env();
                #ty::export_all(&cfg)
                    .unwrap_or_else(|error| ::std::panic!("could not export the type: {error}"));
            }
        }
    }

    fn generate_generics_fn(&self, generics: &Generics) -> TokenStream {
        let crate_rename = &self.crate_rename;
        let generics = generics
            .type_params()
            .filter(|ty| !self.concrete.contains_key(&ty.ident))
            .map(|TypeParam { ident, .. }| {
                quote![
                    v.visit::<#ident>();
                    <#ident as #crate_rename::TS>::visit_generics(v);
                ]
            });
        quote! {
            fn visit_generics(v: &mut impl #crate_rename::TypeVisitor)
            where
                Self: 'static,
            {
                #(#generics)*
            }
        }
    }

    fn generate_name_fn(&self, generics: &Generics) -> TokenStream {
        let crate_rename = &self.crate_rename;
        let name = self.name_with_generics(generics);
        quote! {
            fn name(cfg: &#crate_rename::Config) -> ::std::string::String {
                #name
            }
        }
    }

    fn generate_inline_fn(&self) -> TokenStream {
        let inline = &self.inline;
        let crate_rename = &self.crate_rename;

        let inline_flattened = self.inline_flattened.clone().unwrap_or_else(|| {
            quote! {
                ::std::panic!("{} cannot be flattened", <Self as #crate_rename::TS>::name(cfg))
            }
        });

        let inline = match self.ts_enum {
            Some(Repr::Int) => quote! {
                let variants = #inline.replace(|x: char| !x.is_numeric() && x != ',', "");
                let mut variants = variants
                    .split(',')
                    .map(|x| x.parse().ok())
                    .peekable();

                if variants.peek().is_none() {
                    return "never".into()
                }

                let mut buffer = ::std::string::String::new();
                let mut latest = ::core::option::Option::None::<isize>;

                for variant in variants {
                    let value = variant.or(latest.map(|x| x + 1)).unwrap_or(0);
                    buffer.push_str(&::std::format!("{} | ", value));

                    latest = ::core::option::Option::Some(value)
                }

                buffer.trim_end_matches(['|', ' ']).into()
            },
            Some(Repr::Name) => quote! {
                let variants = #inline;
                let mut variants = variants
                    .split(',')
                    .map(|x| x.split_once(" = ").unwrap().1.to_string())
                    .peekable();

                if variants.peek().is_none() {
                    return "never".into()
                }

                let mut buffer = ::std::string::String::new();
                for variant in variants {
                    buffer.push_str(&variant);
                    buffer.push_str(" | ");
                }

                buffer.trim_end_matches(['|', ' ']).into()
            },
            None => quote!(#inline),
        };

        quote! {
            fn inline(cfg: &#crate_rename::Config) -> ::std::string::String {
                #inline
            }

            fn inline_flattened(cfg: &#crate_rename::Config) -> ::std::string::String {
                #inline_flattened
            }
        }
    }

    /// Generates the `decl()` and `decl_concrete()` methods.
    /// `decl_concrete()` is simple, and simply defers to `inline()`.
    /// For `decl()`, however, we need to change out the generic parameters of the type, replacing
    /// them with the dummy types generated by `generate_generic_types()`.
    fn generate_decl_fn(&mut self, rust_ty: &Ident, generics: &Generics) -> TokenStream {
        let crate_rename = &self.crate_rename;
        let name = &self.ts_name;

        if self.ts_enum.is_some() {
            let inline = &self.inline;
            return quote! {
                fn decl_concrete(cfg: &#crate_rename::Config) -> ::std::string::String {
                    ::std::format!("enum {} {{ {} }}", #name, #inline)
                }

                fn decl(cfg: &#crate_rename::Config) -> ::std::string::String {
                    ::std::format!("enum {} {{ {} }}", #name, #inline)
                }
            };
        }

        let generic_types = self.generate_generic_types(generics);
        let ts_generics = format_generics(
            &mut self.dependencies,
            crate_rename,
            generics,
            &self.concrete,
        );

        use GenericParam as G;
        // These are the generic parameters we'll be using.
        let generic_idents = generics.params.iter().filter_map(|p| match p {
            G::Lifetime(_) => None,
            G::Type(TypeParam { ident, .. }) => match self.concrete.get(ident) {
                // Since we named our dummy types the same as the generic parameters, we can just keep
                // the identifier of the generic parameter - its name is shadowed by the dummy struct.
                None => Some(quote!(#ident)),
                // If the type parameter is concrete, we use the type the user provided using
                // `#[ts(concrete)]`
                Some(concrete) => Some(quote!(#concrete)),
            },
            // We keep const parameters as they are, since there's no sensible default value we can
            // use instead. This might be something to change in the future.
            G::Const(ConstParam { ident, .. }) => Some(quote!(#ident)),
        });
        quote! {
            fn decl_concrete(cfg: &#crate_rename::Config) -> ::std::string::String {
                ::std::format!("type {} = {};", #name, <Self as #crate_rename::TS>::inline(cfg))
            }
            fn decl(cfg: &#crate_rename::Config) -> ::std::string::String {
                #generic_types
                let inline = <#rust_ty<#(#generic_idents,)*> as #crate_rename::TS>::inline(cfg);
                let generics = #ts_generics;
                ::std::format!("type {}{generics} = {inline};", #name)
            }
        }
    }
}

/// Pick the legacy, into-Rust or from-Rust code at run time. Most types need no choice, and each
/// copy costs the caller's build, so equal ones share an arm.
fn choose(
    krate: &Path,
    direction: &TokenStream,
    [legacy, into_rust, from_rust]: [TokenStream; 3],
) -> TokenStream {
    let [a, b, c] = [&legacy, &into_rust, &from_rust].map(ToString::to_string);
    let into = quote!(::core::option::Option::Some(#krate::Direction::IntoRust));
    let from = quote!(::core::option::Option::Some(#krate::Direction::FromRust));
    match (a == b, a == c, b == c) {
        (true, true, _) => legacy,
        (true, false, _) => quote!(match #direction { #from => { #from_rust } _ => { #legacy } }),
        (false, true, _) => quote!(match #direction { #into => { #into_rust } _ => { #legacy } }),
        (false, false, true) => {
            quote!(match #direction { ::core::option::Option::None => { #legacy } _ => { #into_rust } })
        }
        (false, false, false) => quote!(match #direction {
            ::core::option::Option::None => { #legacy }
            #into => { #into_rust }
            #from => { #from_rust }
        }),
    }
}

fn generate_assoc_type(
    rust_ty: &Ident,
    crate_rename: &Path,
    generics: &Generics,
    concrete: &HashMap<Ident, Type>,
) -> TokenStream {
    use GenericParam as G;

    let generics_params = generics.params.iter().map(|x| match x {
        G::Type(ty) => match concrete.get(&ty.ident) {
            None => quote! { #crate_rename::Dummy },
            Some(ty) => quote! { #ty },
        },
        G::Const(ConstParam { ident, .. }) => quote! { #ident },
        G::Lifetime(LifetimeParam { lifetime, .. }) => quote! { #lifetime },
    });

    quote! { type WithoutGenerics = #rust_ty<#(#generics_params),*>; }
}

// generate start of the `impl TS for #ty` block, up to (excluding) the open brace
fn generate_impl_block_header(
    crate_rename: &Path,
    ty: &Ident,
    generics: &Generics,
    bounds: Option<&[WherePredicate]>,
    dependencies: &Dependencies,
) -> TokenStream {
    use GenericParam as G;

    let params = generics.params.iter().map(|param| match param {
        G::Type(TypeParam {
            ident,
            colon_token,
            bounds,
            ..
        }) => quote!(#ident #colon_token #bounds),
        G::Lifetime(LifetimeParam {
            lifetime,
            colon_token,
            bounds,
            ..
        }) => quote!(#lifetime #colon_token #bounds),
        G::Const(ConstParam {
            const_token,
            ident,
            colon_token,
            ty,
            ..
        }) => quote!(#const_token #ident #colon_token #ty),
    });
    let type_args = generics.params.iter().map(|param| match param {
        G::Type(TypeParam { ident, .. }) | G::Const(ConstParam { ident, .. }) => quote!(#ident),
        G::Lifetime(LifetimeParam { lifetime, .. }) => quote!(#lifetime),
    });

    let where_bound = match bounds {
        Some(bounds) => quote! { where #(#bounds),* },
        None => {
            let bounds = generate_where_clause(crate_rename, generics, dependencies);
            quote! { #bounds }
        }
    };

    quote!(impl <#(#params),*> #crate_rename::TS for #ty <#(#type_args),*> #where_bound)
}

fn generate_where_clause(
    crate_rename: &Path,
    generics: &Generics,
    dependencies: &Dependencies,
) -> WhereClause {
    let used_types = {
        let is_type_param = |id: &Ident| generics.type_params().any(|p| &p.ident == id);

        let mut used_types = IndexSet::new();
        for ty in dependencies.used_types() {
            used_type_params(&mut used_types, ty, is_type_param);
        }
        used_types.into_iter()
    };

    let existing = generics.where_clause.iter().flat_map(|w| &w.predicates);
    parse_quote! {
        where #(#existing,)* #(#used_types: #crate_rename::TS),*
    }
}

// Extracts all type parameters which are used within the given type.
// Associated types of a type parameter are extracted as well.
// Note: This will not extract `I` from `I::Item`, but just `I::Item`!
fn used_type_params<'ty, 'out>(
    out: &'out mut IndexSet<&'ty Type>,
    ty: &'ty Type,
    is_type_param: impl Fn(&'ty Ident) -> bool + Copy + 'out,
) {
    use syn::{
        AngleBracketedGenericArguments as GenericArgs, GenericArgument as G, PathArguments as P,
    };

    match ty {
        Type::Array(TypeArray { elem, .. })
        | Type::Paren(TypeParen { elem, .. })
        | Type::Reference(TypeReference { elem, .. })
        | Type::Slice(TypeSlice { elem, .. }) => used_type_params(out, elem, is_type_param),
        Type::Tuple(TypeTuple { elems, .. }) => elems
            .iter()
            .for_each(|elem| used_type_params(out, elem, is_type_param)),
        Type::Path(TypePath {
            qself: None, path, ..
        }) => {
            let first = path.segments.first().unwrap();
            if is_type_param(&first.ident) {
                // The type is either a generic parameter (e.g `T`), or an associated type of that
                // generic parameter (e.g `I::Item`). Either way, we return it.
                out.insert(ty);
                return;
            }

            let last = path.segments.last().unwrap();
            if let P::AngleBracketed(GenericArgs { ref args, .. }) = last.arguments {
                for generic in args {
                    if let G::Type(ty) = generic {
                        used_type_params(out, ty, is_type_param);
                    }
                }
            }
        }
        Type::Path(TypePath {
            qself: Some(QSelf { ty, .. }),
            ..
        }) => {
            used_type_params(out, ty, is_type_param);
        }
        _ => (),
    }
}

/// Derives [TS](./trait.TS.html) for a struct or enum.
/// Please take a look at [TS](./trait.TS.html) for documentation.
#[proc_macro_derive(TS, attributes(ts))]
pub fn typescript(input: proc_macro::TokenStream) -> proc_macro::TokenStream {
    match entry(input) {
        Err(err) => err.to_compile_error(),
        Ok(result) => result,
    }
    .into()
}

/// Derives `WireValues` for a fieldless enum and adds `ALL`, every variant in declaration order.
#[proc_macro_derive(WireValues, attributes(ts))]
pub fn wire_values(input: proc_macro::TokenStream) -> proc_macro::TokenStream {
    syn::parse::<syn::ItemEnum>(input)
        .and_then(|item| values::wire_values(&item))
        .unwrap_or_else(|error| error.to_compile_error())
        .into()
}

/// Lets the caller write the methods of a trait in its own language. An exported function takes such
/// an object as `Arc<dyn Trait>`. See `native_boundary::calls`.
///
/// `#[implemented_by_caller(json = path)]` chooses the JSON library as it does for [`macro@export`].
#[proc_macro_attribute]
pub fn implemented_by_caller(
    options: proc_macro::TokenStream,
    input: proc_macro::TokenStream,
) -> proc_macro::TokenStream {
    syn::parse::<syn::ItemTrait>(input)
        .and_then(filled_in::settled)
        .and_then(|item| {
            by_caller::implemented_by_caller(filled_in::printed(options.into()), &item)
        })
        .unwrap_or_else(|error| error.to_compile_error())
        .into()
}

/// Declares a Java class that Rust calls. See `native_boundary::calls::java`.
#[cfg(feature = "java")]
#[proc_macro_attribute]
pub fn java_class(
    name: proc_macro::TokenStream,
    input: proc_macro::TokenStream,
) -> proc_macro::TokenStream {
    syn::parse::<syn::LitStr>(name)
        .and_then(|name| java_class::class(&name, &syn::parse(input)?))
        .unwrap_or_else(|error| error.to_compile_error())
        .into()
}

/// Lets JavaScript call every `pub fn` of a module. See `native_boundary::calls`.
///
/// `#[export(stateless)]` promises that no call depends on an earlier one. JavaScript may then
/// answer each call from another copy of the code, such as the WebAssembly build.
///
/// `#[export(json = path)]` reads and writes JSON with the `from_str` and `to_vec` at that path, which
/// can be a library such as `sonic_rs` or a module of your own. Without it that is `serde_json`.
///
/// `#[export(spawn = path)]` runs every `async fn` on the executor `path` starts futures on.
#[proc_macro_attribute]
pub fn export(
    options: proc_macro::TokenStream,
    input: proc_macro::TokenStream,
) -> proc_macro::TokenStream {
    syn::parse::<Item>(input)
        .and_then(|item| match item {
            Item::Mod(module) => Ok(module),
            other => Err(syn::Error::new_spanned(
                other,
                "Put `#[calls::export]` on a module, `pub mod search { pub fn find() {} }`. Each `pub fn` in it is exported",
            )),
        })
        .and_then(filled_in::settled)
        .and_then(|module| {
            // Only Cargo knows it. Another build tool gives none, and then the name of the module counts.
            let package = std::env::var("CARGO_PKG_NAME").unwrap_or_default();
            export::export(filled_in::printed(options.into()), module, &package)
        })
        .unwrap_or_else(|error| error.to_compile_error())
        .into()
}

fn entry(input: proc_macro::TokenStream) -> Result<TokenStream> {
    let input = syn::parse2::<Item>(filled_in::as_written(input.into()))?;
    let shape = Fingerprint::of_type(&input);
    #[cfg(feature = "described")]
    let described = input.clone();
    let ([legacy, into_rust, from_rust], ident, generics) = match input {
        Item::Struct(s) => {
            let shape = |direction| types::struct_def(&s, direction);
            let shapes = [
                shape(None)?,
                shape(Some(Direction::IntoRust))?,
                shape(Some(Direction::FromRust))?,
            ];
            (shapes, s.ident, s.generics)
        }
        Item::Enum(e) => {
            let shape = |direction| types::enum_def(&e, direction);
            let shapes = [
                shape(None)?,
                shape(Some(Direction::IntoRust))?,
                shape(Some(Direction::FromRust))?,
            ];
            (shapes, e.ident, e.generics)
        }
        _ => syn_err!(input.span(); "unsupported item"),
    };

    let joined = legacy.by_direction(into_rust, from_rust);
    #[cfg(not(feature = "described"))]
    let describe = None;
    #[cfg(feature = "described")]
    let describe = Some(tree::describe(
        &joined.crate_rename,
        &generics,
        &joined.concrete,
        |direction| match &described {
            Item::Struct(s) => tree::of_struct(s, direction),
            Item::Enum(e) => tree::of_enum(e, direction),
            _ => unreachable!("everything else was refused above"),
        },
    )?);
    Ok(joined.into_impl(ident, generics, shape, describe))
}
