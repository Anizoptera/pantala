//! What Kotlin and Java say in the same words.

use super::{Kind, Part};
use crate::types::{escape, service::Method, tree::Tagging};

/// One value a class holds.
pub(super) struct Member {
    pub name: String,
    pub docs: String,
    pub kind: Kind,
}

/// The only value of a variant.
pub(super) fn only(kind: &Kind) -> Member {
    Member {
        name: "value".to_owned(),
        docs: String::new(),
        kind: kind.clone(),
    }
}

/// The values of a tuple.
pub(super) fn places(kinds: &[Kind]) -> Vec<Member> {
    let member = |(index, kind): (usize, &Kind)| Member {
        name: place(index),
        docs: String::new(),
        kind: kind.clone(),
    };
    kinds.iter().enumerate().map(member).collect()
}

/// The method of `ChoiceCodec` that finds the variant, and its arguments before the variants.
pub(super) fn tagging(tagging: &Tagging, variants: &str) -> (&'static str, String) {
    let (how, names) = match tagging {
        Tagging::External | Tagging::Untagged => return ("external", String::new()),
        Tagging::Internal { tag } => ("internal", quoted(tag)),
        Tagging::Adjacent { tag, content } => {
            ("adjacent", format!("{}, {}", quoted(tag), quoted(content)))
        }
    };
    let comma = if variants.is_empty() { "" } else { "," };
    (how, names + comma)
}

/// What the author says to use instead, if the comment calls the thing deprecated.
pub(super) fn deprecated<'a>(docs: &[&'a str]) -> Option<&'a str> {
    let tag = docs
        .iter()
        .find_map(|line| line.trim_start().strip_prefix("@deprecated"));
    tag.map(str::trim)
}

/// A comment, or nothing. `indent` stands before each line.
pub(super) fn comment(docs: &str, indent: &str) -> String {
    let docs = docs.trim();
    if docs.is_empty() {
        return String::new();
    }
    // A path such as `src/**/*.rs` ends a comment, and in Kotlin it also opens another one inside.
    // Java looks for `\uXXXX` in comments too, so it refuses to compile one about `C:\users`.
    let docs = docs
        .replace("*/", "*&#47;")
        .replace("/*", "/&#42;")
        .replace("\\u", "&#92;u");
    let lines: Vec<_> = docs
        .lines()
        .map(|line| line.strip_prefix(' ').unwrap_or(line))
        // Java demands an annotation beside the tag, and Kotlin does not know the tag.
        .map(|line| match line.strip_prefix("@deprecated") {
            Some(instead) => format!("Deprecated.{instead}"),
            None => line.to_owned(),
        })
        .collect();
    if let [only] = &lines[..] {
        return format!("{indent}/** {only} */\n");
    }
    let mut out = format!("{indent}/**\n");
    for line in lines {
        out.push_str(format!("{indent} * {line}").trim_end());
        out.push('\n');
    }
    out + indent + " */\n"
}

/// How a function takes its arguments, as `Call` in the Java runtime reads it.
pub(super) fn flags(method: &Method) -> &'static str {
    if method.ends_itself {
        "nativeboundary.Call.ENDS_ITSELF"
    } else {
        "0"
    }
}

/// The values a tuple of this length has a class for.
pub(super) fn tuple(length: usize) -> Option<(&'static str, &'static str)> {
    match length {
        2 => Some(("Two", "two")),
        3 => Some(("Three", "three")),
        4 => Some(("Four", "four")),
        _ => None,
    }
}

/// The name of the value at this place in a tuple.
pub(super) fn place(index: usize) -> String {
    match index {
        0 => "first".to_owned(),
        1 => "second".to_owned(),
        2 => "third".to_owned(),
        3 => "fourth".to_owned(),
        _ => format!("value{}", index + 1),
    }
}

