//! Kotlin for the JVM and Android. Only a service with async functions needs `kotlinx.coroutines`.

use std::{collections::BTreeMap, fmt::Write as _};

use super::{
    Case, Class, Function, Holds, Inside, Kind, Part, Written, entry_note,
    interface::in_kotlin,
    words::{
        Member, codec, comment, deprecated, flags, list, only, places, quoted, record_parts,
        tagging, tuple,
    },
};
use crate::types::{service::Service, tree::Tagging};

pub(super) const KEYWORDS: [&str; 29] = [
    "as",
    "break",
    "class",
    "continue",
    "do",
    "else",
    "false",
    "for",
    "fun",
    "if",
    "in",
    "interface",
    "is",
    "null",
    "object",
    "package",
    "return",
    "super",
    "this",
    "throw",
    "true",
    "try",
    "typealias",
    "typeof",
    "val",
    "var",
    "when",
    "while",
    "_",
];

pub(super) fn word(name: &str) -> String {
    if KEYWORDS.contains(&name) {
        format!("`{name}`")
    } else {
        name.to_owned()
    }
}

pub(super) fn ty(kind: &Kind) -> String {
    match kind {
        Kind::Nothing => "Unit".to_owned(),
        Kind::Truth => "Boolean".to_owned(),
        Kind::Number(name) => match *name {
            "i8" => "Byte",
            "i16" => "Short",
            "u8" | "u16" | "i32" => "Int",
            "f32" => "Float",
            "f64" => "Double",
            "u128" | "i128" => "java.math.BigInteger",
            _ => "Long",
        }
        .to_owned(),
        Kind::Text => "String".to_owned(),
        Kind::Big => "java.math.BigInteger".to_owned(),
        Kind::Bytes => "ByteArray".to_owned(),
        Kind::Json => "Any?".to_owned(),
        Kind::Class { name, .. } => name.clone(),
        Kind::Kept(name) => name.clone(),
        Kind::Maybe(some) if **some == Kind::Json => "Any?".to_owned(),
        Kind::Maybe(some) => format!("{}?", ty(some)),
        Kind::List(element) => format!("List<{}>", inside(element)),
        Kind::Map(key, value) => format!("Map<{}, {}>", inside(key), inside(value)),
        Kind::Outcome(value, error) => {
            format!(
                "nativeboundary.Outcome<{}, {}>",
                inside(value),
                inside(error)
            )
        }
        Kind::Tuple(parts) => match tuple(parts.len()) {
            Some((name, _)) => format!("nativeboundary.Tuples.{name}<{}>", list(parts, inside)),
            None => "List<Any?>".to_owned(),
        },
        Kind::Memory(name) => match *name {
            "Uint8Array" | "Int8Array" => "ByteArray",
            "Int16Array" => "ShortArray",
            "Uint16Array" | "Int32Array" => "IntArray",
            "Uint32Array" => "LongArray",
            "Float32Array" => "FloatArray",
            _ => "DoubleArray",
        }
        .to_owned(),
        Kind::Stream(item) => format!("nativeboundary.RustStream<{}>", inside(item)),
        Kind::Function(..) => "nativeboundary.Passed".to_owned(),
    }
}

/// Between angle brackets, where the runtime has null for nothing.
fn inside(kind: &Kind) -> String {
    match kind {
        Kind::Nothing => "Void?".to_owned(),
        kind => ty(kind),
    }
}

pub(super) fn lazy(name: &str) -> String {
    format!(
        "object : nativeboundary.Codecs.Later<{name}>() {{ override fun whole(): nativeboundary.Codec<{name}> = {name}.CODEC }}"
    )
}

fn members(parts: &[Part]) -> Vec<Member> {
    let member = |part: &Part| Member {
        name: word(&part.ident),
        docs: part.docs.clone(),
        kind: part.kind.clone(),
    };
    parts.iter().map(member).collect()
}

