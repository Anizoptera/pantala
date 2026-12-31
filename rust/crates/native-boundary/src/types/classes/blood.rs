//! Blood. A type becomes a struct or an enum with two functions, into a `Value` and out of one. The
//! runtime in `blood/native_boundary` turns that into bytes, so nothing here knows how they look.

use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    fmt::Write as _,
    path::{Path, PathBuf},
};

use super::{
    Class, Function, Holds, Inside, Kind, Part, Wanted, Written, unique,
    words::{list, place},
};
use crate::types::{export::NOTE, service::Service, tree::Tagging};

/// Every word that Blood 0.0.28 refuses as the name of a field, a parameter or a function.
const KEYWORDS: [&str; 24] = [
    "const",
    "continue",
    "else",
    "enum",
    "false",
    "fn",
    "for",
    "if",
    "let",
    "loop",
    "match",
    "move",
    "mut",
    "namespace",
    "priv",
    "requires",
    "ensures",
    "return",
    "self",
    "struct",
    "test",
    "true",
    "while",
    "break",
];
/// What generated code mentions beside its own locals, which all end in `_` as a changed name does. So no local
/// is one of these with a `_`.
const ARGUMENTS: [&str; 7] = [
    "library",
    "native_boundary",
    "std",
    // A lent function is called by its name, and Blood reads these calls as its own.
    "assert",
    "fail",
    "scope",
    "try",
];
/// Types that generated code mentions without a namespace, and one that Blood keeps for itself.
const BUILT_IN: [&str; 11] = [
    "Box",
    "Copy",
    "Eq",
    "Hash",
    "Map",
    "Option",
    "Ordering",
    "Result",
    "Show",
    "Substring",
    "Vec",
];
/// What a service and an object have besides the functions of Rust, and what Blood keeps for itself.
const OWN: [&str; 7] = [
    "clone",
    "close",
    "close_library",
    "copy",
    "open_library",
    "reference",
    "take",
];

const RUNTIME: [(&str, &str); 5] = [
    (
        "package.blood",
        include_str!("../../../blood/native_boundary/package.blood"),
    ),
    (
        "library.blood",
        include_str!("../../../blood/native_boundary/library.blood"),
    ),
    (
        "numbers.blood",
        include_str!("../../../blood/native_boundary/numbers.blood"),
    ),
    (
        "shapes.blood",
        include_str!("../../../blood/native_boundary/shapes.blood"),
    ),
    (
        "value.blood",
        include_str!("../../../blood/native_boundary/value.blood"),
    ),
];

/// The runtime and the package of the generated code, which name each other in a workspace.
pub(super) fn packages(root: &Path, package: &str) -> Vec<(PathBuf, String)> {
    let mut files: Vec<_> = RUNTIME
        .iter()
        .map(|(name, text)| (root.join("native_boundary").join(name), (*text).to_owned()))
        .collect();
    files.push((
        root.join(package).join("package.blood"),
        format!(
            "{NOTE}Package {{\n    name: \"{package}\"\n    caps: []\n    deps: [Dep {{ name: \"native_boundary\", caps: [] }}]\n    ffi: Ffi {{ symbols: [\"nb_*\"] }}\n}}\n"
        ),
    ));
    files
}

fn snake(name: &str) -> String {
    let mut out = String::new();
    let mut before = false;
    for c in name.chars() {
        if !(c.is_ascii_alphanumeric()) {
            if !out.is_empty() && !out.ends_with('_') {
                out.push('_');
            }
            before = false;
            continue;
        }
        if c.is_ascii_uppercase() && before {
            out.push('_');
        }
        before = c.is_ascii_lowercase() || c.is_ascii_digit();
        out.push(c.to_ascii_lowercase());
    }
    let mut out = out.trim_end_matches('_').to_owned();
    if out.is_empty() {
        out.push_str("value");
    }
    if out.starts_with(|c: char| c.is_ascii_digit()) {
        out.insert_str(0, "n_");
    }
    out
}

fn pascal(name: &str) -> String {
    let words = snake(name);
    let mut out = String::new();
    for word in words.split('_') {
        let mut letters = word.chars();
        out.extend(letters.next().map(|c| c.to_ascii_uppercase()));
        out.push_str(letters.as_str());
    }
    out
}

fn word(name: String, taken: &[&str]) -> String {
    if KEYWORDS.contains(&&*name) || taken.contains(&&*name) {
        name + "_"
    } else {
        name
    }
}

/// The names of fields or arguments, each told from the others.
fn idents<'a>(names: impl Iterator<Item = &'a str>, taken: &[&str]) -> Vec<String> {
    let mut seen = HashSet::new();
    names
        .map(|name| unique(word(snake(name), taken), &mut seen))
        .collect()
}

/// The model puts the package before a name that a variant of Java would hide. Here none does.
pub(super) fn type_name(name: &str) -> String {
    let name = name.rsplit('.').next().unwrap_or(name);
    if BUILT_IN.contains(&name) {
        format!("{name}_")
    } else {
        name.to_owned()
    }
}

fn comment(docs: &str, indent: &str) -> String {
    let docs = docs.trim();
    if docs.is_empty() {
        return String::new();
    }
    docs.lines()
        .map(|line| {
            let line = line.strip_prefix(' ').unwrap_or(line);
            format!("{indent}/// {line}").trim_end().to_owned() + "\n"
        })
        .collect()
}

fn quoted(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            // One alone would fill something in.
            '$' => out.push_str("$$"),
            c if c.is_control() => {
                let _ = write!(out, "\\u{{{:x}}}", u32::from(c));
            }
            c => out.push(c),
        }
    }
    out + "\""
}

fn number(name: &str) -> &str {
    match name {
        "usize" => "u64",
        "isize" => "i64",
        "u128" | "i128" => "native_boundary.Digits",
        name => name,
    }
}

/// The struct of the runtime for a tuple of this length. Serde stops at sixteen.
fn long(length: usize) -> &'static str {
    [
        "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen",
        "Fifteen", "Sixteen",
    ][length - 5]
}

/// The type of each number, its bytes, how it becomes bits and how bits become it.
fn memory(array: &str) -> (&'static str, u32, &'static str, &'static str) {
    match array {
        "Uint8Array" => ("u8", 1, "one_.to_u64()", "bits_.to_u8()"),
        "Int8Array" => ("i8", 1, "one_.to_i64().to_u64()", "bits_.to_u8().to_i8()"),
        "Uint16Array" => ("u16", 2, "one_.to_u64()", "bits_.to_u16()"),
        "Int16Array" => (
            "i16",
            2,
            "one_.to_i64().to_u64()",
            "bits_.to_u16().to_i16()",
        ),
        "Uint32Array" => ("u32", 4, "one_.to_u64()", "bits_.to_u32()"),
        "Int32Array" => (
            "i32",
            4,
            "one_.to_i64().to_u64()",
            "bits_.to_u32().to_i32()",
        ),
        "Float32Array" => (
            "f32",
            4,
            "std.f32.to_bits(one_).to_u64()",
            "std.f32.from_bits(bits_.to_u32())",
        ),
        _ => (
            "f64",
            8,
            "std.f64.to_bits(one_)",
            "std.f64.from_bits(bits_)",
        ),
    }
}

