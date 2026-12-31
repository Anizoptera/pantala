use std::collections::HashSet;

use proc_macro2::TokenStream;
use quote::{ToTokens, format_ident, quote};
use syn::{
    Attribute, FnArg, Ident, ImplItem, Item, ItemMod, Meta, MetaNameValue, Pat, ReceiverKind,
    Result, ReturnType, Signature, Token, Type, Visibility, ext::IdentExt, parse::Parser,
    parse_quote, punctuated::Punctuated,
};

use crate::{
    attr::Inflection,
    conditional,
    crossing::{
        CallerObject, Wire, check_count, check_signature, is_named, json_library, library_path,
        name_self, optional_value, others, owned, result_sides, shape, static_references,
        type_arguments, wire,
    },
    fingerprint::Fingerprint,
    utils::extract_docs,
};

pub(crate) fn method_name(function: &Ident) -> String {
    camel(function)
}

/// No language lets a name start with a digit, so `_2fa` keeps its `_`.
fn camel(name: &Ident) -> String {
    let name = Inflection::Camel.apply(&name.unraw().to_string());
    if name.starts_with(|first: char| first.is_ascii_digit()) {
        return format!("_{name}");
    }
    name
}

/// Rust allows parameter names that TypeScript refuses, or in the case of `this` takes for something
/// other than a parameter. Callers pass arguments by position, so the added `_` changes no call.
pub(crate) fn parameter_name(argument: &Ident) -> String {
    let name = camel(argument);
    match name.as_str() {
        "arguments" | "await" | "case" | "catch" | "class" | "debugger" | "default" | "delete"
        | "eval" | "export" | "extends" | "finally" | "function" | "implements" | "import"
        | "instanceof" | "interface" | "new" | "null" | "package" | "private" | "protected"
        | "public" | "switch" | "this" | "throw" | "try" | "typeof" | "var" | "void" | "with"
        | "yield" | "break" | "const" | "continue" | "do" | "else" | "enum" | "false" | "for"
        | "if" | "in" | "let" | "return" | "static" | "super" | "true" | "while" => name + "_",
        _ => name,
    }
}

/// A public function or method, in the order of its call number.
struct Exported<'a> {
    /// The type that owns the method.
    on: Option<&'a Ident>,
    attrs: &'a [Attribute],
    sig: Signature,
}

struct Argument {
    /// What only TypeScript calls it.
    name: Ident,
    /// What the generated code calls it. It keeps values of its own beside the arguments, so a
    /// function may take a `request` or a `reply` without meeting one of them.
    bound: Ident,
    /// What serde builds before the call.
    owned: Type,
    borrowed: bool,
    wire: Wire,
    optional: bool,
}