/// A class with these values. One without any is an object.
fn data(name: &str, members: &[Member], base: &str, indent: &str, codec: Option<String>) -> String {
    let codec = codec.map(|codec| {
        format!("{indent}  @JvmField val CODEC: nativeboundary.Codec<{name}> = {codec}\n")
    });
    if members.is_empty() {
        let body = codec
            .map(|codec| format!(" {{\n{codec}{indent}}}"))
            .unwrap_or_default();
        return format!("{indent}data object {name}{base}{body}\n");
    }
    let mut out = format!("{indent}data class {name}(\n");
    for member in members {
        out += &comment(&member.docs, &format!("{indent}  "));
        let default = if matches!(member.kind, Kind::Maybe(_)) {
            " = null"
        } else {
            ""
        };
        // The getter of a `class` would replace the one every object has.
        let getter = if member.name == "`class`" {
            "@get:JvmName(\"getClass_\") "
        } else {
            ""
        };
        let _ = writeln!(
            out,
            "{indent}  {getter}val {}: {}{default},",
            member.name,
            ty(&member.kind)
        );
    }
    out += &format!("{indent}){base}");
    // Kotlin compares the arrays in a data class by where they lie.
    fn has_array(kind: &Kind) -> bool {
        match kind {
            Kind::Bytes => true,
            Kind::Maybe(a) | Kind::List(a) => has_array(a),
            Kind::Map(_, a) => has_array(a),
            _ => false,
        }
    }
    let mut body = String::new();
    if members.iter().any(|m| has_array(&m.kind)) {
        let same = members
            .iter()
            .map(|m| format!(" && nativeboundary.Same.same(this.{0}, other.{0})", m.name));
        let _ = write!(
            body,
            "{indent}  override fun equals(other: Any?): Boolean = other is {name}{}\n\n{indent}  override fun hashCode(): Int = nativeboundary.Same.hash({})\n",
            same.collect::<String>(),
            list(members, |m| m.name.clone())
        );
    }
    if let Some(codec) = codec {
        let _ = write!(
            body,
            "{indent}  companion object {{\n  {codec}{indent}  }}\n"
        );
    }
    if body.is_empty() {
        out + "\n"
    } else {
        format!("{out} {{\n{body}{indent}}}\n")
    }
}

pub(super) fn cast(index: &mut usize, kind: &Kind, from: &str) -> String {
    *index += 1;
    match ty(kind).as_str() {
        "Any?" => format!("{from}[{}]", *index - 1),
        // The runtime has null for nothing.
        "Unit" => "Unit".to_owned(),
        ty => format!("{from}[{}] as {ty}", *index - 1),
    }
}

/// A codec that makes one of these and takes it apart without an object for each number.
fn record_codec(name: &str, arguments: &str, members: &[Member]) -> String {
    let mut at = 0..;
    let made = list(members, |m| {
        let at = at.next().unwrap_or_default();
        match &*ty(&m.kind) {
            "Long" => format!("fields.whole({at})"),
            narrow @ ("Byte" | "Short" | "Int") => format!("fields.whole({at}).to{narrow}()"),
            "Double" => format!("fields.number({at})"),
            "Float" => format!("fields.number({at}).toFloat()"),
            "Boolean" => format!("fields.truth({at})"),
            "Any?" => format!("fields.value({at})"),
            // The runtime has null for nothing.
            "Unit" => "Unit".to_owned(),
            ty => format!("fields.value({at}) as {ty}"),
        }
    });
    let made = if members.is_empty() {
        name.to_owned()
    } else {
        format!("{name}({made})")
    };
    let taken: String = members
        .iter()
        .enumerate()
        .map(|(at, m)| {
            let value = match &*ty(&m.kind) {
                "Unit" => "null".to_owned(),
                "Byte" | "Short" | "Int" => format!("value.{}.toLong()", m.name),
                _ => format!("value.{}", m.name),
            };
            format!("\n        put(to, {at}, {value})")
        })
        .collect();
    format!(
        "object : nativeboundary.RecordCodec<{name}>({arguments}) {{
      @Suppress(\"UNCHECKED_CAST\")
      override fun make(fields: nativeboundary.Fields): {name} = {made}

      override fun take(value: {name}, to: nativeboundary.ValueWriter) {{{taken}
      }}
    }}"
    )
}