/// The codec of a kind. The words are the same in both languages, apart from one that has to wait.
pub(super) fn codec(kind: &Kind, lazy: &impl Fn(&str) -> String) -> String {
    let inner = |kind: &Kind| codec(kind, lazy);
    let of = |name: &str| format!("nativeboundary.Codecs.{name}");
    match kind {
        Kind::Nothing => of("NOTHING"),
        Kind::Truth => of("BOOL"),
        Kind::Number(name) => of(match *name {
            "u8" => "U8",
            "i8" => "I8",
            "u16" => "U16",
            "i16" => "I16",
            "u32" => "U32",
            "i32" => "I32",
            "u64" | "usize" => "U64",
            "i64" | "isize" => "I64",
            "u128" | "i128" => "WIDE",
            "f32" => "F32",
            _ => "F64",
        }),
        Kind::Text => of("TEXT"),
        Kind::Big => of("BIG"),
        Kind::Bytes => of("BYTES"),
        Kind::Json => of("ANY"),
        Kind::Class { name, lazy: true } => lazy(name),
        Kind::Class { name, .. } => format!("{name}.CODEC"),
        Kind::Kept(name) => format!("{name}.CODEC"),
        Kind::Maybe(some) => format!("nativeboundary.Codecs.option({})", inner(some)),
        Kind::List(element) => format!("nativeboundary.Codecs.list({})", inner(element)),
        Kind::Map(key, value) => {
            format!(
                "nativeboundary.Codecs.map({}, {})",
                inner(key),
                inner(value)
            )
        }
        Kind::Outcome(value, error) => {
            format!(
                "nativeboundary.Codecs.outcome({}, {})",
                inner(value),
                inner(error)
            )
        }
        Kind::Tuple(parts) => {
            let name = tuple(parts.len()).map_or("many", |(_, name)| name);
            format!("nativeboundary.Tuples.{name}({})", list(parts, inner))
        }
        Kind::Memory(name) => of(match *name {
            "Uint8Array" => "U8S",
            "Int8Array" => "I8S",
            "Uint16Array" => "U16S",
            "Int16Array" => "I16S",
            "Uint32Array" => "U32S",
            "Int32Array" => "I32S",
            "Float32Array" => "F32S",
            _ => "F64S",
        }),
        // Only its number crosses.
        Kind::Stream(_) => of("NOTHING"),
        Kind::Function(arguments, value) => {
            let mut all = vec![inner(value)];
            all.extend(arguments.iter().map(inner));
            format!("nativeboundary.Passed.codec({})", all.join(", "))
        }
    }
}

pub(super) fn list<T>(items: &[T], print: impl FnMut(&T) -> String) -> String {
    items.iter().map(print).collect::<Vec<_>>().join(", ")
}

/// The arguments of `new RecordCodec`.
pub(super) fn record_parts(parts: &[Part], new: &str, lazy: &impl Fn(&str) -> String) -> String {
    list(parts, |part| {
        let mut flags = Vec::new();
        for (set, name) in [
            (matches!(part.kind, Kind::Maybe(_)), "MAYBE"),
            (part.omit, "OMIT"),
            (part.flat, "FLAT"),
        ] {
            if set {
                flags.push(name);
            }
        }
        let kind = match &part.kind {
            Kind::Maybe(some) if part.flat => some,
            kind => kind,
        };
        let codec = match kind {
            Kind::Map(_, value) if part.flat => {
                format!("nativeboundary.RecordCodec.rest({})", codec(value, lazy))
            }
            Kind::Json if part.flat => {
                "nativeboundary.RecordCodec.rest(nativeboundary.Codecs.ANY)".to_owned()
            }
            kind => codec(kind, lazy),
        };
        let part_type = "nativeboundary.RecordCodec.Part";
        // Bits that never overlap, so a sum joins them in both languages.
        let flags = match flags[..] {
            [] => "0".to_owned(),
            _ => list(&flags, |name| format!("{part_type}.{name}")).replace(", ", " + "),
        };
        format!(
            "\n    {new}{part_type}({}, {codec}, {flags})",
            quoted(&part.wire)
        )
    })
}

pub(super) fn quoted(text: &str) -> String {
    // Java and Kotlin escape as JavaScript does, and Kotlin fills in what follows a dollar sign.
    format!("\"{}\"", escape(text).replace('$', "\\u0024"))
}