pub(crate) fn export(options: TokenStream, module: ItemMod, package: &str) -> Result<TokenStream> {
    let again = quote!(::native_boundary::calls::export(#options));
    if let Some(both) = conditional::split(&module, &again) {
        return Ok(both);
    }
    let none = quote!(::core::option::Option::None);
    let (mut stateless, mut withhold, mut spawn, mut limit) = (false, false, none.clone(), none);
    let (mut limited, mut library) = (None, None);
    for option in Punctuated::<Meta, Token![,]>::parse_terminated.parse2(options)? {
        match &option {
            Meta::Path(path) if path.is_ident("stateless") => stateless = true,
            Meta::Path(path) if path.is_ident("withhold") => withhold = true,
            Meta::NameValue(MetaNameValue { path, value, .. }) if path.is_ident("spawn") => {
                spawn = quote!(::core::option::Option::Some(#value));
            }
            Meta::NameValue(MetaNameValue { path, value, .. }) if path.is_ident("json") => {
                library = Some(library_path(value)?);
            }
            Meta::NameValue(MetaNameValue { path, value, .. }) if path.is_ident("limit") => {
                limited = Some(path.clone());
                limit = quote!(::core::option::Option::Some({
                    const LIMIT: ::core::primitive::u32 = #value;
                    ::core::assert!(LIMIT > 0, "With a limit of 0 no call could ever start");
                    LIMIT
                }));
            }
            _ => {
                syn_err_spanned!(option; "Write `stateless`, `withhold`, `limit = 64`, `json = a::module` or `spawn = a::function`");
            }
        }
    }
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
    let public = |vis: &Visibility| matches!(vis, Visibility::Public(_));
    let mut functions = Vec::new();
    let mut objects = Vec::new();
    for item in items {
        match item {
            Item::Fn(function) if public(&function.vis) => functions.push(Exported {
                on: None,
                attrs: &function.attrs,
                sig: function.sig.clone(),
            }),
            Item::Impl(block) if block.trait_.is_none() => {
                let on = match &*block.self_ty {
                    Type::Path(path) => path.path.get_ident(),
                    _ => None,
                };
                let Some(on) = on else {
                    for item in &block.items {
                        if let ImplItem::Fn(method) = item
                            && public(&method.vis)
                        {
                            syn_err_spanned!(&method.sig.ident; "The caller gets no method of this type, because only a plain struct of this module can be an object. Remove `pub`, or move the `impl` out of the module");
                        }
                    }
                    continue;
                };
                // Nothing to call, so JavaScript only holds it.
                if block.items.is_empty() && !objects.contains(&on) {
                    objects.push(on);
                }
                for item in &block.items {
                    if let ImplItem::Fn(method) = item
                        && public(&method.vis)
                    {
                        if stateless {
                            syn_err_spanned!(&method.sig.ident; "An object is state. Remove `stateless`, or export a function that takes everything it needs");
                        }
                        functions.push(Exported {
                            on: Some(on),
                            attrs: &method.attrs,
                            sig: name_self(&method.sig, on)?,
                        });
                        if !objects.contains(&on) {
                            objects.push(on);
                        }
                    }
                }
            }
            _ => {}
        }
    }
    let Some(first) = functions.first() else {
        syn_err_spanned!(ident; "Nothing to export. Mark at least one function `pub`");
    };
    // The largest call numbers are requests of the runtime.
    if functions.len() > 4000 {
        syn_err_spanned!(&first.sig.ident; "Split this module. One service holds up to 4000 functions");
    }
    if functions.iter().all(|function| function.on.is_some()) {
        syn_err_spanned!(&first.sig.ident; "JavaScript cannot get this object. Add a `pub fn` outside the `impl` that returns one");
    }

    if let Some(limited) = limited
        && functions
            .iter()
            .all(|function| function.sig.asyncness.is_none())
    {
        syn_err_spanned!(limited; "Remove `limit`. It counts running `pub async fn`s, and this module has none");
    }

    // Both go to every call that runs later.
    let spawn = quote!(#spawn, #withhold);
    let service = ident.unraw().to_string();
    let mut fingerprint = Fingerprint::new();
    let (mut arms, mut methods, mut reads) = (Vec::new(), Vec::new(), Vec::new());
    let mut in_registers = Vec::new();
    let mut names = HashSet::new();
    let mut types = Vec::new();
    for (number, function) in (0u32..).zip(&functions) {
        fingerprint.add(&function.on.to_token_stream().to_string());
        fingerprint.add_signature(&function.sig);
        let name = method_name(&function.sig.ident);
        if ["close", "then", "toJSON"].contains(&name.as_str())
            || function.on.is_none() && function.sig.ident == "serve_call"
            || !names.insert((function.on, name.clone()))
        {
            syn_err_spanned!(&function.sig.ident; "TypeScript cannot have this method: `{name}` is reserved or already taken here. Rename the function");
        }
        if stateless && let Some(kept) = keeps(&function.sig) {
            syn_err_spanned!(kept; "An object that Rust can keep is state. Remove `stateless`, or take a `calls::Callback`");
        }
        let (arm, method, registers) =
            one_call(&krate, number, function, &objects, &spawn, &mut types)?;
        in_registers.extend(registers.map(|call| (number, call)));
        arms.push(arm);
        methods.push(method);
        if let Some(item) = streamed(&function.sig.output) {
            if stateless {
                syn_err_spanned!(&function.sig.output; "An open stream is state. Remove `stateless`, or return a list");
            }
            let number = (functions.len() + reads.len()) as u32;
            let (arm, form) = read_stream(&krate, number, &name, &item, &spawn);
            arms.push(arm);
            reads.push(form);
        }
    }
    // Two services of one library can have the same signatures, so the name still counts. So does the
    // package: of two equal symbols the linker keeps one without a word.
    fingerprint.add(&service);
    fingerprint.add(package);
    // JavaScript reads the same 52 bits out of the symbol. Making a string of the whole symbol for
    // every call took an addon a tenth of a small one.
    let number = (fingerprint.0 & 0xf_ffff_ffff_ffff) as f64;
    let symbol = if withhold {
        format!("nb_{:016x}", fingerprint.0)
    } else {
        format!("nb_{service}_{:016x}", fingerprint.0)
    };
    let by_address = format!("{symbol}_by_address");
    // It stays while signatures change. So JavaScript can tell a module that this build leaves out
    // from one that was built from other source.
    let mut place = Fingerprint::new();
    place.add(&service);
    place.add(package);
    let marker = format!("nb_module_{:016x}", place.0);
    // Java finds a native method by the name of its class. This one needs no escapes. Each service has
    // a package of its own, because two Java modules cannot share one.
    let java_name = format!("{:016x}", fingerprint.0);
    let java = format!("Java_nativeboundary_s{java_name}_Entry");
    let in_registers = in_registers.into_iter().map(|(number, (arguments, body))| {
        let symbol = format!("{symbol}_{number}");
        quote!(const _: () = {
            // Not every function needs its port.
            #[allow(deprecated, unused_variables)]
            #[unsafe(export_name = #symbol)]
            extern "C" fn entry(
                port: ::core::primitive::f64,
                #(#arguments: ::core::primitive::f64),*
            ) -> ::core::primitive::f64 {
                #krate::calls::in_registers(port, #withhold, |port, reply| #body)
            }
        };)
    });
    let library = json_library(&krate, &format_ident!("__Json"), library.as_ref());
    let mut type_name = Inflection::Pascal.apply(&service);
    // `mod _2fa` loses its first sign on the way, and no language starts a name with a digit.
    if type_name.starts_with(|first: char| first.is_ascii_digit()) {
        type_name.insert(0, '_');
    }
    // A constant may not be called like a word of the language either.
    let constant = parameter_name(ident);
    let classes: Vec<_> = objects.iter().map(|o| o.unraw().to_string()).collect();
    let declared = objects.iter().zip(&classes).map(|(object, class)| {
        quote!(impl #krate::calls::Object for #object {
            const CLASS: &'static ::core::primitive::str = #class;
            const SERVICE: &'static ::core::primitive::str = #constant;
        })
    });
    let docs = docs(attrs);
    // The program that runs this test lists it, and so tells which files belong to the library.
    let test = format_ident!("export_service_{}", constant);

    Ok(quote! {
        #(#attrs)*
        #vis #mod_token #ident {
            #(#items)*

            #library

            /// Runs a call that a Node-API function received. Forward its arguments unchanged.
            /// `NaN` means its caller was generated from other source, so nothing ran.
            #[allow(dead_code)]
            pub fn serve_call(
                service: ::core::primitive::f64,
                call: ::core::primitive::u32,
                request: &[::core::primitive::u8],
                length: ::core::primitive::u32,
                reply: &mut [::core::primitive::u8],
            ) -> ::core::primitive::f64 {
                #krate::calls::carried(service == #number, call, request, length, reply, &__SERVED)
            }

            // The author deprecated it for others. This still has to serve it.
            #[allow(deprecated)]
            static __SERVED: #krate::calls::Served = #krate::calls::Served {
                dispatch: __dispatch,
                types: || #krate::calls::fingerprint(|v| {
                    #(#krate::types::TypeVisitor::visit::<#types>(v);)*
                }),
                withhold: #withhold,
            };

            #(#declared)*

            #[allow(deprecated)]
            fn __dispatch(
                port: ::core::option::Option<&::std::sync::Arc<#krate::calls::Port>>,
                call: ::core::primitive::u32,
                request: &[::core::primitive::u8],
                reply: &mut #krate::calls::Reply<'_>,
            ) -> ::core::result::Result<#krate::calls::Outcome, #krate::calls::Failure> {
                match call {
                    #(#arms)*
                    _ => #krate::calls::unknown_call(call),
                }
            }

            // No `allow(unsafe_code)`: a crate that forbids unsafe code would refuse the attribute, and the compiler
            // does not look for unsafe code in what a macro of another crate wrote.
            const _: () = {
                #[unsafe(export_name = #symbol)]
                unsafe extern "C" fn entry(
                    call: ::core::primitive::u32,
                    request: *const ::core::primitive::u8,
                    request_length: ::core::primitive::u32,
                    reply: *mut ::core::primitive::u8,
                    capacity: ::core::primitive::u32,
                ) -> ::core::primitive::f64 {
                    // SAFETY: only the generated service calls this symbol, with its own buffers.
                    unsafe {
                        #krate::calls::answer(call, request, request_length, reply, capacity, &__SERVED)
                    }
                }
            };

            const _: () = {
                #[unsafe(export_name = #marker)]
                extern "C" fn present() {}
            };

            #[cfg(not(target_family = "wasm"))]
            const _: () = {
                #[unsafe(export_name = #by_address)]
                unsafe extern "C" fn entry(
                    call: ::core::primitive::f64,
                    request: ::core::primitive::f64,
                    request_length: ::core::primitive::f64,
                    reply: ::core::primitive::f64,
                    capacity: ::core::primitive::f64,
                ) -> ::core::primitive::f64 {
                    // SAFETY: only the generated service calls this symbol, with its own buffers.
                    unsafe {
                        #krate::calls::answer_at(call, request, request_length, reply, capacity, &__SERVED)
                    }
                }
            };

            #(#in_registers)*

            #krate::__java_methods!(__SERVED, #java);

            #[cfg(test)]
            #[test]
            #[allow(non_snake_case)]
            fn #test() {
                #krate::calls::Service {
                    name: #constant,
                    module: ::core::module_path!(),
                    type_name: #type_name,
                    docs: #docs,
                    symbol: #symbol,
                    marker: #marker,
                    java: #java_name,
                    types: (__SERVED.types)(),
                    stateless: #stateless,
                    limit: #limit,
                    classes: ::std::vec![#(#classes),*],
                    methods: ::std::vec![#(#methods),*],
                    reads: ::std::vec![#(#reads),*],
                }
                .export(&#krate::types::Config::from_env())
                .unwrap_or_else(|error| ::std::panic!("could not export the service: {error}"));
            }
        }
    })
}

/// The argument that lets Rust keep an object of the caller after the call.
fn keeps(sig: &Signature) -> Option<&Type> {
    sig.inputs.iter().find_map(|input| match input {
        FnArg::Typed(input) => CallerObject::of(&input.ty).map(|_| &*input.ty),
        FnArg::Receiver(_) => None,
    })
}

/// What the stream holds that a function returns, also as the `Ok` side.
fn streamed(output: &ReturnType) -> Option<Type> {
    let ReturnType::Type(_, ty) = output else {
        return None;
    };
    let value = result_sides(ty).map_or_else(|| (**ty).clone(), |(value, _)| value);
    type_arguments(&value, "Stream").pop()
}

/// The match arm that reads the next values of a stream, and its form for TypeScript.
fn read_stream(
    krate: &TokenStream,
    number: u32,
    function: &str,
    item: &Type,
    spawn: &TokenStream,
) -> (TokenStream, String) {
    // An array of numbers crosses alone, as memory.
    let (most, returns, write) = match wire(item) {
        Wire::Array(element) => (
            quote!(1),
            element.to_string(),
            quote!({ reply.bytes(#krate::calls::memory(&values[0])); ::core::result::Result::Ok(()) }),
        ),
        _ => (
            quote!(::core::primitive::usize::MAX),
            "json".to_owned(),
            quote!({
                static HABIT: #krate::calls::Habit = #krate::calls::Habit::of_lists();
                reply.value::<__Json>(::core::option::Option::Some(&port), values, &HABIT)
            }),
        ),
    };
    let arm = quote!(#number => {
        let owner = #krate::calls::port(port)?;
        let [stream] = #krate::calls::singles(request)?;
        let stream = owner.object::<#krate::calls::Stream<#item>>(#krate::calls::single(stream)?)?;
        let port = ::core::clone::Clone::clone(owner);
        let id = owner.start(#spawn, ::core::option::Option::None, async move {
            let mut reply = #krate::calls::Reply::detached();
            let result = stream.read(&port, #most, &mut reply, |reply, values| #write).await;
            (result, reply)
        });
        reply.single(id)?;
        ::core::result::Result::Ok(#krate::calls::Outcome::Value)
    });
    let form = format!(
        "takes: [], returns: \"{returns}\", fails: true, on: \"{function}()\", later: true, unlimited: true"
    );
    (arm, form)
}

/// The names of the arguments that come in registers, and what runs the function with them.
type RegisterCall = (Vec<Ident>, TokenStream);

/// The match arm that runs a function and its description for TypeScript. If all it takes and returns
/// fits in registers, that call too.
fn one_call(
    krate: &TokenStream,
    number: u32,
    function: &Exported<'_>,
    objects: &[&Ident],
    spawn: &TokenStream,
    types: &mut Vec<Type>,
) -> Result<(TokenStream, TokenStream, Option<RegisterCall>)> {
    let sig = &function.sig;
    let is_object = |ty: &Type| {
        objects
            .iter()
            .any(|object| is_named(ty, &object.to_string()))
    };
    if let Some(generic) = sig.generics.params.first() {
        syn_err_spanned!(generic; "JavaScript cannot choose a type or lifetime parameter. Export a function with concrete types");
    }
    check_signature(sig)?;
    let mut arguments = Vec::new();
    // Where the function wants to hear that it was cancelled. JavaScript does not see this argument.
    let mut cancellation = None;
    for input in &sig.inputs {
        let input = match (input, function.on) {
            (FnArg::Typed(input), _) => input,
            (FnArg::Receiver(receiver), Some(on))
                if matches!(&receiver.kind, ReceiverKind::Reference(_, _, None)) =>
            {
                arguments.push(Argument {
                    name: format_ident!("this"),
                    bound: format_ident!("argument_0"),
                    wire: Wire::Object,
                    optional: false,
                    owned: parse_quote!(#on),
                    borrowed: true,
                });
                continue;
            }
            (FnArg::Receiver(receiver), _) => {
                syn_err_spanned!(receiver; "Take `&self`. Several calls can use one object at once, so keep what changes in a `Mutex`. To keep the object itself, write a function that takes it as `calls::Held<..>`");
            }
        };
        let Pat::Ident(name) = &*input.pat else {
            syn_err_spanned!(&input.pat; "Give this argument a plain name. TypeScript callers see it");
        };
        let (mut owned, borrowed) = owned(&input.ty);
        if matches!(owned, Type::TraitObject(_) | Type::ImplTrait(_)) {
            syn_err_spanned!(&input.ty; "Take a `calls::Callback` for a function. For an object take `Arc<dyn Trait>`, and put `#[calls::implemented_by_caller]` on the trait");
        }
        if let (Type::Reference(reference), Wire::Array(element)) = (&*input.ty, wire(&owned))
            && !matches!(&*reference.elem, Type::Slice(_))
        {
            syn_err_spanned!(&input.ty; "Take a slice, `&[{element}]`. It can read the memory of the JavaScript array without a copy");
        }
        if is_named(&owned, "Cancellation") {
            if borrowed || sig.asyncness.is_none() || cancellation.is_some() {
                syn_err_spanned!(&input.ty; "Take one `Cancellation` by value, in an `async fn`. An ordinary function has returned before anyone could cancel it");
            }
            cancellation = Some(arguments.len());
            continue;
        }
        let from_caller = CallerObject::of(&owned).map(Box::new);
        if let Some(object) = &from_caller {
            if borrowed {
                syn_err_spanned!(&input.ty; "Take it by value. Rust owns its hold on the object of the caller");
            }
            owned = object.read_as(krate);
        }
        let inner = optional_value(&owned);
        let optional_object = match &inner {
            Some(Type::Reference(reference)) if is_object(&reference.elem) => {
                let object = &reference.elem;
                owned = parse_quote!(::core::option::Option<#object>);
                true
            }
            _ => false,
        };
        if !optional_object && !borrowed && is_object(inner.as_ref().unwrap_or(&owned)) {
            syn_err_spanned!(&input.ty; "Take a reference. JavaScript still holds the object");
        }
        arguments.push(Argument {
            name: name.ident.clone(),
            bound: format_ident!("argument_{}", arguments.len()),
            wire: match wire(&owned) {
                _ if from_caller.is_some() => from_caller.map_or(Wire::Json, Wire::CallerObject),
                _ if optional_object || is_object(&owned) => Wire::Object,
                _ if is_named(&owned, "Callback") => Wire::Function,
                Wire::Text if others(sig) => Wire::Json,
                Wire::Nothing => Wire::Json,
                wire => wire,
            },
            optional: false,
            owned,
            borrowed,
        });
    }
    if let (Some(_), None) = (function.on, sig.receiver()) {
        syn_err_spanned!(&sig.ident; "Move this function out of the `impl`, or remove `pub`. JavaScript reaches a type only through its objects");
    }
    // Without JSON a small call takes a third of the time. Beside other kinds the text exists anyway.
    let singles = arguments.iter().enumerate().all(|(index, argument)| {
        matches!(argument.wire, Wire::Single(_)) || index == 0 && function.on.is_some()
    });
    if !singles {
        let beside = |argument: &&Argument| !matches!(argument.wire, Wire::Array(_));
        check_count(sig, arguments.iter().filter(beside).count())?;
        for argument in &mut arguments {
            if matches!(argument.wire, Wire::Single(_)) {
                argument.wire = Wire::Json;
            }
        }
    }
    // TypeScript allows an omitted argument only when every later one can be omitted too.
    for argument in arguments.iter_mut().rev() {
        argument.optional = is_named(&argument.owned, "Option");
        if !argument.optional {
            break;
        }
    }

    let (capture, decode, mut passed) = inputs(krate, &arguments, singles, sig.asyncness.is_some());
    let mut told = quote!(::core::option::Option::None);
    if let Some(position) = cancellation {
        passed.insert(position, quote!(cancellation));
        told = quote!(::core::option::Option::Some(::core::clone::Clone::clone(
            &cancellation
        )));
    }
    let create =
        cancellation.map(|_| quote!(let cancellation = <#krate::calls::Cancellation as ::core::default::Default>::default();));
    let ident = &sig.ident;
    // A bare name would find a value of the generated code first, such as `request`.
    let path = function
        .on
        .map_or_else(|| quote!(self::), |on| quote!(#on::));
    let wait = sig.asyncness.map(|_| quote!(.await));
    let unit: Type = parse_quote!(());
    let returned = match &sig.output {
        ReturnType::Default => unit,
        ReturnType::Type(_, ty) => (**ty).clone(),
    };
    let call = quote!(#path #ident(#(#passed),*) #wait);
    let answers = |ty: &Type| match type_arguments(ty, "Option").as_slice() {
        [inner] if is_object(inner) => Wire::Object,
        _ if is_object(ty) => Wire::Object,
        _ => match type_arguments(ty, "Stream").pop() {
            Some(item) => Wire::Stream(Box::new(item)),
            None => wire(ty),
        },
    };
    let (run, value, error) = match result_sides(&returned) {
        None => {
            let answer = answers(&returned);
            let write = write(krate, &answer, is_object(&returned), wait.is_some());
            (
                quote!({ let value = #call; #write #krate::calls::Outcome::Value }),
                returned,
                None,
            )
        }
        Some((value, error)) => {
            let write_value = write(krate, &answers(&value), is_object(&value), wait.is_some());
            (
                // End the match before an encoder can suspend. The error
                // type need not be Send even when the producer future is.
                quote!({
                    let value = match #call {
                        ::core::result::Result::Ok(value) => value,
                        ::core::result::Result::Err(error) => {
                            reply.json::<__Json>(port, &error)?;
                            return ::core::result::Result::Ok(#krate::calls::Outcome::Error);
                        }
                    };
                    #write_value
                    #krate::calls::Outcome::Value
                }),
                value,
                Some(error),
            )
        }
    };
    let arm = if sig.asyncness.is_some() {
        quote!({
            let owner = #krate::calls::port(port)?;
            let port = ::core::clone::Clone::clone(owner);
            let request = #capture;
            #create
            let id = owner.start(#spawn, #told, async move {
                let mut answer = #krate::calls::Reply::detached();
                let result = async {
                    let (port, reply) = (::core::option::Option::Some(&port), &mut answer);
                    #decode
                    ::core::result::Result::Ok(#run)
                }
                .await;
                (result, answer)
            });
            reply.single(id)?;
            ::core::result::Result::Ok(#krate::calls::Outcome::Value)
        })
    } else {
        quote!({ #decode ::core::result::Result::Ok(#run) })
    };
    // Each in a function of its own. Without optimization the locals of all of them stand on the
    // stack together, and a service of many functions leaves too little to run Java.
    let arm = quote!(#number => (|| #arm)(),);

    let returns = match answers(&value) {
        Wire::Object => "object".to_owned(),
        Wire::Stream(_) => "stream".to_owned(),
        Wire::Nothing => "nothing".to_owned(),
        Wire::Text => "text".to_owned(),
        Wire::Array(element) => element.to_string(),
        Wire::Single(kind) => kind.to_owned(),
        Wire::Function | Wire::CallerObject(_) | Wire::List | Wire::Json => "json".to_owned(),
    };
    let takes: Vec<_> = arguments
        .iter()
        // The caller never passes the object itself.
        .skip(usize::from(function.on.is_some()))
        .map(|argument| match &argument.wire {
            Wire::Array(element) => format!("\"{element}\""),
            Wire::Single(kind) => format!("\"{kind}\""),
            // Only a lone string crosses without quotes around it.
            Wire::Text => "\"text\"".to_owned(),
            Wire::Function => "\"function\"".to_owned(),
            Wire::CallerObject(_) => "\"interface\"".to_owned(),
            _ => "\"json\"".to_owned(),
        })
        .collect();
    let mut form = format!(
        "takes: [{}], returns: \"{returns}\", fails: {}",
        takes.join(", "),
        error.is_some()
    );
    if let Some(on) = function.on {
        form.push_str(&format!(", on: \"{on}\""));
    }
    if matches!(answers(&value), Wire::Object) {
        let object = type_arguments(&value, "Option")
            .pop()
            .unwrap_or(value.clone());
        form.push_str(&format!(", object: \"{}\"", object.to_token_stream()));
    }
    if matches!(answers(&value), Wire::Stream(_)) {
        form.push_str(&format!(", object: \"{}()\"", method_name(ident)));
    }
    if sig.asyncness.is_some() {
        form.push_str(", later: true");
    }
    if cancellation.is_some() {
        form.push_str(", endsItself: true");
    }
    let name = method_name(ident);
    let docs = docs(function.attrs);
    let on = match function.on {
        None => quote!(::core::option::Option::None),
        Some(on) => {
            let on = on.unraw().to_string();
            quote!(::core::option::Option::Some(#on))
        }
    };
    let later = sig.asyncness.is_some();
    let received = arguments.iter().skip(usize::from(function.on.is_some()));
    let described: Vec<_> = received
        .map(|argument| {
            let name = parameter_name(&argument.name);
            let shape = shape(krate, &argument.owned, &argument.wire, types);
            let optional = argument.optional;
            quote!((#name, #shape, #optional))
        })
        .collect();
    let letter = match answers(&value) {
        Wire::Object => 'o',
        Wire::Stream(_) => 's',
        Wire::Nothing => '0',
        Wire::Text => 't',
        Wire::Array(_) => 'a',
        Wire::Single(_) => 'n',
        Wire::Function | Wire::CallerObject(_) | Wire::List | Wire::Json => 'j',
    };
    let value = shape(krate, &static_references(&value), &answers(&value), types);
    let error = match error {
        None => quote!(::core::option::Option::None),
        Some(error) => {
            let shape = shape(krate, &static_references(&error), &Wire::Json, types);
            quote!(::core::option::Option::Some(#shape))
        }
    };
    let letters: String = (arguments.iter().enumerate())
        .map(|(index, argument)| match argument.wire {
            _ if index == 0 && function.on.is_some() => 'o',
            Wire::Array(_) => 'a',
            Wire::Single(_) => 'n',
            Wire::Text => 't',
            Wire::Function | Wire::CallerObject(_) => 'f',
            _ => 'j',
        })
        .collect();
    let ends_itself = cancellation.is_some();
    let method = quote!(#krate::calls::Method {
        name: #name,
        on: #on,
        later: #later,
        docs: #docs,
        arguments: const { &[#(#described),*] },
        value: #value,
        error: #error,
        form: #form,
        takes: #letters,
        returns: #letter,
        ends_itself: #ends_itself,
    });
    // `inRegisters` in calls-registers.ts makes the same choice from the form.
    let registers = (singles && !later && matches!(letter, 'n' | '0')).then(|| {
        let read = read_singles(krate, &arguments);
        let names = arguments.iter().map(|argument| argument.bound.clone());
        let body = quote!({ #read ::core::result::Result::Ok(#run) });
        (names.collect(), body)
    });
    Ok((arm, method, registers))
}

fn inputs(
    krate: &TokenStream,
    arguments: &[Argument],
    singles: bool,
    later: bool,
) -> (TokenStream, TokenStream, Vec<TokenStream>) {
    // A delayed call must own the input before returning to JS. For a
    // single owned buffer the snapshot can be the producer's argument.
    // Keep decode errors in the future so cancellation and refusal still
    // follow the same path as other delayed calls.
    let bytes = quote!(request.to_vec());
    if later
        && let [only] = arguments
        && !only.borrowed
    {
        match &only.wire {
            Wire::Array(element) => {
                let capture =
                    quote!(#krate::calls::numbers::<#element>(request).map(|v| v.into_owned()));
                return (capture, quote!(), vec![quote!(request?)]);
            }
            Wire::Text => {
                return (
                    bytes,
                    quote!(),
                    vec![quote!(#krate::calls::owned_text(request)?)],
                );
            }
            _ => {}
        }
    }
    let passed = arguments
        .iter()
        .map(|argument| {
            let name = &argument.bound;
            match (argument.borrowed, &argument.wire, arguments.len()) {
                // This already borrows from the request.
                (true, Wire::Text, 1) => quote!(#name),
                (true, ..) => quote!(&#name),
                (false, Wire::Object, _) => quote!(#name.as_deref()),
                (false, Wire::CallerObject(object), _) => object.passed(name),
                (false, Wire::Array(_), _) => quote!(#name.into_owned()),
                (false, Wire::Text, 1) => quote!(::std::borrow::ToOwned::to_owned(#name)),
                (false, ..) => quote!(#name),
            }
        })
        .collect();
    let decode = decode(krate, arguments, singles);
    let borrow = later.then(|| quote!(let request = &*request;));
    (bytes, quote!(#borrow #decode), passed)
}

/// Turn each argument from the `f64` it crossed as into what the function takes.
fn read_singles(krate: &TokenStream, arguments: &[Argument]) -> TokenStream {
    let read = arguments.iter().map(|argument| {
        let (name, ty) = (&argument.bound, &argument.owned);
        if matches!(argument.wire, Wire::Object) {
            return quote!(let #name = #krate::calls::port(port)?.object::<#ty>(#krate::calls::single(#name)?)?;);
        }
        quote!(let #name: #ty = #krate::calls::single(#name)?;)
    });
    quote!(#(#read)*)
}

/// The statements that bind every argument.
fn decode(krate: &TokenStream, arguments: &[Argument], singles: bool) -> TokenStream {
    if singles && !arguments.is_empty() {
        let names = arguments.iter().map(|argument| &argument.bound);
        let read = read_singles(krate, arguments);
        return quote!(let [#(#names),*] = #krate::calls::singles(request)?; #read);
    }
    if let [only] = arguments {
        let name = &only.bound;
        match &only.wire {
            Wire::Text => return quote!(let #name = #krate::calls::text(request)?;),
            Wire::Array(element) => {
                return quote!(let #name = #krate::calls::numbers::<#element>(request)?;);
            }
            _ => {}
        }
    }
    let (arrays, elements): (Vec<_>, Vec<_>) = arguments
        .iter()
        .filter_map(|argument| match &argument.wire {
            Wire::Array(element) => Some((&argument.bound, element)),
            _ => None,
        })
        .unzip();
    let json: Vec<_> = arguments
        .iter()
        .filter(|argument| !matches!(argument.wire, Wire::Array(_)))
        .collect();
    let split = (!arrays.is_empty()).then(|| {
        quote! {
            let (request, [#(#arrays),*]) = #krate::calls::split_arrays(request)?;
            #(let #arrays = #krate::calls::numbers::<#elements>(#arrays)?;)*
        }
    });
    let number: Type = parse_quote!(::core::primitive::u32);
    let maybe_number: Type = parse_quote!(::core::option::Option<#number>);
    let (names, types) = (
        json.iter().map(|argument| {
            let name = &argument.bound;
            match argument.wire {
                Wire::Function => quote!(#krate::calls::CallbackWith(#name, _)),
                _ => quote!(#name),
            }
        }),
        json.iter().map(|argument| {
            let owned = &argument.owned;
            match argument.wire {
                Wire::Object if optional_value(owned).is_some() => quote!(#maybe_number),
                Wire::Object => quote!(#number),
                Wire::Function => quote!(#krate::calls::CallbackWith<__Json, #owned>),
                _ => quote!(#owned),
            }
        }),
    );
    let find = json
        .iter()
        .filter(|argument| matches!(argument.wire, Wire::Object))
        .map(
            |Argument {
                 bound: name, owned, ..
             }| match optional_value(owned) {
                Some(object) => quote! {
                    let #name = match #name {
                        ::core::option::Option::Some(id) => ::core::option::Option::Some(
                            #krate::calls::port(port)?.object::<#object>(id)?
                        ),
                        ::core::option::Option::None => ::core::option::Option::None,
                    };
                },
                None => quote!(let #name = #krate::calls::port(port)?.object::<#owned>(#name)?;),
            },
        );
    let read = (!json.is_empty()).then(
        || quote!(let (#(#names,)*): (#(#types,)*) = #krate::calls::arguments::<__Json, _>(port, request)?;),
    );
    quote!(#split #read #(#find)*)
}

fn write(krate: &TokenStream, wire: &Wire, always: bool, later: bool) -> TokenStream {
    match wire {
        Wire::Stream(_) => write(krate, &Wire::Object, true, later),
        Wire::Object if always => {
            quote!(let id = reply.keep(port, value)?; reply.single(id)?;)
        }
        // No object has the number zero.
        Wire::Object => quote! {
            let id = match value {
                ::core::option::Option::Some(object) => reply.keep(port, object)?,
                ::core::option::Option::None => 0,
            };
            reply.single(id)?;
        },
        Wire::Function | Wire::CallerObject(_) => quote!(reply.json::<__Json>(port, &value)?;),
        Wire::Nothing => quote!(let () = value;),
        Wire::Single(_) => quote!(reply.single(value)?;),
        Wire::Text => quote!(reply.bytes(value.as_bytes());),
        Wire::Array(_) => quote!(reply.bytes(#krate::calls::memory(&value));),
        Wire::List => {
            let direct = quote!(reply.value::<__Json>(port, &value, &HABIT)?;);
            let send = if later {
                quote! {
                    #[cfg(target_family = "wasm")]
                    {
                        use #krate::calls::list::WriteList as _;
                        // Drop a thread-local result before awaiting its already written reply.
                        let writing = #krate::calls::list::List(value).write_list::<__Json>(reply, port, &HABIT);
                        writing.await?;
                    }
                    #[cfg(not(target_family = "wasm"))]
                    #direct
                }
            } else {
                direct
            };
            quote!({
                static HABIT: #krate::calls::Habit = #krate::calls::Habit::of_lists();
                #send
            })
        }
        Wire::Json => quote!({
            static HABIT: #krate::calls::Habit = #krate::calls::Habit::of_values();
            reply.value::<__Json>(port, &value, &HABIT)?;
        }),
    }
}

/// Each language has its own way to break out of a comment, so its printer gets the plain lines.
pub(crate) fn docs(attrs: &[Attribute]) -> TokenStream {
    let docs = extract_docs(attrs);
    quote!(&[#(#docs),*])
}

#[cfg(test)]
mod tests {
    use quote::quote;

    /// Everything that names the service: the symbol, the number an addon compares and the Java class.
    fn names(package: &str) -> Vec<String> {
        let module = syn::parse_quote!(
            pub mod birds {
                pub fn count(n: u32) -> u32 {
                    n + 1
                }
            }
        );
        let written = super::export(quote!(), module, package)
            .unwrap()
            .to_string();
        let after = |start: &str| {
            let rest = written.split_once(start).unwrap().1.trim_start();
            rest[..rest.find([']', ',', ')']).unwrap()].to_owned()
        };
        vec![
            after("export_name ="),
            after("carried (service =="),
            after("__SERVED ,"),
        ]
    }

    #[test]
    fn the_same_module_of_two_packages_is_two_services() {
        // The linker keeps one of two equal symbols without a word, and the calls for the other then
        // run the wrong function.
        let (ours, theirs) = (names("ours"), names("theirs"));
        assert_eq!(ours, names("ours"));
        for (ours, theirs) in ours.iter().zip(&theirs) {
            assert_ne!(ours, theirs);
        }
    }

    fn refusal(function: &str) -> Option<String> {
        let module = syn::parse_str(&format!("pub mod birds {{ {function} }}")).unwrap();
        let exported = super::export(quote!(), module, "ours");
        let method: syn::TraitItemFn = syn::parse_str(
            &function
                .replace("pub fn asked(", "fn asked(&self, ")
                .replace("-> ", "-> Result<")
                .replace(" { todo!() }", ", CallbackFailed>;"),
        )
        .unwrap();
        let caller = syn::parse_quote!(
            trait Birds {
                #method
            }
        );
        let asked = crate::by_caller::implemented_by_caller(quote!(), &caller);
        let told = |result: syn::Result<_>| result.err().map(|error| error.to_string());
        let (exported, asked) = (told(exported), told(asked));
        assert_eq!(exported, asked, "{function}");
        exported
    }

    #[test]
    fn two_kinds_of_nothing_are_refused_because_one_null_carries_both() {
        for nested in [
            "pub fn asked(which: u8) -> Option<Option<String>> { todo!() }",
            "pub fn asked(which: Vec<std::option::Option<(Option<u8>)>>) -> u8 { todo!() }",
            "pub fn asked(which: &[(u8, Option<&Option<u8>>)]) -> u8 { todo!() }",
            "pub fn asked(which: [Option<Box<Option<u8>>>; 2]) -> u8 { todo!() }",
            "pub fn asked(which: bool) -> Option<()> { todo!() }",
        ] {
            let told = refusal(nested).unwrap_or_else(|| panic!("{nested} was taken"));
            assert!(told.contains("arrive as `null`"), "{told}");
        }
        for clear in [
            "pub fn asked(which: Option<Vec<Option<u8>>>) -> Option<(Option<u8>,)> { todo!() }",
            "pub fn asked(which: u8) -> Option<Result<(), ()>> { todo!() }",
        ] {
            assert_eq!(refusal(clear), None);
        }
    }

    #[test]
    fn a_signature_that_cannot_be_written_out_names_the_way_out() {
        let many = |count: usize, ty: &str| {
            let list: Vec<_> = (0..count).map(|n| format!("a{n}: {ty}")).collect();
            format!("pub fn asked({}) -> u8 {{ todo!() }}", list.join(", "))
        };
        assert_eq!(refusal(&many(16, "String")), None);
        assert!(refusal(&many(17, "String")).unwrap().contains("a record"));
        let chosen = "pub fn asked(#[cfg(unix)] a: u8, b: u8) -> u8 { todo!() }";
        assert!(refusal(chosen).unwrap().contains("whole function"));
    }
}