/// Prints the types and functions of one service.
struct Printer<'a> {
    classes: &'a BTreeMap<String, Class>,
    /// The name of the service.
    own: String,
    /// The Blood service of its one C function.
    entry: String,
    /// The checksum of its types.
    types: String,
    /// What every call needs: the entry, and the traits that the program implements.
    needs: String,
    /// Whether Rust can keep an object of the program.
    keeps: bool,
    /// The numbers of the traits that the program implements for this service.
    kinds: String,
}

impl Printer<'_> {
    fn holds(&self, name: &str) -> Option<&Holds> {
        let name = name.rsplit('.').next().unwrap_or(name);
        self.classes.get(name).map(|class| &class.holds)
    }

    fn ty(&self, kind: &Kind) -> String {
        match kind {
            Kind::Nothing => "()".to_owned(),
            Kind::Truth => "bool".to_owned(),
            Kind::Number(name) => number(name).to_owned(),
            Kind::Text => "str".to_owned(),
            Kind::Big => "native_boundary.Digits".to_owned(),
            Kind::Bytes => "Vec<u8>".to_owned(),
            Kind::Json => "native_boundary.Value".to_owned(),
            // A struct cannot hold itself.
            Kind::Class { name, lazy: true } => format!("Box<{}>", type_name(name)),
            Kind::Class { name, .. } => type_name(name),
            Kind::Kept(name) => format!("{}Ref", type_name(name)),
            Kind::Maybe(some) => format!("Option<{}>", self.ty(some)),
            Kind::List(element) => format!("Vec<{}>", self.ty(&unboxed(element))),
            Kind::Map(key, value) => {
                format!("Map<{}, {}>", self.ty(key), self.ty(&unboxed(value)))
            }
            Kind::Tuple(parts) => match &parts[..] {
                [one] => format!("native_boundary.One<{}>", self.ty(one)),
                // Blood compares and prints tuples of up to four values.
                parts if parts.len() > 4 => format!(
                    "native_boundary.{}<{}>",
                    long(parts.len()),
                    list(parts, |part| self.ty(part))
                ),
                parts => format!("({})", list(parts, |part| self.ty(part))),
            },
            Kind::Outcome(value, error) => {
                format!("Result<{}, {}>", self.ty(value), self.ty(error))
            }
            Kind::Memory(name) => format!("Vec<{}>", memory(name).0),
            // Both stand only at the edge of a call, which prints them itself.
            Kind::Stream(_) | Kind::Function(..) => String::new(),
        }
    }

    /// What a function borrows. An array or a part of a list will do.
    fn borrowed(&self, kind: &Kind) -> String {
        match kind {
            Kind::Bytes => "[u8]".to_owned(),
            Kind::List(element) => format!("[{}]", self.ty(&unboxed(element))),
            Kind::Memory(name) => format!("[{}]", memory(name).0),
            Kind::Kept(name) => type_name(name),
            kind => self.ty(kind),
        }
    }

    /// The expression that reads the value `from`. It fails with a `Mismatch`.
    fn read(&self, kind: &Kind, from: &str, depth: usize) -> String {
        let inner = |kind: &Kind| {
            let one = format!("one{depth}_");
            format!("{{ {one} => {} }}", self.read(kind, &one, depth + 1))
        };
        let of = |name: &str| format!("native_boundary.{name}_of({from})?");
        match kind {
            Kind::Nothing => of("nothing"),
            Kind::Truth => of("bool"),
            Kind::Number("u128" | "i128") => of("wide"),
            Kind::Number(name) => of(number(name)),
            Kind::Text => of("str"),
            Kind::Big => of("big"),
            Kind::Bytes => of("bytes"),
            Kind::Json => format!("native_boundary.any_of({from})"),
            Kind::Class { name, lazy } => {
                let read = format!("{}.from_value({from})?", type_name(name));
                if *lazy {
                    format!("Box.new({read})")
                } else {
                    read
                }
            }
            Kind::Kept(name) => format!("{}Ref.from_value({from})?", type_name(name)),
            Kind::Maybe(some) => format!("native_boundary.option_of({from}, {})?", inner(some)),
            Kind::List(element) => {
                format!(
                    "native_boundary.list_of({from}, {})?",
                    inner(&unboxed(element))
                )
            }
            Kind::Map(key, value) => self.read_map(key, value, from, "[]", depth),
            Kind::Tuple(parts) => {
                let count = parts.len();
                let mut at = 0..;
                let all = list(parts, |part| {
                    let at = at.next().unwrap_or_default();
                    let read = self.read(
                        part,
                        &format!("native_boundary.place({from}, {at}, {count})?"),
                        depth,
                    );
                    if count > 4 {
                        format!("{}: {read}", place(at))
                    } else {
                        read
                    }
                });
                match count {
                    1 => format!("native_boundary.One {{ first: {all} }}"),
                    5.. => format!("native_boundary.{} {{ {all} }}", long(count)),
                    _ => format!("({all})"),
                }
            }
            Kind::Outcome(value, error) => format!(
                "native_boundary.outcome_of({from}, {}, {})?",
                inner(value),
                inner(error)
            ),
            Kind::Memory(_) | Kind::Stream(_) | Kind::Function(..) => String::new(),
        }
    }

    /// `known` are the names that belong to other fields of the same record.
    fn read_map(&self, key: &Kind, value: &Kind, from: &str, known: &str, depth: usize) -> String {
        let one = format!("one{depth}_");
        let numbered = |name: &str| matches!(self.holds(name), Some(Holds::Numbered(_)));
        let key = match key {
            Kind::Text => format!("{one}.clone()"),
            Kind::Class { name, .. } if !numbered(name) => self.read(
                key,
                &format!("native_boundary.Value.Text({one}.clone())"),
                depth + 1,
            ),
            key => self.read(key, &format!("native_boundary.key_value({one})"), depth + 1),
        };
        let value = self.read(&unboxed(value), &one, depth + 1);
        format!(
            "native_boundary.map_of({from}, {known}, {{ {one} => {key} }}, {{ {one} => {value} }})?"
        )
    }

    /// The expression that makes a value of what `from` borrows.
    fn write(&self, kind: &Kind, from: &str, depth: usize) -> String {
        let inner = |kind: &Kind| {
            let one = format!("one{depth}_");
            format!("{{ {one} => {} }}", self.write(kind, &one, depth + 1))
        };
        let of = |name: &str, content: String| format!("native_boundary.Value.{name}({content})");
        match kind {
            Kind::Nothing => "native_boundary.Value.Nothing".to_owned(),
            Kind::Truth => of("Truth", from.to_owned()),
            Kind::Number("u128" | "i128") => of("Digits", format!("{from}.text.clone()")),
            Kind::Number("f64") => of("Real", from.to_owned()),
            Kind::Number("f32") => of("Short", from.to_owned()),
            Kind::Number("u64" | "usize") => format!("native_boundary.from_u64({from})"),
            Kind::Number("i64" | "isize") => of("Whole", from.to_owned()),
            Kind::Number(_) => of("Whole", format!("{from}.to_i64()")),
            Kind::Text => of("Text", format!("{from}.clone()")),
            Kind::Big => of("Big", format!("{from}.text.clone()")),
            Kind::Bytes => format!("native_boundary.from_bytes({from})"),
            Kind::Json => format!("{from}.clone()"),
            Kind::Class { name, lazy } => {
                let from = if *lazy {
                    format!("{from}.view()")
                } else {
                    from.to_owned()
                };
                format!("{}.to_value({from})", type_name(name))
            }
            Kind::Kept(_) => of("Object", format!("{from}.handle")),
            Kind::Maybe(some) => format!("native_boundary.from_option({from}, {})", inner(some)),
            Kind::List(element) => {
                format!(
                    "native_boundary.from_list({from}, {})",
                    inner(&unboxed(element))
                )
            }
            Kind::Map(key, value) => {
                let one = format!("one{depth}_");
                let key = match &**key {
                    Kind::Text => format!("{one}.clone()"),
                    key => format!(
                        "native_boundary.key_text({})",
                        self.write(key, &one, depth + 1)
                    ),
                };
                format!(
                    "native_boundary.from_map({from}, {{ {one} => {key} }}, {})",
                    inner(&unboxed(value))
                )
            }
            Kind::Tuple(parts) => {
                let mut at = 0..;
                let named = parts.len() == 1 || parts.len() > 4;
                let all = list(parts, |part| {
                    let at = at.next().unwrap_or_default();
                    let from = if named {
                        format!("{from}.{}", place(at))
                    } else {
                        format!("{from}.{at}")
                    };
                    self.write(part, &from, depth)
                });
                of("List", format!("[{all}]"))
            }
            Kind::Outcome(value, error) => format!(
                "native_boundary.from_outcome({from}, {}, {})",
                inner(value),
                inner(error)
            ),
            Kind::Memory(_) | Kind::Stream(_) | Kind::Function(..) => String::new(),
        }
    }

    /// The names that belong to a field, so that a flat map gets only the others.
    fn known(&self, parts: &[Part], into: &mut BTreeSet<String>) {
        for part in parts {
            if !part.flat {
                into.insert(part.wire.clone());
                continue;
            }
            let kind = match &part.kind {
                Kind::Maybe(some) => some,
                kind => kind,
            };
            if let Kind::Class { name, .. } = kind
                && let Some(Holds::Record(parts)) = self.holds(name)
            {
                self.known(parts, into);
            }
        }
    }

    /// Each field with the expression that reads it, as they stand between braces.
    fn read_parts(&self, parts: &[Part], names: &[String], tag: Option<&str>) -> String {
        let mut known: BTreeSet<_> = tag.map(str::to_owned).into_iter().collect();
        self.known(parts, &mut known);
        let known = format!(
            "[{}]",
            known
                .iter()
                .map(|name| quoted(name))
                .collect::<Vec<_>>()
                .join(", ")
        );
        let each = parts.iter().zip(names).map(|(part, name)| {
            let wire = quoted(&part.wire);
            let value = match &part.kind {
                kind if part.flat => {
                    let (some, maybe) = match kind {
                        Kind::Maybe(some) => (&**some, true),
                        kind => (kind, false),
                    };
                    let read = match some {
                        Kind::Map(key, value) => self.read_map(key, value, "value_", &known, 0),
                        Kind::Json => format!("native_boundary.rest(value_, {known})?"),
                        some => self.read(some, "value_", 0),
                    };
                    if maybe {
                        // Serde has no null among the fields of another record.
                        format!("try {{ Option.Some({read}) }} catch {{ native_boundary.Mismatch {{ .. }} => Option.None }}")
                    } else {
                        read
                    }
                }
                Kind::Maybe(some) => format!(
                    "native_boundary.maybe(value_, {wire}, {{ one0_ => {} }})?",
                    self.read(some, "one0_", 1)
                ),
                kind => self.read(kind, &format!("native_boundary.field(value_, {wire})?"), 0),
            };
            format!("{name}: {value}")
        });
        each.collect::<Vec<_>>().join(", ")
    }

    /// Statements that put each field into `fields_`. `from` stands before the name of each.
    fn write_parts(&self, parts: &[Part], names: &[String], from: &str, indent: &str) -> String {
        let mut out = format!("{indent}let fields_: Vec<native_boundary.Field> = []\n");
        for (part, name) in parts.iter().zip(names) {
            let from = format!("{from}{name}");
            let wire = quoted(&part.wire);
            let _ = match &part.kind {
                Kind::Maybe(some) if part.flat => writeln!(
                    out,
                    "{indent}if {from} is .Some(one0_) {{ native_boundary.add_all(mut fields_, {}) }}",
                    self.write(some, "one0_", 1)
                ),
                kind if part.flat => writeln!(
                    out,
                    "{indent}native_boundary.add_all(mut fields_, {})",
                    self.write(kind, &from, 0)
                ),
                Kind::Maybe(some) if part.omit => writeln!(
                    out,
                    "{indent}if {from} is .Some(one0_) {{ native_boundary.add(mut fields_, {wire}, {}) }}",
                    self.write(some, "one0_", 1)
                ),
                kind => writeln!(
                    out,
                    "{indent}native_boundary.add(mut fields_, {wire}, {})",
                    self.write(kind, &from, 0)
                ),
            };
        }
        out
    }

    fn fields(&self, parts: &[Part], names: &[String], indent: &str) -> String {
        (parts.iter().zip(names))
            .map(|(part, name)| {
                format!(
                    "{}{indent}{name}: {}\n",
                    comment(&part.docs, indent),
                    self.ty(&part.kind)
                )
            })
            .collect()
    }

    fn class(&self, class: &Class) -> String {
        let name = type_name(&class.name);
        let docs = comment(&class.docs, "");
        let (declared, read, written) = match &class.holds {
            Holds::Record(parts) => {
                let names = idents(parts.iter().map(|part| &*part.wire), &[]);
                (
                    format!(
                        "@derive(Eq, Show)\npub struct {name} {{\n{}}}\n",
                        self.fields(parts, &names, "    ")
                    ),
                    format!(
                        "    native_boundary.record_of(value_)?\n    {name} {{ {} }}\n",
                        self.read_parts(parts, &names, None)
                    ),
                    self.write_parts(parts, &names, "it_.", "    ")
                        + "    native_boundary.Value.Record(move fields_)\n",
                )
            }
            Holds::Tuple(kinds) => {
                let fields: String = kinds
                    .iter()
                    .enumerate()
                    .map(|(at, kind)| format!("    {}: {}\n", place(at), self.ty(kind)))
                    .collect();
                let count = kinds.len();
                let read = kinds.iter().enumerate().map(|(at, kind)| {
                    let from = format!("native_boundary.place(value_, {at}, {count})?");
                    format!("{}: {}", place(at), self.read(kind, &from, 0))
                });
                let written = kinds
                    .iter()
                    .enumerate()
                    .map(|(at, kind)| self.write(kind, &format!("it_.{}", place(at)), 0));
                (
                    format!("@derive(Eq, Show)\npub struct {name} {{\n{fields}}}\n"),
                    format!("    {name} {{ {} }}\n", read.collect::<Vec<_>>().join(", ")),
                    format!(
                        "    native_boundary.Value.List([{}])\n",
                        written.collect::<Vec<_>>().join(", ")
                    ),
                )
            }
            Holds::Named(all) => {
                let names = variants(all.iter().map(|(constant, ..)| &**constant));
                constants(
                    &name,
                    all.iter().zip(&names).map(|((_, wire, docs), own)| {
                        (
                            own,
                            &**docs,
                            format!("native_boundary.is_named(value_, {})", quoted(wire)),
                            format!("native_boundary.Value.Text({})", text(wire)),
                        )
                    }),
                )
            }
            Holds::Numbered(all) => {
                let names = variants(all.iter().map(|(constant, _)| &**constant));
                let (declared, read, written) = constants(
                    &name,
                    all.iter().zip(&names).map(|((_, number), own)| {
                        (
                            own,
                            "",
                            format!("whole_ == {number}"),
                            format!("native_boundary.Value.Whole({number})"),
                        )
                    }),
                );
                let read = format!("    let whole_ = native_boundary.i64_of(value_)?\n{read}");
                (declared, read, written)
            }
            // Blood has no enum without variants. A private field keeps everybody else from making one.
            Holds::Choice(_, cases) if cases.is_empty() => (
                format!("@derive(Eq, Show)\npub struct {name} {{ priv nobody: () }}\n"),
                "    fail native_boundary.no_variant()\n".to_owned(),
                "    native_boundary.Value.Nothing\n".to_owned(),
            ),
            Holds::Choice(tagging, cases) => self.choice(&name, tagging, cases),
            Holds::Interface(wanted) => return self.kept_by_rust(&name, &docs, wanted),
        };
        format!(
            "{docs}{declared}\npub fn {name}.from_value(value_: native_boundary.Value) -> {name} fails {{ native_boundary.Mismatch }} {{\n{read}}}\npub fn {name}.to_value(it_: {name}) -> native_boundary.Value {{\n{written}}}\n"
        )
    }

    fn choice(&self, name: &str, how: &Tagging, cases: &[super::Case]) -> (String, String, String) {
        let (mut declared, mut tagged, mut others, mut written) =
            (String::new(), String::new(), String::new(), String::new());
        // A tag whose content does not fit can still be an untagged variant, so those are looked for
        // in a function of their own.
        let apart =
            cases.iter().any(|case| case.untagged) && !cases.iter().all(|case| case.untagged);
        let found = |made: &str| {
            if apart {
                format!("return Option.Some({made})")
            } else {
                format!("return {made}")
            }
        };
        for case in cases {
            let own = &case.class;
            let wire = quoted(&case.wire);
            declared += &comment(&case.docs, "    ");
            let names = match &case.inside {
                // Each becomes a local where the variant is taken apart.
                Inside::Record(parts) => {
                    let wires = parts.iter().map(|part| &*part.wire);
                    idents(wires, &["native_boundary", "std"])
                }
                _ => Vec::new(),
            };
            let tag = match how {
                Tagging::Internal { tag } => Some(&**tag),
                _ => None,
            };
            // The variant as it is declared, made from `value_` and taken apart, and then its content.
            let none = "native_boundary.Value.Nothing".to_owned();
            let (kinds, made, taken, before, content) = match &case.inside {
                Inside::Nothing => (
                    String::new(),
                    String::new(),
                    String::new(),
                    String::new(),
                    none,
                ),
                Inside::One(kind) => {
                    let read = match (kind, tag) {
                        (Kind::Map(key, value), Some(tag)) => {
                            self.read_map(key, value, "value_", &format!("[{}]", quoted(tag)), 0)
                        }
                        _ => self.read(kind, "value_", 0),
                    };
                    (
                        format!("({})", self.ty(kind)),
                        format!("({read})"),
                        "(it0_)".to_owned(),
                        String::new(),
                        self.write(kind, "it0_", 0),
                    )
                }
                Inside::Tuple(kinds) => {
                    let count = kinds.len();
                    let all: Vec<_> = kinds.iter().enumerate().collect();
                    let read = list(&all, |(at, kind)| {
                        let from = format!("native_boundary.place(value_, {at}, {count})?");
                        self.read(kind, &from, 0)
                    });
                    (
                        format!("({})", list(kinds, |kind| self.ty(kind))),
                        format!("({read})"),
                        format!("({})", list(&all, |(at, _)| format!("it{at}_"))),
                        String::new(),
                        format!(
                            "native_boundary.Value.List([{}])",
                            list(&all, |(at, kind)| self.write(kind, &format!("it{at}_"), 0))
                        ),
                    )
                }
                Inside::Record(parts) if parts.is_empty() => (
                    String::new(),
                    String::new(),
                    String::new(),
                    String::new(),
                    "native_boundary.Value.Record([])".to_owned(),
                ),
                Inside::Record(parts) => (
                    format!(" {{\n{}    }}", self.fields(parts, &names, "        ")),
                    format!(" {{ {} }}", self.read_parts(parts, &names, tag)),
                    format!(" {{ {} }}", names.join(", ")),
                    self.write_parts(parts, &names, "", "            "),
                    "native_boundary.Value.Record(move fields_)".to_owned(),
                ),
            };
            let _ = writeln!(declared, "    {own}{kinds}");
            let made = format!("{name}.{own}{made}");
            let alone = matches!(case.inside, Inside::Nothing);
            let whole = if case.untagged {
                // Serde takes the first variant that fits as well.
                let check = match &case.inside {
                    Inside::Nothing => "native_boundary.nothing_of(value_)?; ",
                    Inside::Record(_) => "native_boundary.record_of(value_)?; ",
                    _ => "",
                };
                let _ = write!(
                    others,
                    "    let fits_: Option<{name}> = try {{ {check}Option.Some({made}) }} catch {{ native_boundary.Mismatch {{ .. }} => Option.None }}\n    if move fits_ is .Some(one_) {{ return one_ }}\n"
                );
                content
            } else {
                let made = found(&made);
                match how {
                    Tagging::Internal { tag } => {
                        let tag = quoted(tag);
                        let _ = writeln!(
                            tagged,
                            "    if native_boundary.is_tagged(value_, {tag}, {wire}) {{ {made} }}"
                        );
                        format!("native_boundary.tagged({tag}, {wire}, {content})")
                    }
                    Tagging::Adjacent {
                        tag,
                        content: inside,
                    } => {
                        let (tag, inside) = (quoted(tag), quoted(inside));
                        let _ = if alone {
                            writeln!(
                                tagged,
                                "    if native_boundary.is_tagged(value_, {tag}, {wire}) {{ {made} }}"
                            )
                        } else {
                            writeln!(
                                tagged,
                                "    if native_boundary.is_tagged(value_, {tag}, {wire}) {{\n        let value_ = native_boundary.field(value_, {inside})?\n        {made}\n    }}"
                            )
                        };
                        if alone {
                            format!(
                                "native_boundary.alone({tag}, native_boundary.Value.Text({}))",
                                text(&case.wire)
                            )
                        } else {
                            format!("native_boundary.adjacent({tag}, {wire}, {inside}, {content})")
                        }
                    }
                    Tagging::External | Tagging::Untagged => {
                        let _ = if alone {
                            // Among the fields of another record it stands before a null.
                            writeln!(
                                tagged,
                                "    if native_boundary.is_named(value_, {wire}) || native_boundary.found(value_, {wire}) is .Some(.Nothing) {{ {made} }}"
                            )
                        } else {
                            writeln!(
                                tagged,
                                "    if native_boundary.found(value_, {wire}) is .Some(value_) {{ {made} }}"
                            )
                        };
                        if alone {
                            format!("native_boundary.Value.Text({})", text(&case.wire))
                        } else {
                            format!("native_boundary.alone({wire}, {content})")
                        }
                    }
                }
            };
            let _ = if before.is_empty() {
                writeln!(written, "        .{own}{taken} => {whole},")
            } else {
                writeln!(
                    written,
                    "        .{own}{taken} => {{\n{before}            {whole}\n        }},"
                )
            };
        }
        if apart {
            tagged = format!(
                "    let tagged_: Option<{name}> = try {{ {name}.tagged_(value_)? }} catch {{ native_boundary.Mismatch {{ .. }} => Option.None }}\n    if move tagged_ is .Some(one_) {{ return one_ }}\n{others}    fail native_boundary.no_variant()\n}}\npriv fn {name}.tagged_(value_: native_boundary.Value) -> Option<{name}> fails {{ native_boundary.Mismatch }} {{\n{tagged}    .None\n"
            );
        } else {
            tagged = format!("{tagged}{others}    fail native_boundary.no_variant()\n");
        }
        (
            format!("@derive(Eq, Show)\npub enum {name} {{\n{declared}}}\n"),
            tagged,
            format!("    match it_ {{\n{written}    }}\n"),
        )
    }

    /// The service that a program provides for a trait. Rust knows an object by a number of the program.
    fn kept_by_rust(&self, name: &str, docs: &str, wanted: &[Wanted]) -> String {
        let mut functions = String::new();
        for function in wanted {
            let names = idents(
                function.arguments.iter().map(|(name, _)| &**name),
                &["key", "library", "std", "native_boundary"],
            );
            let arguments: String = (function.arguments.iter().zip(names))
                .map(|((_, kind), name)| format!(", {name}: {}", self.ty(kind)))
                .collect();
            let _ = writeln!(
                functions,
                "{}    fn {}(mut library: native_boundary.Library, key: u64{arguments}) -> {} fails {{ native_boundary.Declined }}",
                comment(&function.docs, "    "),
                word(snake(&function.name), &["forgotten"]),
                self.ty(&function.answer),
            );
        }
        format!(
            "{docs}/// Rust keeps such an object by a number that the program chose, and asks while a call of its service runs.\npub shareable service {name} {{\n{functions}    /// Rust let go of the object with this number.\n    fn forgotten(mut library: native_boundary.Library, key: u64)\n}}\n"
        )
    }

    /// Functions that answer what Rust asks of the objects it keeps for this service.
    fn asked(&self, interfaces: &BTreeMap<String, &[Wanted]>) -> String {
        let own = &self.own;
        let needs = interfaces.keys().cloned().collect::<Vec<_>>().join(", ");
        let (mut arms, mut out) = (String::new(), String::new());
        for (name, wanted) in interfaces {
            let kind = kind_number(name);
            for (at, function) in wanted.iter().enumerate() {
                let method = word(snake(&function.name), &["forgotten"]);
                let kinds: Vec<_> = function.arguments.iter().map(|(_, kind)| kind).collect();
                let reads = format!("{own}.{}_{method}_", snake(name));
                out += &self.arguments_of(&reads, &kinds);
                let given: String = (0..kinds.len()).map(|at| format!(", all_.{at}")).collect();
                let call = format!("{name}.{method}(mut asking_, key{given})?");
                let answer = match function.answer {
                    Kind::Nothing => {
                        format!("{{ {call}; Result.Ok(native_boundary.Value.Nothing) }}")
                    }
                    ref answer => format!(
                        "{{ let answer_ = {call}; Result.Ok({}) }}",
                        self.write(answer, "answer_", 0)
                    ),
                };
                let call = format!(
                    "try {answer} catch {{ native_boundary.Declined {{ reason }} => Result.Err(native_boundary.declined(reason)) }}"
                );
                let _ = write!(
                    arms,
                    "    if wanted_ is .Of {{ kind, key, function }} {{\n        if kind == {kind} && function == {at} {{\n            {}\n        }}\n    }}\n",
                    self.with_arguments(&reads, kinds.len(), "given_", &call, "return ")
                );
            }
            let _ = write!(
                arms,
                "    if wanted_ is .Forgotten {{ kind, key }} {{\n        if kind == {kind} {{ {name}.forgotten(mut asking_, key); return .Ok(.Nothing) }}\n    }}\n"
            );
        }
        format!(
            "{out}\n/// Answers what Rust asks of an object it keeps. Only generated code calls this.\npub fn {own}.asked_(mut asking_: native_boundary.Library, wanted_: native_boundary.Wanted, given_: native_boundary.Value) -> Result<native_boundary.Value, native_boundary.Declined> needs {{ {needs} }} {{\n{arms}    native_boundary.nobody(mut asking_, wanted_, given_)\n}}\n"
        )
    }

    /// The function that reads what Rust passes.
    fn arguments_of(&self, name: &str, kinds: &[&Kind]) -> String {
        if kinds.is_empty() {
            return String::new();
        }
        let count = kinds.len();
        let all: Vec<_> = kinds.iter().enumerate().collect();
        let read = list(&all, |(at, kind)| {
            self.read(
                kind,
                &format!("native_boundary.place(given_, {at}, {count})?"),
                0,
            )
        });
        let ty = list(kinds, |kind| self.ty(kind));
        // Only so does Blood tell a tuple of one from a value in brackets.
        let one = if count == 1 { "," } else { "" };
        format!(
            "\npriv fn {name}(given_: native_boundary.Value) -> Result<({ty}{one}), native_boundary.Declined> {{\n    try {{ Result.Ok(({read}{one})) }} catch {{ native_boundary.Mismatch {{ reason }} => Result.Err(native_boundary.declined(reason)) }}\n}}\n"
        )
    }

    /// Runs `call` with the arguments in `all_`, or declines ones that Blood cannot read.
    fn with_arguments(
        &self,
        name: &str,
        count: usize,
        given: &str,
        call: &str,
        first: &str,
    ) -> String {
        if count == 0 {
            return format!("{first}{call}");
        }
        format!(
            "{first}match {name}({given}) {{ .Ok(all_) => {call}, .Err(why_) => Result.Err(native_boundary.declined(why_.reason)) }}"
        )
    }

    fn function(&self, function: &Function<'_>) -> String {
        let Self {
            own,
            entry,
            types,
            needs,
            keeps,
            ..
        } = self;
        let method = function.method;
        let on = method.on.map(|object| type_name(&super::class(object)));
        let home = on.as_deref().unwrap_or(own);
        let name = word(snake(method.name), &OWN);
        // Two services can have functions of one name.
        let full = pascal(&format!("{home}_{}", method.name));
        let mut taken = ARGUMENTS.to_vec();
        taken.push("object");
        let names = idents(method.arguments.iter().map(|(name, ..)| *name), &taken);

        let mut out = String::new();
        let mut parameters = Vec::new();
        if let Some(on) = &on {
            parameters.push(format!("object: {on}"));
        }
        parameters.push("mut library: native_boundary.Library".to_owned());
        // How each function of the caller is asked, by its place.
        let mut asks = Vec::new();
        // What stands in the request before the call begins.
        let mut before = String::new();
        let mut singles = Vec::new();
        let mut lists = Vec::new();
        let mut values = Vec::new();
        let mut letters = method.takes.chars();
        let only_singles = {
            let mut letters = method.takes.chars();
            if on.is_some() {
                letters.next();
            }
            letters.all(|letter| letter == 'n')
        };
        if on.is_some() {
            letters.next();
            if only_singles {
                singles.push("library.owns(object.handle)?".to_owned());
            } else {
                values.push("native_boundary.Value.Object(object.handle)".to_owned());
            }
        }
        for (((_, kind, _), name), letter) in function.arguments.iter().zip(&names).zip(letters) {
            if let Kind::Function(arguments, value) = kind {
                let kinds: Vec<_> = arguments.iter().collect();
                let given: String = kinds
                    .iter()
                    .map(|kind| format!(", {}", self.ty(kind)))
                    .collect();
                parameters.push(format!(
                    "{name}: (mut native_boundary.Library{given}) -> {} fails E",
                    self.ty(value)
                ));
                let reads = format!("{home}.{name}_of_{}_", snake(method.name));
                out += &self.arguments_of(&reads, &kinds);
                let given: String = (0..kinds.len()).map(|at| format!(", all_.{at}")).collect();
                let call = format!("{name}(mut asking_{given})?");
                let call = match &**value {
                    Kind::Nothing => {
                        format!("{{ {call}; Result.Ok(native_boundary.Value.Nothing) }}")
                    }
                    value => format!(
                        "{{ let answer_ = {call}; Result.Ok({}) }}",
                        self.write(value, "answer_", 0)
                    ),
                };
                values.push(format!(
                    "native_boundary.Value.Whole((lent_ + {}).to_i64())",
                    asks.len()
                ));
                asks.push(self.with_arguments(&reads, kinds.len(), "given_", &call, ""));
                continue;
            }
            if let Some((interface, wanted)) = interface(self.classes, kind) {
                let kept = |key: &str| {
                    format!(
                        "native_boundary.Value.Whole(library.keep({}, {key}, {}).to_i64())",
                        kind_number(&interface),
                        wanted.len()
                    )
                };
                if matches!(kind, Kind::Maybe(_)) {
                    parameters.push(format!("{name}: Option<u64>"));
                    let _ = writeln!(
                        before,
                        "        let {name}_ = if {name} is .Some(key_) {{ {} }} else {{ native_boundary.Value.Nothing }}",
                        kept("key_")
                    );
                } else {
                    parameters.push(format!("{name}: u64"));
                    let _ = writeln!(before, "        let {name}_ = {}", kept(name));
                }
                values.push(format!("move {name}_"));
                continue;
            }
            parameters.push(format!("{name}: {}", self.borrowed(kind)));
            match (letter, kind) {
                ('n', kind) => singles.push(match kind {
                    Kind::Truth => format!("native_boundary.truth({name})"),
                    Kind::Number("f64") => name.clone(),
                    Kind::Number("u64" | "usize") => format!("native_boundary.exact_u64({name})?"),
                    Kind::Number("i64" | "isize") => format!("native_boundary.exact_i64({name})?"),
                    _ => format!("{name}.to_f64()"),
                }),
                ('a', Kind::Memory(array)) => {
                    let (_, width, bits, _) = memory(array);
                    lists.push(if *array == "Uint8Array" {
                        format!("{name}.to_vec()")
                    } else {
                        format!("native_boundary.memory({name}, {width}, {{ one_ => {bits} }})")
                    });
                }
                (_, kind) => values.push(self.write(kind, name, 0)),
            }
        }

        let rest = format!(
            "library.request(native_boundary.Value.List([{}]))?",
            values.join(", ")
        );
        let request = if method.takes == "t" {
            format!("std.bytes.of_str({})", names[0])
        } else if only_singles {
            format!("native_boundary.doubles([{}])", singles.join(", "))
        } else if lists.is_empty() {
            rest
        } else {
            let rest = if values.is_empty() {
                "[]".to_owned()
            } else {
                rest
            };
            format!("native_boundary.beside([{}], {rest})", lists.join(", "))
        };
        // Whoever keeps objects of the program can ask one during any call.
        let waits = method.later || !asks.is_empty() || *keeps;
        let number = function.number;
        let ended = if waits {
            let way = match (method.later, method.ends_itself) {
                (false, _) => "Aside",
                (_, true) => "EndsItself",
                _ => "Later",
            };
            format!(
                "        let ended_ = library.wait({types}, {number}, move request_, .{way}, lent_, [{}], {})?\n",
                self.kinds,
                self.asker(&asks)
            )
        } else {
            format!("        let ended_ = library.call({types}, {number}, request_)?\n")
        };

        let mut fails = vec!["native_boundary.Failed".to_owned()];
        let mut failed = String::new();
        if let Some(error) = &function.error {
            let (ty, made) = match error {
                Kind::Class { name, .. } => {
                    let name = type_name(name);
                    (name.clone(), self.read(error, "value_", 0))
                }
                error => {
                    let ty = format!("{full}Failed");
                    let _ = write!(
                        out,
                        "\n/// What `{home}.{name}` fails with.\n@derive(Eq, Show)\npub struct {ty} {{ value: {} }}\n",
                        self.ty(error)
                    );
                    let made = format!("{ty} {{ value: {} }}", self.read(error, "value_", 0));
                    (ty, made)
                }
            };
            failed = format!(
                "        if ended_.outcome == 1 {{\n            let value_ = library.received(move ended_)?\n            let error_: {ty} = {}\n            fail error_\n        }}\n",
                caught(&made)
            );
            fails.insert(0, ty);
        }
        if !asks.is_empty() {
            fails.push("E".to_owned());
        }
        let (returns, answer, extra) = self.answer(function, home, &full);
        out += &extra;
        let arrow = if returns == "()" {
            String::new()
        } else {
            format!(" -> {returns}")
        };
        let lent = if waits {
            format!("        let lent_ = library.lend({})\n", asks.len())
        } else {
            String::new()
        };
        let _ = write!(
            out,
            "\n{}pub fn {home}.{name}({}){arrow} needs {{ {needs} }} fails {{ {} }} {{\n    provide {{ {entry}.Named }} {{\n{lent}{before}        let request_ = {request}\n{ended}{failed}{answer}    }}\n}}\n",
            comment(&method.docs.join("\n"), ""),
            parameters.join(", "),
            fails.join(", ")
        );
        out
    }

    /// The closure that finds the function Rust asks for.
    fn asker(&self, asks: &[String]) -> String {
        let others = if self.keeps {
            format!("{}.asked_(mut asking_, wanted_, given_)", self.own)
        } else {
            "native_boundary.nobody(mut asking_, wanted_, given_)".to_owned()
        };
        let mut out = String::from("{ asking_, wanted_, given_ =>\n            ");
        for (at, ask) in asks.iter().enumerate() {
            let _ = write!(
                out,
                "if wanted_ == native_boundary.Wanted.Lent({at}) {{\n                {ask}\n            }} else "
            );
        }
        if asks.is_empty() {
            format!("{{ asking_, wanted_, given_ => {others} }}")
        } else {
            out + &format!("{{ {others} }}\n        }}")
        }
    }

    /// What a function returns, the statements that make it of `ended_`, and declarations it needs.
    fn answer(&self, function: &Function<'_>, home: &str, full: &str) -> (String, String, String) {
        let Self {
            entry,
            types,
            needs,
            ..
        } = self;
        let line = |text: String| format!("        {text}\n");
        let none = String::new();
        match (function.method.returns, &function.value) {
            ('0', _) => ("()".to_owned(), line("()".to_owned()), none),
            ('n', kind) => {
                let made = match kind {
                    Kind::Truth => "ended_.number() != 0.0".to_owned(),
                    Kind::Number("f64") => "ended_.number()".to_owned(),
                    Kind::Number("f32") => "ended_.number().to_f32()".to_owned(),
                    // Blood refuses to turn a number into what it already is.
                    Kind::Number("u64" | "usize") => "ended_.number().to_u64()".to_owned(),
                    Kind::Number("i64" | "isize") => "ended_.number().to_i64()".to_owned(),
                    Kind::Number(name) if name.starts_with('i') => {
                        format!("ended_.number().to_i64().to_{}()", number(name))
                    }
                    Kind::Number(name) => format!("ended_.number().to_u64().to_{}()", number(name)),
                    _ => none.clone(),
                };
                (self.ty(kind), line(made), none)
            }
            ('t', _) => ("str".to_owned(), line("ended_.text()?".to_owned()), none),
            ('a', Kind::Memory(array)) => (self.ty(&function.value), line(numbers(array)), none),
            ('o', Kind::Maybe(object)) => {
                let Kind::Kept(name) = &**object else {
                    return (none.clone(), none.clone(), none);
                };
                let name = type_name(name);
                (
                    format!("Option<{name}>"),
                    line(format!(
                        "if ended_.number() == 0.0 {{ Option.None }} else {{ Option.Some({name} {{ handle: library.handle(ended_) }}) }}"
                    )),
                    none,
                )
            }
            ('o', Kind::Kept(name)) => {
                let name = type_name(name);
                let made = format!("{name} {{ handle: library.handle(ended_) }}");
                (name, line(made), none)
            }
            ('s', _) => {
                let ty = format!("{full}Stream");
                let made = format!("{ty} {{ handle: library.handle(ended_) }}");
                let Some((number, kind, batch)) = &function.read else {
                    return (ty, line(made), none);
                };
                let batch_ty = self.ty(batch);
                let next = if let ('a', Kind::Memory(array)) = (kind, batch) {
                    line(format!("Option.Some({})", numbers(array)))
                } else {
                    line("let value_ = library.received(move ended_)?".to_owned())
                        + &line(format!(
                            "Option.Some({})",
                            caught(&self.read(batch, "value_", 0))
                        ))
                };
                let declared = format!(
                    "\n/// What `{home}.{}` produces. Close it once nobody reads on.\npub linear struct {ty} {{ priv handle: native_boundary.Handle }}\n\n/// Everything that is ready, at least one, or none at the end.\npub fn {ty}.next(stream: {ty}, mut library: native_boundary.Library) -> Option<{batch_ty}> needs {{ {needs} }} fails {{ native_boundary.Failed }} {{\n    provide {{ {entry}.Named }} {{\n        let lent_ = library.lend(0)\n        let request_ = native_boundary.doubles([library.owns(stream.handle)?])\n        let ended_ = library.wait({types}, {number}, move request_, .Later, lent_, [{}], {})?\n        if ended_.outcome == 1 {{ return .None }}\n{next}    }}\n}}\n{}",
                    word(snake(function.method.name), &OWN),
                    self.kinds,
                    self.asker(&[]),
                    close(&ty, "stream", entry)
                );
                (ty, line(made), declared)
            }
            (_, kind) => {
                let received = line("let value_ = library.received(move ended_)?".to_owned());
                let read = caught(&self.read(kind, "value_", 0));
                // One that is the whole answer has nobody else to close it.
                let (ty, made) = match kind {
                    Kind::Kept(name) => (
                        type_name(name),
                        line(format!("let object_ = {read}")) + &line("object_.take()".to_owned()),
                    ),
                    Kind::Maybe(some) if matches!(**some, Kind::Kept(_)) => {
                        let Kind::Kept(name) = &**some else {
                            return (none.clone(), none.clone(), none);
                        };
                        (
                            format!("Option<{}>", type_name(name)),
                            line(format!("let object_ = {read}"))
                                + &line("match object_ { .Some(one_) => Option.Some(one_.take()), .None => Option.None }".to_owned()),
                        )
                    }
                    kind => (self.ty(kind), line(read)),
                };
                (ty, received + &made, none)
            }
        }
    }
}

