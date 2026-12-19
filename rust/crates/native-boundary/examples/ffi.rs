//! Emit TypeScript or its Rust compile checks for explicit C exports. Run from the caller's root:
//! ffi bun[,node64,deno]|rust opaque_type_or_dash source.rs ... -- symbol ...
//! Keep the invocation in the output so the consumer needs no second manifest.
use std::{collections::BTreeMap, env, fs};
use syn::{FnArg, Item, ReturnType, Type};

fn named(ty: &Type, name: &str) -> bool {
    matches!(ty, Type::Path(path) if path.path.is_ident(name))
}

// A producer can import u64 as u32. Repeating that name in its compile check
// would approve a 64-bit argument for a 32-bit host descriptor. Only the
// declared opaque pointee belongs to the producer's namespace.
fn rust_type(ty: &Type, opaque: &str) -> Result<String, String> {
    match ty {
        Type::Path(path) if let Some(id) = path.path.get_ident() => {
            Ok(format!("::core::primitive::{id}"))
        }
        Type::Ptr(ptr) => {
            let access = if matches!(ptr.mutability, syn::PointerMutability::Mut(_)) {
                "mut"
            } else {
                "const"
            };
            if named(&ptr.elem, opaque) {
                return Ok(format!("*{access} {opaque}"));
            }
            Ok(format!("*{access} {}", rust_type(&ptr.elem, opaque)?))
        }
        _ => Err("Expected a primitive type or a raw pointer".into()),
    }
}