fn tuple_codec(name: &str, arguments: &str, members: &[Member]) -> String {
    let mut index = 0;
    let made = list(members, |m| cast(&mut index, &m.kind, "fields"));
    let made = if members.is_empty() {
        name.to_owned()
    } else {
        format!("{name}({made})")
    };
    let taken = list(members, |m| match m.kind {
        Kind::Nothing => "null".to_owned(),
        _ => format!("value.{}", m.name),
    });
    format!(
        "object : nativeboundary.TupleCodec<{name}>({arguments}) {{
      @Suppress(\"UNCHECKED_CAST\")
      override fun make(fields: Array<Any?>): {name} = {made}

      override fun take(value: {name}): Array<Any?> = arrayOf({taken})
    }}"
    )
}

fn wrapped(name: &str, kind: &Kind) -> String {
    let (made, taken) = match ty(kind).as_str() {
        "Any?" => ("inside".to_owned(), "value.value"),
        "Unit" => ("Unit".to_owned(), "null"),
        ty => (format!("inside as {ty}"), "value.value"),
    };
    format!(
        "object : nativeboundary.WrappedCodec<{name}>({}) {{
      @Suppress(\"UNCHECKED_CAST\")
      override fun make(inside: Any?): {name} = {name}({made})

      override fun take(value: {name}): Any? = {taken}
    }}",
        codec(kind, &lazy)
    )
}

fn class(class: &Class) -> String {
    let name = &class.name;
    let docs = comment(&class.docs, "");
    let made = |codec: String, members: &[Member]| {
        docs.clone() + &data(name, members, "", "", Some(codec))
    };
    match &class.holds {
        Holds::Record(parts) => {
            let members = members(parts);
            let arguments = record_parts(parts, "", &lazy);
            made(record_codec(name, &arguments, &members), &members)
        }
        Holds::Tuple(kinds) => {
            let members = places(kinds);
            let codecs = list(kinds, |kind| codec(kind, &lazy));
            made(tuple_codec(name, &codecs, &members), &members)
        }
        Holds::Named(all) => {
            let constants = list(all, |(name, _, docs)| {
                format!("\n{}  {name}", comment(docs, "  "))
            });
            let wires = list(all, |(_, wire, _)| quoted(wire));
            constants_enum(name, &docs, &constants, "named", &wires)
        }
        Holds::Numbered(all) => {
            let constants = list(all, |(name, _)| format!("\n  {name}"));
            let wires = list(all, |(_, number)| format!("{number}L"));
            constants_enum(name, &docs, &constants, "numbered", &wires)
        }
        Holds::Choice(how, cases) => choice(name, &docs, how, cases),
        Holds::Interface(wanted) => in_kotlin(name, &docs, wanted),
    }
}

fn constants_enum(name: &str, docs: &str, constants: &str, how: &str, wires: &str) -> String {
    format!(
        "{docs}enum class {name} {{{constants};

  companion object {{
    @JvmField val CODEC: nativeboundary.Codec<{name}> =
      nativeboundary.ConstantCodec.{how}(values(), {wires})
  }}
}}\n"
    )
}

