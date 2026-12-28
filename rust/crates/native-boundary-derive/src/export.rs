use std::collections::HashSet;

use proc_macro2::{Group, TokenStream, TokenTree};
use quote::{ToTokens, format_ident, quote};
use syn::{
    Attribute, FnArg, GenericArgument, Ident, ImplItem, Item, ItemMod, Meta, MetaNameValue, Pat,
    PathArguments, ReceiverKind, Result, ReturnType, Signature, Token, Type, Visibility,
    ext::IdentExt, parse::Parser, parse_quote, punctuated::Punctuated,
};

use crate::{attr::Inflection, fingerprint::Fingerprint, utils::extract_docs};

/// Raise this when the meaning of the bytes or of a generated table changes, together with the same
/// number in `calls-wire.ts` and `Library.java`. Fingerprints alone cannot protect a caller here: this
/// crate writes both the library and the table, so they agree even beside an older npm package or jar.
/// The library therefore says its number when it is opened, and the runtime expects its own.
const PROTOCOL: u32 = 11;

fn method_name(function: &Ident) -> String {
    Inflection::Camel.apply(&function.unraw().to_string())
}

/// Rust allows parameter names that TypeScript refuses, or in the case of `this` takes for something
/// other than a parameter. Callers pass arguments by position, so the added `_` changes no call.
fn parameter_name(argument: &Ident) -> String {
    let name = Inflection::Camel.apply(&argument.unraw().to_string());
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

/// How one value crosses. The generated TypeScript and Rust both follow this choice, which rests on
/// the spelling alone. An alias of `Vec<u8>` therefore crosses as JSON on both sides.
enum Wire {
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

pub(crate) fn export(options: TokenStream, module: ItemMod) -> Result<TokenStream> {
    let none = quote!(::core::option::Option::None);
    let (mut stateless, mut withhold, mut spawn, mut limit) = (false, false, none.clone(), none);
    let mut limited = None;
    for option in Punctuated::<Meta, Token![,]>::parse_terminated.parse2(options)? {
        match &option {
            Meta::Path(path) if path.is_ident("stateless") => stateless = true,
            Meta::Path(path) if path.is_ident("withhold") => withhold = true,
            Meta::NameValue(MetaNameValue { path, value, .. }) if path.is_ident("spawn") => {
                spawn = quote!(::core::option::Option::Some(#value));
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
                syn_err_spanned!(option; "Write `stateless`, `withhold`, `limit = 64` or `spawn = a::function`");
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
                let Type::Path(path) = &*block.self_ty else {
                    continue;
                };
                let Some(on) = path.path.get_ident() else {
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
    fingerprint.add(&PROTOCOL.to_string());
    let (mut arms, mut methods, mut reads) = (Vec::new(), Vec::new(), Vec::new());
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
        let (arm, method) = one_call(&krate, number, function, &objects, &spawn, &mut types)?;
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
    // Two services of one library can have the same signatures, so the name still counts.
    fingerprint.add(&service);
    // JavaScript reads the same 52 bits out of the symbol. Making a string of the whole symbol for
    // every call took an addon a tenth of a small one.
    let number = (fingerprint.0 & 0xf_ffff_ffff_ffff) as f64;
    let symbol = if withhold {
        format!("nb_{:016x}", fingerprint.0)
    } else {
        format!("nb_{service}_{:016x}", fingerprint.0)
    };
    // Java finds a native method by the name of its class. This one needs no escapes. Each service has
    // a package of its own, because two Java modules cannot share one.
    let java_name = format!("{:016x}", fingerprint.0);
    let java = format!("Java_nativeboundary_s{java_name}_Entry");
    let type_name = Inflection::Pascal.apply(&service);
    let constant = Inflection::Camel.apply(&service);
    let classes: Vec<_> = objects.iter().map(ToString::to_string).collect();
    let declared = objects.iter().zip(&classes).map(|(object, class)| {
        quote!(impl #krate::calls::Object for #object {
            const CLASS: &'static ::core::primitive::str = #class;
            const SERVICE: &'static ::core::primitive::str = #constant;
        })
    });
    let docs = docs(&krate, attrs);
    let test = format_ident!("export_service_{}", service);

    Ok(quote! {
        #(#attrs)*
        #vis #mod_token #ident {
            #(#items)*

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

            static __SERVED: #krate::calls::Served = #krate::calls::Served {
                dispatch: __dispatch,
                protocol: #PROTOCOL,
                types: || #krate::calls::fingerprint(|v| {
                    #(#krate::types::TypeVisitor::visit::<#types>(v);)*
                }),
                withhold: #withhold,
            };

            #(#declared)*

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
                    // SAFETY: only the generated service calls this symbol, with its own buffers.
                    unsafe {
                        #krate::calls::answer(call, request, request_length, reply, capacity, &__SERVED)
                    }
                }
            };

            #krate::__java_methods!(__SERVED, #java);

            #[cfg(test)]
            #[test]
            fn #test() {
                #krate::calls::Service {
                    name: #constant,
                    type_name: #type_name,
                    docs: #docs,
                    symbol: #symbol,
                    java: #java_name,
                    types: (__SERVED.types)(),
                    stateless: #stateless,
                    limit: #limit,
                    classes: ::std::vec![#(#classes),*],
                    methods: ::std::vec![#(#methods),*],
                    reads: ::std::vec![#(#reads),*],
                }
                .export(&#krate::types::Config::from_env())
                .expect("could not export the service");
            }
        }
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
                reply.value(::core::option::Option::Some(&port), values, &HABIT)
            }),
        ),
    };
    let arm = quote!(#number => {
        let owner = #krate::calls::port(port)?;
        let [stream] = #krate::calls::singles(request)?;
        let stream = owner.object::<#krate::calls::Stream<#item>>(#krate::calls::single(stream)?)?;
        let port = owner.clone();
        let id = owner.start(#spawn, ::core::option::Option::None, async move {
            let mut reply = #krate::calls::Reply::detached();
            let result = stream.read(#most, &mut reply, |reply, values| #write).await;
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

/// The match arm that runs a function, and its description for TypeScript.
fn one_call(
    krate: &TokenStream,
    number: u32,
    function: &Exported<'_>,
    objects: &[&Ident],
    spawn: &TokenStream,
    types: &mut Vec<Type>,
) -> Result<(TokenStream, TokenStream)> {
    let sig = &function.sig;
    let is_object = |ty: &Type| {
        objects
            .iter()
            .any(|object| is_named(ty, &object.to_string()))
    };
    if let Some(generic) = sig.generics.params.first() {
        syn_err_spanned!(generic; "JavaScript cannot choose a type or lifetime parameter. Export a function with concrete types");
    }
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
                syn_err_spanned!(receiver; "Take `&self`. Several calls can use one object at once, so keep what changes in a `Mutex`");
            }
        };
        let Pat::Ident(name) = &*input.pat else {
            syn_err_spanned!(&input.pat; "Give this argument a plain name. TypeScript callers see it");
        };
        let (mut owned, borrowed) = owned(&input.ty);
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
        told = quote!(::core::option::Option::Some(cancellation.clone()));
    }
    let create =
        cancellation.map(|_| quote!(let cancellation = #krate::calls::Cancellation::default();));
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
                            reply.json(port, &error)?;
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
        quote!(#number => {
            let owner = #krate::calls::port(port)?;
            let port = owner.clone();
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
        quote!(#number => { #decode ::core::result::Result::Ok(#run) })
    };

    let returns = match answers(&value) {
        Wire::Object => "object".to_owned(),
        Wire::Stream(_) => "stream".to_owned(),
        Wire::Nothing => "nothing".to_owned(),
        Wire::Text => "text".to_owned(),
        Wire::Array(element) => element.to_string(),
        Wire::Single(kind) => kind.to_owned(),
        Wire::Function | Wire::List | Wire::Json => "json".to_owned(),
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
    let docs = docs(krate, function.attrs);
    let on = match function.on {
        None => quote!(::core::option::Option::None),
        Some(on) => {
            let on = on.to_string();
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
        Wire::Function | Wire::List | Wire::Json => 'j',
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
            Wire::Function => 'f',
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
    Ok((arm, method))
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
                (false, Wire::Array(_), _) => quote!(#name.into_owned()),
                (false, Wire::Text, 1) => quote!(#name.to_owned()),
                (false, ..) => quote!(#name),
            }
        })
        .collect();
    let decode = decode(krate, arguments, singles);
    let borrow = later.then(|| quote!(let request = &*request;));
    (bytes, quote!(#borrow #decode), passed)
}

/// The statements that bind every argument.
fn decode(krate: &TokenStream, arguments: &[Argument], singles: bool) -> TokenStream {
    if singles && !arguments.is_empty() {
        let names = arguments.iter().map(|argument| &argument.bound);
        let read = arguments.iter().map(|argument| {
            let (name, ty) = (&argument.bound, &argument.owned);
            if matches!(argument.wire, Wire::Object) {
                return quote!(let #name = #krate::calls::port(port)?.object::<#ty>(#krate::calls::single(#name)?)?;);
            }
            quote!(let #name: #ty = #krate::calls::single(#name)?;)
        });
        return quote!(let [#(#names),*] = #krate::calls::singles(request)?; #(#read)*);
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
        json.iter().map(|argument| &argument.bound),
        json.iter().map(|argument| match argument.wire {
            Wire::Object if optional_value(&argument.owned).is_some() => &maybe_number,
            Wire::Object => &number,
            _ => &argument.owned,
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
        || quote!(let (#(#names,)*): (#(#types,)*) = #krate::calls::arguments(port, request)?;),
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
        Wire::Function => quote!(reply.json(port, &value)?;),
        Wire::Nothing => quote!(let () = value;),
        Wire::Single(_) => quote!(reply.single(value)?;),
        Wire::Text => quote!(reply.bytes(value.as_bytes());),
        Wire::Array(_) => quote!(reply.bytes(#krate::calls::memory(&value));),
        Wire::List => {
            let direct = quote!(reply.value(port, &value, &HABIT)?;);
            let send = if later {
                quote! {
                    #[cfg(target_family = "wasm")]
                    {
                        use #krate::calls::list::WriteList as _;
                        // Drop a thread-local result before awaiting its already written reply.
                        let writing = #krate::calls::list::List(value).write_list(reply, port, &HABIT);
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
            reply.value(port, &value, &HABIT)?;
        }),
    }
}

/// Describes a value for the exporter and adds the types it names to `types`.
fn shape(krate: &TokenStream, ty: &Type, wire: &Wire, types: &mut Vec<Type>) -> TokenStream {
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
                let name = inner.to_token_stream().to_string();
                quote!(#krate::calls::Shape::Object { name: #name, nullable: true })
            }
            _ => {
                let name = ty.to_token_stream().to_string();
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
        Wire::Text | Wire::Single(_) | Wire::List | Wire::Json => {
            if !types.contains(ty) {
                types.push(ty.clone());
            }
            quote!(#krate::calls::Shape::of::<#ty>())
        }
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

/// Whether JavaScript passes more than one value.
fn others(sig: &Signature) -> bool {
    let hidden = |input: &&FnArg| !matches!(input, FnArg::Typed(input) if is_named(&input.ty, "Cancellation"));
    sig.inputs.iter().filter(hidden).count() > 1
}

fn optional_value(ty: &Type) -> Option<Type> {
    type_arguments(ty, "Option").pop()
}

fn wire(ty: &Type) -> Wire {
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
const SINGLES: [&str; 11] = [
    "u8", "i8", "u16", "i16", "u32", "i32", "u64", "i64", "usize", "isize", "f64",
];

/// How a list of these crosses. 64-bit integers stay JSON, because their arrays hold `bigint`.
fn array_of(element: &Type) -> Wire {
    const NUMBERS: [&str; 8] = ["u8", "i8", "u16", "i16", "u32", "i32", "f32", "f64"];
    match NUMBERS.iter().find(|name| is_named(element, name)) {
        Some(name) => Wire::Array(format_ident!("{name}")),
        None => Wire::List,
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

/// The generated code stands outside the `impl`, where `Self` means nothing.
fn name_self(sig: &Signature, object: &Ident) -> Result<Signature> {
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
fn static_references(ty: &Type) -> Type {
    match ty {
        Type::Reference(reference) => {
            let elem = &reference.elem;
            parse_quote!(&'static #elem)
        }
        ty => ty.clone(),
    }
}