/// A list and a map already stand between a struct and itself.
fn unboxed(kind: &Kind) -> Kind {
    match kind {
        Kind::Class { name, .. } => Kind::Class {
            name: name.clone(),
            lazy: false,
        },
        kind => kind.clone(),
    }
}

/// The functions of an object that the program implements, if this is one.
fn interface<'a>(
    classes: &'a BTreeMap<String, Class>,
    kind: &Kind,
) -> Option<(String, &'a [Wanted])> {
    let kind = match kind {
        Kind::Maybe(some) => some,
        kind => kind,
    };
    let Kind::Class { name, .. } = kind else {
        return None;
    };
    match &classes.get(name)?.holds {
        Holds::Interface(wanted) => Some((type_name(name), wanted)),
        _ => None,
    }
}

fn numbers(array: &str) -> String {
    let (_, width, _, back) = memory(array);
    if array == "Uint8Array" {
        "ended_.bytes".to_owned()
    } else {
        format!("native_boundary.from_memory(ended_.bytes, {width}, {{ bits_ => {back} }})")
    }
}

/// Reading fails after the function ran, so what the value brought is closed and the caller told.
fn caught(read: &str) -> String {
    // Blood refuses to catch what cannot happen.
    if !read.contains("?") {
        return read.to_owned();
    }
    format!(
        "try {{ {read} }} catch {{ native_boundary.Mismatch {{ reason }} => fail library.unreadable(value_, reason) }}"
    )
}