fn choice(name: &str, docs: &str, how: &Tagging, cases: &[Case]) -> String {
    let mut classes = String::new();
    let base = format!(" : {name}");
    let variants = list(cases, |case| {
        let own = &case.class;
        let wire = quoted(&case.wire);
        let tail = if case.untagged { ".untagged()" } else { "" };
        classes.push('\n');
        classes.push_str(&comment(&case.docs, "  "));
        let (members, codec) = match &case.inside {
            Inside::Nothing => {
                classes.push_str(&data(own, &[], &base, "  ", None));
                return format!(
                    "\n      nativeboundary.ChoiceCodec.Variant.alone({wire}, {own}){tail}"
                );
            }
            Inside::One(kind) => (vec![only(kind)], wrapped(own, kind)),
            Inside::Tuple(kinds) => {
                let members = places(kinds);
                let codecs = list(kinds, |kind| codec(kind, &lazy));
                let codec = tuple_codec(own, &codecs, &members);
                (members, codec)
            }
            Inside::Record(parts) => {
                let members = members(parts);
                let codec = record_codec(own, &record_parts(parts, "", &lazy), &members);
                (members, codec)
            }
        };
        classes.push_str(&data(own, &members, &base, "  ", None));
        format!(
            "\n      nativeboundary.ChoiceCodec.Variant.with({wire}, {own}::class.java, {codec}){tail}"
        )
    });
    let (how, first) = tagging(how, &variants);
    format!(
        "{docs}sealed interface {name} {{{classes}
  companion object {{
    @JvmField val CODEC: nativeboundary.Codec<{name}> =
      nativeboundary.ChoiceCodec.{how}<{name}>({first}{variants})
  }}
}}\n"
    )
}

