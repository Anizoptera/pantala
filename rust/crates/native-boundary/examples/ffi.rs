//! Emit TypeScript or its Rust compile checks for explicit C exports. Run from the caller's root:
//! ffi bun[,node64,deno]|rust opaque_type_or_dash source.rs ... -- symbol ...
//! Keep the invocation in the output so the consumer needs no second manifest.
use std::{collections::BTreeMap, env, fmt::Write, fs};
use syn::{FnArg, Item, ReturnType, Type};

fn named(ty: &Type, name: &str) -> bool {
    matches!(ty, Type::Path(path) if path.path.is_ident(name))
}

// Keep only what a host table or Rust assertion needs from the parsed source.
struct Signature {
    arguments: Vec<AbiType>,
    result: AbiType,
}

enum AbiType {
    Size,
    U32,
    Handle {
        access: &'static str,
    },
    Buffer {
        access: &'static str,
        element: &'static str,
    },
}

fn abi(ty: &Type, opaque: &str) -> Result<AbiType, String> {
    if named(ty, "usize") {
        return Ok(AbiType::Size);
    }
    if named(ty, "u32") {
        return Ok(AbiType::U32);
    }
    if let Type::Ptr(ptr) = ty {
        let access = match ptr.mutability {
            syn::PointerMutability::Mut(_) => "mut",
            syn::PointerMutability::Const(_) => "const",
        };
        if named(&ptr.elem, opaque) {
            return Ok(AbiType::Handle { access });
        }
        for element in ["u8", "u32"] {
            if named(&ptr.elem, element) {
                return Ok(AbiType::Buffer { access, element });
            }
        }
    }
    Err("unsupported ABI type. Check integer widths and pointer ownership".into())
}

fn signature(sig: &syn::Signature, opaque: &str) -> Result<Signature, String> {
    let mut arguments = Vec::with_capacity(sig.inputs.len());
    for arg in &sig.inputs {
        let FnArg::Typed(arg) = arg else {
            return Err("unexpected receiver. Use a free function".into());
        };
        arguments.push(abi(&arg.ty, opaque)?);
    }
    let ReturnType::Type(_, ret) = &sig.output else {
        return Err("expected a result type".into());
    };
    let result = abi(ret, opaque)?;
    // Arguments can borrow bounded views. A returned address says neither
    // how far to read nor who frees it, even on hosts that accept the descriptor.
    if matches!(result, AbiType::Buffer { .. }) {
        return Err("unbounded buffer result. Supply an output buffer or an opaque handle with a release operation".into());
    }
    Ok(Signature { arguments, result })
}