fn close(ty: &str, name: &str, entry: &str) -> String {
    format!(
        "pub fn {ty}.close(move {name}: {ty}, mut library: native_boundary.Library) needs {{ {entry} }} {{\n    let {ty} {{ handle }} = move {name}\n    provide {{ {entry}.Named }} {{ library.release(handle) }}\n}}\n"
    )
}

/// A text that the value owns.
fn text(wire: &str) -> String {
    format!("{}.clone()", quoted(wire))
}

fn variants<'a>(constants: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut taken = HashSet::new();
    constants
        .map(|constant| unique(pascal(&constant.to_lowercase()), &mut taken))
        .collect()
}

/// An enum without data: each variant with its docs, when it is meant and what it becomes.
fn constants<'a>(
    name: &str,
    all: impl Iterator<Item = (&'a String, &'a str, String, String)>,
) -> (String, String, String) {
    let (mut declared, mut read, mut written) = (String::new(), String::new(), String::new());
    for (own, docs, when, value) in all {
        let _ = writeln!(declared, "{}    {own}", comment(docs, "    "));
        let _ = writeln!(read, "    if {when} {{ return .{own} }}");
        let _ = writeln!(written, "        .{own} => {value},");
    }
    (
        format!("@derive(Copy, Eq, Show, Hash)\npub enum {name} {{\n{declared}}}\n"),
        format!("{read}    fail native_boundary.no_variant()\n"),
        format!("    match it_ {{\n{written}    }}\n"),
    )
}