/// The constants a service or class keeps to itself, and its methods.
fn methods(functions: &[&Function<'_>], on: Option<&str>) -> (String, String) {
    let (mut constants, mut out) = (String::new(), String::new());
    for function in functions {
        let method = function.method;
        let answer = match &function.error {
            Some(error) => format!(
                "nativeboundary.Outcome<{}, {}>",
                inside(&function.value),
                inside(error)
            ),
            None => inside(&function.value),
        };
        let mut codecs: Vec<_> = on.map(|_| "CODEC".to_owned()).into_iter().collect();
        codecs.extend(
            function
                .arguments
                .iter()
                .map(|(_, kind, _)| codec(kind, &lazy)),
        );
        let _ = write!(
            constants,
            "    private val {} = nativeboundary.Call<{answer}>(\n      {}, {}, \"{}\", '{}', {}, {}, {}{})",
            function.constant,
            function.number,
            quoted(method.name),
            method.takes,
            method.returns,
            codec(function.read_value(), &lazy),
            (function.error.as_ref()).map_or("null".to_owned(), |error| codec(error, &lazy)),
            flags(method),
            codecs
                .iter()
                .map(|codec| format!(",\n      {codec}"))
                .collect::<String>()
        );
        if let Some((number, kind, batch)) = &function.read {
            let _ = write!(
                constants,
                ".streaming({number}, '{kind}', {})",
                codec(batch, &lazy)
            );
        }
        constants.push('\n');

        let mut taken = Vec::new();
        let mut given: Vec<_> = on
            .map(|_| "this@".to_owned() + on.unwrap_or_default())
            .into_iter()
            .collect();
        let mut lends = false;
        for (name, kind, optional) in &function.arguments {
            let word = word(name);
            if let Kind::Function(arguments, value) = kind {
                lends = true;
                let suspend = if method.later { "suspend " } else { "" };
                taken.push(format!(
                    "{word}: {suspend}({}) -> {}",
                    list(arguments, ty),
                    ty(value)
                ));
                let mut index = 0;
                let passed = list(arguments, |kind| cast(&mut index, kind, "it"));
                let how = if method.later {
                    "asked(this)"
                } else {
                    "passed"
                };
                given.push(format!("nativeboundary.{how} {{ {word}({passed}) }}"));
            } else {
                let default = if *optional { " = null" } else { "" };
                taken.push(format!("{word}: {}{default}", ty(kind)));
                given.push(match kind {
                    Kind::Nothing => "null".to_owned(),
                    _ => word,
                });
            }
        }
        let nothing = function.value == Kind::Nothing && function.error.is_none();
        let returns = if nothing {
            "Unit".to_owned()
        } else if function.error.is_some() {
            answer
        } else {
            ty(&function.value)
        };
        // An array on its own would become the whole list of arguments.
        let given: String = given.iter().map(|one| format!(", {one}")).collect();
        let given = format!("{}{given}", function.constant);
        let (suspend, call) = if method.later {
            let call = format!("this.service.start({given})");
            // The functions run in the scope of the call, which `this` names there.
            let call = if lends {
                format!("nativeboundary.lending {{ service.start({given}).await() }}")
            } else {
                format!("{call}.await()")
            };
            ("suspend ", call)
        } else {
            ("", format!("service.call({given})"))
        };
        out.push('\n');
        out += &comment(&method.docs.join("\n"), "  ");
        if let Some(instead) = deprecated(method.docs) {
            let _ = writeln!(out, "  @kotlin.Deprecated({})", quoted(instead));
        }
        let _ = write!(
            out,
            "  {suspend}fun {}({}): {returns} {{\n    {}{}\n  }}\n",
            word(&function.name),
            taken.join(", "),
            if nothing { "" } else { "return " },
            call.replace("this.service", "service")
        );
    }
    (constants, out)
}

pub(super) fn print(
    service: &Service,
    name: &str,
    functions: &[Function<'_>],
    classes: &BTreeMap<String, Class>,
    written: &mut Written,
) {
    let of =
        |on: Option<&str>| -> Vec<_> { functions.iter().filter(|f| f.method.on == on).collect() };
    let imports = |functions: &[&Function<'_>]| {
        if functions.iter().any(|f| f.method.later) {
            "import nativeboundary.await\n\n"
        } else {
            ""
        }
    };
    for (name, found) in classes {
        written.add(name, "kt", &class(found));
    }
    for object in &service.classes {
        let functions = of(Some(object));
        // On the way it has the name that Rust gave it.
        let (named, object) = (object, &super::class(object));
        let (constants, methods) = methods(&functions, Some(object));
        let service = if functions.is_empty() {
            String::new()
        } else {
            format!("  private val service = service(library, {name}.TABLE)\n")
        };
        written.add(
            object,
            "kt",
            &format!(
                "{}/** Lives in Rust. Close it when nobody needs it any more. */
class {object} private constructor(library: nativeboundary.Library, id: Int) :
  nativeboundary.RustObject(library, id) {{
{service}{methods}
  companion object {{
    @JvmField val CODEC: nativeboundary.Codec<{object}> =
      nativeboundary.Codecs.kept(\"{named}\") {{ library, id -> {object}(library, id) }}
{constants}  }}
}}\n",
                imports(&functions)
            ),
        );
    }
    let functions = of(None);
    let (constants, methods) = methods(&functions, None);
    let docs = comment(&service.docs.join("\n"), "");
    written.add(
        name,
        "kt",
        &format!(
            "{}{}class {name}(library: nativeboundary.Library) {{
  private val service = library.service(TABLE)
{methods}
  companion object {{
    internal val TABLE = nativeboundary.Service.Table(
      {}, {}, {:.1}, {}, nativeboundary.s{}.Entry.Loader)
{constants}  }}
}}\n",
            imports(&functions),
            docs,
            quoted(service.name),
            quoted(service.symbol),
            service.types,
            service.limit.unwrap_or(0),
            service.java,
        ),
    );
}

pub(super) fn entry(service: &str, package: &str) -> String {
    format!(
        "{}package nativeboundary.{package}

/** The native methods of one service. Their names hold its fingerprint, so no other build fits. */
class Entry private constructor() : nativeboundary.Carrier() {{
  external override fun call(call: Int, request: Long, length: Int, reply: Long, capacity: Int): Double

  external override fun address(direct: java.nio.ByteBuffer): Long

  external override fun invoker(functions: Class<*>): Long

  /** Java finds native methods only for the class loader that loaded the library. */
  object Loader : nativeboundary.Carrier.Entry {{
    override fun load(file: String?, name: String?): nativeboundary.Carrier {{
      if (file != null) System.load(file) else if (name != null) System.loadLibrary(name)
      return Entry()
    }}
  }}
}}\n",
        entry_note(service)
    )
}