// A check included in a sibling module must still match the producer even
// when that module shadows every primitive. The opaque handle stays local.
#[test]
fn signature_survives_shadowed_primitive_names() {
    use std::io::Write;
    use std::process::{Command, Stdio};

    let types = ["*const u8", "*mut u32", "usize", "*mut Handle"]
        .map(|ty| rust_type(&syn::parse_str(ty).unwrap(), "Handle").unwrap())
        .join(", ");
    let mut compiler = Command::new("rustc")
        .args([
            "--edition=2024",
            "--crate-type=lib",
            "--emit=metadata",
            "-o",
            "-",
            "-",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    writeln!(
        compiler.stdin.take().unwrap(),
        "pub extern \"C\" fn call(_: *const u8, _: *mut u32, _: usize, _: *mut u64) {{}}
         pub mod checks {{
             pub use ::core::primitive::{{u16 as u8, u64 as u32, u8 as usize, u64 as Handle}};
             const _: extern \"C\" fn({types}) = crate::call;
         }}"
    )
    .unwrap();
    assert!(
        compiler.wait().unwrap().success(),
        "ABI checks must qualify primitives and preserve opaque types"
    );
}

fn abi(ty: &Type, opaque: &str, node: bool) -> Result<&'static str, String> {
    if named(ty, "usize") {
        return Ok(if node { "uint64" } else { "usize" });
    }
    if named(ty, "u32") {
        return Ok(if node { "uint32" } else { "u32" });
    }
    // Never infer a buffer from a pointer alone. Its type gives no bounds or owner.
    // This mapping conflates arguments with results and Bun with Deno. Bun rejects
    // buffer results. Deno needs "pointer" for opaque arguments and results.
    if let Type::Ptr(ptr) = ty {
        if named(&ptr.elem, opaque) {
            return Ok("ptr");
        }
        if named(&ptr.elem, "u8") || named(&ptr.elem, "u32") {
            return Ok("buffer");
        }
    }
    Err("unsupported ABI type. Check integer widths and pointer ownership".into())
}

fn main() -> Result<(), String> {
    let args: Vec<_> = env::args().skip(1).collect();
    let [hosts, opaque, inputs @ ..] = args.as_slice() else {
        return Err("Pass hosts, opaque type or -, sources, -- and the required symbols".into());
    };
    let split = inputs
        .iter()
        .position(|v| v == "--")
        .ok_or("List required symbols after --")?;
    let names = &inputs[split + 1..];
    if names.is_empty() {
        return Err("Select at least one callable symbol".into());
    }
    // Keep request order for emission. One slot per symbol distinguishes
    // missing declarations from multiple definitions across source files.
    let mut exports = BTreeMap::new();
    for name in names {
        if exports.insert(name.as_str(), None).is_some() {
            return Err(format!("Select symbol {name} only once"));
        }
    }
    let mut selected = std::collections::BTreeSet::new();
    for host in hosts.split(',') {
        if !selected.insert(host) {
            return Err(format!("Select host {host} only once"));
        }
    }
    for file in &inputs[..split] {
        let source = fs::read_to_string(file).map_err(|e| format!("{file}: {e}"))?;
        for item in syn::parse_file(&source)
            .map_err(|e| format!("{file}: {e}"))?
            .items
        {
            let Item::Fn(f) = item else { continue };
            // This preserves Rust spelling. A raw identifier such as r#type
            // cannot be reused verbatim as a symbol and a TS property key.
            let name = f.sig.ident.to_string();
            let Some(slot) = exports.get_mut(name.as_str()) else {
                continue;
            };
            let exported = f.attrs.iter().any(|a| {
                a.path().is_ident("no_mangle")
                    || (a.path().is_ident("unsafe")
                        && a.parse_args::<syn::Ident>()
                            .is_ok_and(|id| id == "no_mangle"))
            });
            if !exported
                || f.sig
                    .abi
                    .as_ref()
                    .and_then(|a| a.name.as_ref())
                    .is_none_or(|a| a.value() != "C")
                || f.sig.variadic.is_some()
                || !f.sig.generics.params.is_empty()
                || f.sig.asyncness.is_some()
            {
                return Err(format!("{name} must be a fixed, unmangled C function"));
            }
            let root = std::path::Path::new(file).ends_with("lib.rs");
            if slot.replace((root, f.sig)).is_some() {
                return Err(format!("Ambiguous declaration for {name}"));
            }
        }
    }
    // Finish validation before writing anything. A partial set can look like a valid binding.
    let mut output = format!(
        "// Generated by native-boundary's ffi example. Regenerate from the Rust declarations.\n// {}\n",
        args.join(" ")
    );
    for host in hosts.split(',') {
        let rust = hosts == "rust";
        let (parameters, result) = match host {
            "rust" if rust => ("", ""),
            "bun" => ("args", "returns"),
            "node64" => ("arguments", "return"),
            "deno" => ("parameters", "result"),
            _ => {
                return Err(format!(
                    "Unknown host {host}. Use bun, node64, deno or rust alone"
                ));
            }
        };
        if !rust {
            output.push_str(&format!(
                "export function {host}Symbols() {{\n  return {{\n"
            ));
        }
        for name in names {
            let (root, sig) = exports
                .get(name.as_str())
                .and_then(Option::as_ref)
                .ok_or_else(|| format!("Missing C declaration for {name}"))?;
            let ty = |t: &Type| {
                let kind = abi(t, opaque, host == "node64").map_err(|e| format!("{name}: {e}"))?;
                if rust {
                    rust_type(t, opaque)
                } else {
                    Ok(format!("{kind:?}"))
                }
            };
            let mut types = Vec::new();
            for arg in &sig.inputs {
                let FnArg::Typed(arg) = arg else {
                    return Err(format!("{name} has a receiver"));
                };
                types.push(ty(&arg.ty)?);
            }
            let ReturnType::Type(_, ret) = &sig.output else {
                return Err(format!("{name} needs a result"));
            };
            let args = types.join(", ");
            let ret = ty(ret)?;
            if rust {
                let module = if *root { "crate::" } else { "" };
                output.push_str(&format!(
                    "const _: unsafe extern \"C\" fn({args}) -> {ret} = {module}{name};\n"
                ));
            } else {
                // A literal __proto__ sets the prototype. The module can load
                // even though the returned table has no own key for that symbol.
                output.push_str(&format!(
                    "    {name}: {{ {parameters}: [{args}], {result}: {ret} }},\n"
                ));
            }
        }
        if !rust {
            output.push_str("  } as const\n}\n");
        }
    }
    print!("{output}");
    Ok(())
}