/// Two services of one library can keep objects of the same trait, so the name alone decides.
fn kind_number(name: &str) -> u32 {
    name.bytes().fold(0x811c_9dc5, |hash: u32, byte| {
        (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193)
    })
}

pub(super) fn print(
    service: &Service,
    name: &str,
    functions: &[Function<'_>],
    classes: &BTreeMap<String, Class>,
    written: &mut Written,
) {
    let own = type_name(name);
    let mut printer = Printer {
        classes,
        entry: format!("{own}Entry"),
        own,
        types: format!("{:.1}", service.types),
        needs: String::new(),
        keeps: false,
        kinds: String::new(),
    };
    for (name, class) in classes {
        written.add(name, "blood", &printer.class(class));
    }
    let interfaces: BTreeMap<String, &[Wanted]> = functions
        .iter()
        .flat_map(|function| &function.arguments)
        .filter_map(|(_, kind, _)| interface(classes, kind))
        .collect();
    printer.keeps = !interfaces.is_empty();
    let kinds: Vec<_> = interfaces.keys().map(|name| kind_number(name)).collect();
    printer.kinds = list(&kinds, u32::to_string);
    printer.needs = std::iter::once(&printer.entry)
        .chain(interfaces.keys())
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    let Printer { own, entry, .. } = &printer;
    let of = |on: Option<&str>| -> String {
        functions
            .iter()
            .filter(|function| function.method.on == on)
            .map(|function| printer.function(function))
            .collect()
    };
    for object in &service.classes {
        let ty = type_name(&super::class(object));
        written.add(
            &ty,
            "blood",
            &format!(
                "/// Lives in Rust. The compiler refuses a program that forgets to close one.\npub linear struct {ty} {{ priv handle: native_boundary.Handle }}\n\n/// Names one inside another value. It does not keep the object open. One that came from Rust stays open until somebody takes and closes it.\n@derive(Copy, Eq, Show)\npub struct {ty}Ref {{ priv handle: native_boundary.Handle }}\npub fn {ty}Ref.from_value(value_: native_boundary.Value) -> {ty}Ref fails {{ native_boundary.Mismatch }} {{ {ty}Ref {{ handle: native_boundary.handle_of(value_)? }} }}\n/// Take over one that Rust answered with. Do this once.\npub fn {ty}Ref.take(it_: {ty}Ref) -> {ty} {{ {ty} {{ handle: it_.handle }} }}\npub fn {ty}.reference(object: {ty}) -> {ty}Ref {{ {ty}Ref {{ handle: object.handle }} }}\n{}{}",
                close(&ty, "object", entry),
                of(Some(object))
            ),
        );
    }
    let asked = if printer.keeps {
        printer.asked(&interfaces)
    } else {
        String::new()
    };
    written.add(
        name,
        "blood",
        &format!(
            "/// The one C function of this service. Its name changes with every signature, so a program never links another build. Any thread may call it.\npub shareable extern service {entry} {{\n    fn enter(call: u32, @ptr request: [u8], length: u32, @ptr mut reply: [u8], capacity: u32) -> f64 = {}\n}}\nlayer {entry}.Named: native_boundary.Entry needs {{ {entry} }} {{\n    fn enter(call: u32, request: [u8], mut reply: [u8]) -> f64 {{\n        {entry}.enter(call, request, request.len().to_u32(), mut reply, reply.len().to_u32())\n    }}\n}}\n\n{}pub struct {own} {{}}\n\n/// Every service of the same Rust library can use it.\npub fn {own}.open_library() -> native_boundary.Library needs {{ {entry} }} fails {{ native_boundary.Failed }} {{\n    provide {{ {entry}.Named }} {{ native_boundary.Library.open()? }}\n}}\n/// Let Rust drop everything it keeps for this library.\npub fn {own}.close_library(move library: native_boundary.Library) needs {{ {entry} }} {{\n    provide {{ {entry}.Named }} {{ library.close() }}\n}}\n{asked}{}",
            quoted(service.symbol),
            comment(&service.docs.join("\n"), ""),
            of(None)
        ),
    );
}