// A producer can import u64 as u32. Repeating that name in its compile check
// would approve a 64-bit argument for a 32-bit host descriptor. Only the
// declared opaque pointee belongs to the producer's namespace.
fn emit_type(output: &mut String, ty: &AbiType, host: &str, opaque: &str) {
    use AbiType::*;

    match (host, ty) {
        ("rust", Size) => output.push_str("::core::primitive::usize"),
        ("rust", U32) => output.push_str("::core::primitive::u32"),
        ("rust", Handle { access }) => write!(output, "*{access} {opaque}").unwrap(),
        ("rust", Buffer { access, element }) => {
            write!(output, "*{access} ::core::primitive::{element}").unwrap();
        }
        ("node64", Size) => output.push_str(r#""uint64""#),
        ("node64", U32) => output.push_str(r#""uint32""#),
        ("deno", Handle { .. }) => output.push_str(r#""pointer""#),
        (_, Size) => output.push_str(r#""usize""#),
        (_, U32) => output.push_str(r#""u32""#),
        (_, Handle { .. }) => output.push_str(r#""ptr""#),
        (_, Buffer { .. }) => output.push_str(r#""buffer""#),
    }
}

fn emit_arguments(output: &mut String, sig: &Signature, host: &str, opaque: &str) {
    for (index, ty) in sig.arguments.iter().enumerate() {
        if index != 0 {
            output.push_str(", ");
        }
        emit_type(output, ty, host, opaque);
    }
}

fn emit_assertion(output: &mut String, sig: &Signature, opaque: &str, path: &str) {
    output.push_str("const _: unsafe extern \"C\" fn(");
    emit_arguments(output, sig, "rust", opaque);
    output.push_str(") -> ");
    emit_type(output, &sig.result, "rust", opaque);
    writeln!(output, " = {path};").unwrap();
}

// A check included in a sibling module must still match the producer even
// when that module shadows every primitive. The opaque handle stays local.
#[test]
fn signature_survives_shadowed_primitive_names() {
    use std::io::Write;
    use std::process::{Command, Stdio};

    let declaration = "fn call(_: *const u8, _: *mut u32, _: usize, _: *mut Handle) -> usize";
    let sig = signature(&syn::parse_str(declaration).unwrap(), "Handle").unwrap();
    let mut assertion = String::new();
    emit_assertion(&mut assertion, &sig, "Handle", "crate::call");
    // Empty output also compiles. Change only the producer's pointee width
    // and require rustc to report a type mismatch, not just a failed process.
    for width in ["u32", "u64"] {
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
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        writeln!(
            compiler.stdin.take().unwrap(),
            "pub extern \"C\" fn call(_: *const u8, _: *mut {width}, _: usize, _: *mut u64) -> usize {{ 0 }}
         pub mod checks {{
             pub use ::core::primitive::{{u16 as u8, u64 as u32, u8 as usize, u64 as Handle}};
             {assertion}
         }}"
        )
        .unwrap();
        let output = compiler.wait_with_output().unwrap();
        let diagnostic = String::from_utf8_lossy(&output.stderr);
        assert_eq!(
            output.status.success(),
            width == "u32",
            "{width}: {assertion}\n{diagnostic}"
        );
        if width == "u64" {
            assert!(diagnostic.contains("E0308"), "{diagnostic}");
        }
    }
}

// Rust's raw identifier prefix is absent from the linker symbol. Normalize
// both selections and declarations so aliases cannot bypass duplicate checks.
fn symbol(name: &str) -> &str {
    name.strip_prefix("r#").unwrap_or(name)
}

#[test]
fn a_buffer_argument_does_not_authorize_a_buffer_result() {
    // Accept the same pointer type as an argument so rejecting all mutable
    // byte pointers cannot pass. Only the adapter can verify the capacity.
    let parse = |text| signature(&syn::parse_str(text).unwrap(), "Handle");
    assert!(parse("fn call(out: *mut u8, capacity: usize) -> *mut Handle").is_ok());
    assert!(parse("fn call(out: *mut u8, capacity: usize) -> *mut u8").is_err());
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
        if exports.insert(symbol(name), None).is_some() {
            return Err(format!("Select symbol {name} only once"));
        }
    }
    let rust = hosts == "rust";
    let mut selected = std::collections::BTreeSet::new();
    for host in hosts.split(',') {
        if !selected.insert(host) {
            return Err(format!("Select host {host} only once"));
        }
    }
    for file in &inputs[..split] {
        let root = std::path::Path::new(file).ends_with("lib.rs");
        let source = fs::read_to_string(file).map_err(|e| format!("{file}: {e}"))?;
        for item in syn::parse_file(&source)
            .map_err(|e| format!("{file}: {e}"))?
            .items
        {
            let Item::Fn(f) = item else { continue };
            let name = f.sig.ident.to_string();
            let Some(slot) = exports.get_mut(symbol(&name)) else {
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
            if slot.is_some() {
                return Err(format!("Ambiguous declaration for {name}"));
            }
            let sig = signature(&f.sig, opaque).map_err(|e| format!("{name}: {e}"))?;
            let path = if root && rust {
                format!("crate::{name}")
            } else {
                name
            };
            *slot = Some((path, sig));
        }
    }
    // Finish validation before writing anything. A partial set can look like a valid binding.
    let mut output = format!(
        "// Generated by native-boundary's ffi example. Regenerate from the Rust declarations.\n// {}\n",
        args.join(" ")
    );
    for host in hosts.split(',') {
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
            writeln!(output, "export function {host}Symbols() {{\n  return {{").unwrap();
        }
        for name in names {
            let name = symbol(name);
            let (path, sig) = exports
                .get(name)
                .and_then(Option::as_ref)
                .ok_or_else(|| format!("Missing C declaration for {name}"))?;
            if rust {
                emit_assertion(&mut output, sig, opaque, path);
            } else {
                // Only a computed key creates an own __proto__ property.
                // Preserve ordinary keys so existing tables need no rewrite.
                let key = if name == "__proto__" {
                    r#"["__proto__"]"#
                } else {
                    name
                };
                write!(output, "    {key}: {{ {parameters}: [").unwrap();
                emit_arguments(&mut output, sig, host, opaque);
                write!(output, "], {result}: ").unwrap();
                emit_type(&mut output, &sig.result, host, opaque);
                output.push_str(" },\n");
            }
        }
        if !rust {
            output.push_str("  } as const\n}\n");
        }
    }
    print!("{output}");
    Ok(())
}
