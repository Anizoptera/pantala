//! Java that every version from 8 compiles, and Android as well.

use std::{collections::BTreeMap, fmt::Write as _};

use super::{
    Case, Class, Function, Holds, Inside, Kind, Part, Written, entry_note,
    interface::in_java,
    words::{
        Member, codec, comment, deprecated, flags, list, only, place, places, quoted, record_parts,
        tagging, tuple,
    },
};
use crate::types::{service::Service, tree::Tagging};

pub(super) const KEYWORDS: [&str; 53] = [
    "abstract",
    "assert",
    "boolean",
    "break",
    "byte",
    "case",
    "catch",
    "char",
    "class",
    "const",
    "continue",
    "default",
    "do",
    "double",
    "else",
    "enum",
    "extends",
    "false",
    "final",
    "finally",
    "float",
    "for",
    "goto",
    "if",
    "implements",
    "import",
    "instanceof",
    "int",
    "interface",
    "long",
    "native",
    "new",
    "null",
    "package",
    "private",
    "protected",
    "public",
    "return",
    "short",
    "static",
    "strictfp",
    "super",
    "switch",
    "synchronized",
    "this",
    "throw",
    "throws",
    "transient",
    "true",
    "try",
    "void",
    "volatile",
    "while",
];
pub(super) fn word(name: &str) -> String {
    if KEYWORDS.contains(&name) {
        format!("{name}_")
    } else {
        name.to_owned()
    }
}

/// The type where it may also be a primitive.
pub(super) fn plain(kind: &Kind) -> String {
    match kind {
        Kind::Truth => "boolean".to_owned(),
        Kind::Number(name) => match *name {
            "i8" => "byte",
            "i16" => "short",
            "u8" | "u16" | "i32" => "int",
            "f32" => "float",
            "f64" => "double",
            "u128" | "i128" => "java.math.BigInteger",
            _ => "long",
        }
        .to_owned(),
        kind => boxed(kind),
    }
}

/// The type where it stands between angle brackets or can be null.
fn boxed(kind: &Kind) -> String {
    match kind {
        Kind::Nothing => "Void".to_owned(),
        Kind::Truth => "Boolean".to_owned(),
        Kind::Number(_) => match &*plain(kind) {
            "byte" => "Byte",
            "short" => "Short",
            "int" => "Integer",
            "float" => "Float",
            "double" => "Double",
            "long" => "Long",
            other => return other.to_owned(),
        }
        .to_owned(),
        Kind::Text => "String".to_owned(),
        Kind::Big => "java.math.BigInteger".to_owned(),
        Kind::Bytes => "byte[]".to_owned(),
        Kind::Json => "Object".to_owned(),
        Kind::Class { name, .. } => name.clone(),
        Kind::Kept(name) => name.clone(),
        Kind::Maybe(some) => boxed(some),
        Kind::List(element) => format!("java.util.List<{}>", boxed(element)),
        Kind::Map(key, value) => format!("java.util.Map<{}, {}>", boxed(key), boxed(value)),
        Kind::Outcome(value, error) => {
            format!("nativeboundary.Outcome<{}, {}>", boxed(value), boxed(error))
        }
        Kind::Tuple(parts) => match tuple(parts.len()) {
            Some((name, _)) => format!("nativeboundary.Tuples.{name}<{}>", list(parts, boxed)),
            None => "java.util.List<Object>".to_owned(),
        },
        Kind::Memory(name) => match *name {
            "Uint8Array" | "Int8Array" => "byte[]",
            "Int16Array" => "short[]",
            "Uint16Array" | "Int32Array" => "int[]",
            "Uint32Array" => "long[]",
            "Float32Array" => "float[]",
            _ => "double[]",
        }
        .to_owned(),
        Kind::Stream(item) => format!("nativeboundary.RustStream<{}>", boxed(item)),
        Kind::Function(..) => "nativeboundary.Passed".to_owned(),
    }
}

/// A class that contains itself is not there yet while its codec is made.
pub(super) fn lazy(name: &str) -> String {
    format!(
        "new nativeboundary.Codecs.Later<{name}>() {{ @Override protected nativeboundary.Codec<{name}> whole() {{ return {name}.CODEC; }} }}"
    )
}

fn members(parts: &[Part]) -> Vec<Member> {
    let member = |part: &Part| Member {
        name: word(&part.ident),
        docs: match (&part.kind, &*part.docs) {
            (Kind::Maybe(_), "") => "Can be null.".to_owned(),
            (Kind::Maybe(_), docs) => format!("{docs}\n\nCan be null."),
            (_, docs) => docs.to_owned(),
        },
        kind: part.kind.clone(),
    };
    parts.iter().map(member).collect()
}

/// Fields, constructor, equality and text.
fn body(name: &str, members: &[Member], indent: &str) -> String {
    let mut out = String::new();
    for member in members {
        out += &comment(&member.docs, indent);
        let _ = writeln!(
            out,
            "{indent}public final {} {};",
            plain(&member.kind),
            member.name
        );
    }
    let taken = list(members, |m| format!("{} {}", plain(&m.kind), m.name));
    let _ = write!(out, "\n{indent}public {name}({taken}) {{");
    for member in members {
        let _ = write!(out, "\n{indent}  this.{0} = {0};", member.name);
    }
    let same = members.iter().map(|m| {
        format!(
            " && nativeboundary.Same.same(this.{0}, (({name}) other).{0})",
            m.name
        )
    });
    let texts = members.iter().enumerate().map(|(index, m)| {
        let comma = if index == 0 { "" } else { ", " };
        format!("\"{comma}{0}=\" + nativeboundary.Same.text({0}) + ", m.name)
    });
    let names = list(members, |m| m.name.clone());
    let _ = write!(
        out,
        "\n{indent}}}\n
{indent}@Override
{indent}public boolean equals(Object other) {{
{indent}  return other instanceof {name}{};
{indent}}}\n
{indent}@Override
{indent}public int hashCode() {{
{indent}  return nativeboundary.Same.hash({names});
{indent}}}\n
{indent}@Override
{indent}public String toString() {{
{indent}  return \"{name}(\" + {}\")\";
{indent}}}\n",
        same.collect::<String>(),
        texts.collect::<String>(),
    );
    out
}

/// A codec that makes one of these and takes it apart without an object for each number.
fn record_codec(name: &str, arguments: &str, members: &[Member]) -> String {
    let mut at = 0..;
    let made = list(members, |m| {
        let at = at.next().unwrap_or_default();
        match &*plain(&m.kind) {
            "long" => format!("fields.whole({at})"),
            narrow @ ("byte" | "short" | "int") => format!("({narrow}) fields.whole({at})"),
            "double" => format!("fields.number({at})"),
            "float" => format!("(float) fields.number({at})"),
            "boolean" => format!("fields.truth({at})"),
            "Object" => format!("fields.value({at})"),
            ty => format!("({ty}) fields.value({at})"),
        }
    });
    let taken: String = members
        .iter()
        .enumerate()
        .map(|(at, m)| format!("\n          put(to, {at}, value.{});", m.name))
        .collect();
    format!(
        "new nativeboundary.RecordCodec<{name}>({arguments}) {{
        @Override
        @SuppressWarnings(\"unchecked\")
        protected {name} make(nativeboundary.Fields fields) {{
          return new {name}({made});
        }}

        @Override
        protected void take({name} value, nativeboundary.ValueWriter to) {{{taken}
        }}
      }}"
    )
}

fn tuple_codec(name: &str, arguments: &str, members: &[Member]) -> String {
    let mut index = 0;
    let made = list(members, |m| index_cast(&mut index, &m.kind, "fields"));
    let taken = list(members, |m| format!("value.{}", m.name));
    format!(
        "new nativeboundary.TupleCodec<{name}>({arguments}) {{
        @Override
        @SuppressWarnings(\"unchecked\")
        protected {name} make(Object[] fields) {{
          return new {name}({made});
        }}

        @Override
        protected Object[] take({name} value) {{
          return new Object[] {{{taken}}};
        }}
      }}"
    )
}

pub(super) fn index_cast(index: &mut usize, kind: &Kind, from: &str) -> String {
    *index += 1;
    match boxed(kind).as_str() {
        "Object" => format!("{from}[{}]", *index - 1),
        ty => format!("({ty}) {from}[{}]", *index - 1),
    }
}

fn wrapped(name: &str, inside: &Kind) -> String {
    format!(
        "new nativeboundary.WrappedCodec<{name}>({}) {{
        @Override
        @SuppressWarnings(\"unchecked\")
        protected {name} make(Object inside) {{
          return new {name}(({}) inside);
        }}

        @Override
        protected Object take({name} value) {{
          return value.value;
        }}
      }}",
        codec(inside, &lazy),
        boxed(inside)
    )
}

fn class(class: &Class) -> String {
    let name = &class.name;
    let docs = comment(&class.docs, "");
    let made = |codec: String, members: &[Member]| {
        format!(
            "{docs}public final class {name} {{
  public static final nativeboundary.Codec<{name}> CODEC =
      {codec};\n
{}}}\n",
            body(name, members, "  ")
        )
    };
    match &class.holds {
        Holds::Record(parts) => {
            let members = members(parts);
            let arguments = record_parts(parts, "new ", &lazy);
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
        Holds::Interface(wanted) => in_java(name, &docs, wanted),
    }
}

fn constants_enum(name: &str, docs: &str, constants: &str, how: &str, wires: &str) -> String {
    format!(
        "{docs}public enum {name} {{{constants};

  public static final nativeboundary.Codec<{name}> CODEC =
      nativeboundary.ConstantCodec.{how}(values(), {wires});
}}\n"
    )
}

/// The codecs stand in the outer class. In the class of a variant they would still be missing when
/// the program makes a variant first.
fn choice(name: &str, docs: &str, how: &Tagging, cases: &[Case]) -> String {
    let mut classes = String::new();
    let mut constants = String::new();
    let variants = list(cases, |case| {
        let own = &case.class;
        let docs = comment(&case.docs, "  ");
        let wire = quoted(&case.wire);
        let tail = if case.untagged { ".untagged()" } else { "" };
        let with = |members: &[Member], codec: String, classes: &mut String| {
            let _ = write!(
                classes,
                "\n{docs}  public static final class {own} extends {name} {{\n{}  }}\n",
                body(own, members, "    ")
            );
            format!(
                "\n      nativeboundary.ChoiceCodec.Variant.with({wire}, {own}.class, {codec}){tail}"
            )
        };
        match &case.inside {
            Inside::Nothing => {
                let constant = &case.constant;
                let _ = writeln!(
                    constants,
                    "{docs}  public static final {name} {constant} = new {own}();"
                );
                let _ = write!(
                    classes,
                    "\n  /** The class of {{@link #{constant}}}. */\n  public static final class {own} extends {name} {{
    private {own}() {{}}

    @Override
    public String toString() {{
      return \"{own}\";
    }}
  }}\n"
                );
                format!(
                    "\n      nativeboundary.ChoiceCodec.Variant.alone({wire}, {constant}){tail}"
                )
            }
            Inside::One(kind) => with(&[only(kind)], wrapped(own, kind), &mut classes),
            Inside::Tuple(kinds) => {
                let members = places(kinds);
                let codecs = list(kinds, |kind| codec(kind, &lazy));
                with(&members, tuple_codec(own, &codecs, &members), &mut classes)
            }
            Inside::Record(parts) => {
                let members = members(parts);
                let arguments = record_parts(parts, "new ", &lazy);
                with(
                    &members,
                    record_codec(own, &arguments, &members),
                    &mut classes,
                )
            }
        }
    });
    let (how, first) = tagging(how, &variants);
    format!(
        "{docs}public abstract class {name} {{
  private {name}() {{}}

{constants}
  public static final nativeboundary.Codec<{name}> CODEC =
      nativeboundary.ChoiceCodec.<{name}>{how}({first}{variants});
{classes}}}\n"
    )
}

/// The interface a caller implements for a function argument.
fn callback_name(
    function: &Function<'_>,
    argument: &str,
    classes: &BTreeMap<String, Class>,
) -> String {
    let mut name = String::new();
    for part in [function.method.name, argument] {
        let mut letters = part.chars();
        name.extend(letters.next().into_iter().flat_map(char::to_uppercase));
        name.push_str(letters.as_str());
    }
    if classes.contains_key(&name) {
        name.push('_');
    }
    name
}

/// Constants, interfaces and methods of the service or one of its classes.
fn methods(
    functions: &[&Function<'_>],
    on: Option<&str>,
    classes: &BTreeMap<String, Class>,
) -> String {
    let mut out = String::new();
    for function in functions {
        let method = function.method;
        let answer = match &function.error {
            Some(error) => format!(
                "nativeboundary.Outcome<{}, {}>",
                boxed(&function.value),
                boxed(error)
            ),
            None => boxed(&function.value),
        };
        let mut codecs: Vec<_> = on.map(|on| format!("{on}.CODEC")).into_iter().collect();
        codecs.extend(
            function
                .arguments
                .iter()
                .map(|(_, kind, _)| codec(kind, &lazy)),
        );
        let mut call = format!(
            "new nativeboundary.Call<{answer}>(\n          {}, {}, \"{}\", '{}', {}, {}, {}{})",
            function.number,
            quoted(method.name),
            method.takes,
            method.returns,
            codec(function.read_value(), &lazy),
            (function.error.as_ref()).map_or("null".to_owned(), |error| codec(error, &lazy)),
            flags(method),
            codecs
                .iter()
                .map(|codec| format!(",\n          {codec}"))
                .collect::<String>()
        );
        if let Some((number, kind, batch)) = &function.read {
            let _ = write!(
                call,
                "\n          .streaming({number}, '{kind}', {})",
                codec(batch, &lazy)
            );
        }
        let _ = write!(
            out,
            "\n  private static final nativeboundary.Call<{answer}> {} =\n      {call};\n",
            function.constant
        );

        let mut taken = Vec::new();
        let mut given: Vec<_> = on.map(|_| "this".to_owned()).into_iter().collect();
        for (name, kind, _) in &function.arguments {
            let word = word(name);
            if let Kind::Function(arguments, value) = kind {
                let interface = callback_name(function, name, classes);
                let parameters = arguments.iter().enumerate();
                let parameters: Vec<_> = parameters
                    .map(|(i, kind)| format!("{} {}", plain(kind), place(i)))
                    .collect();
                let nothing = **value == Kind::Nothing;
                let _ = write!(
                    out,
                    "\n  /** What {{@code {}}} takes as {{@code {word}}}. */\n  public interface {interface} {{\n    {} call({}) throws Exception;\n  }}\n",
                    method.name,
                    if nothing {
                        "void".to_owned()
                    } else {
                        plain(value)
                    },
                    parameters.join(", ")
                );
                let mut index = 0;
                let passed = list(arguments, |kind| index_cast(&mut index, kind, "arguments"));
                let run = if nothing {
                    format!("{word}.call({passed});\n            return null;")
                } else {
                    format!("return {word}.call({passed});")
                };
                given.push(format!(
                    "\n        new nativeboundary.Passed() {{
          @Override
          @SuppressWarnings(\"unchecked\")
          public Object run(Object[] arguments) throws Throwable {{
            {run}
          }}
        }}"
                ));
                taken.push(format!("final {interface} {word}"));
            } else {
                taken.push(format!("{} {word}", plain(kind)));
                given.push(word);
            }
        }
        // The compiler would take a lone array for the whole list of arguments.
        let given = format!(
            "{}, new Object[] {{{}}}",
            function.constant,
            given.join(", ")
        );
        let name = word(&function.name);
        let nothing = function.value == Kind::Nothing && function.error.is_none();
        let (returns, body) = if method.later {
            (
                format!("nativeboundary.Later<{answer}>"),
                format!("return service.start({given});"),
            )
        } else if nothing {
            ("void".to_owned(), format!("service.call({given});"))
        } else if function.error.is_some() {
            (answer, format!("return service.call({given});"))
        } else {
            (
                plain(&function.value),
                format!("return service.call({given});"),
            )
        };
        out.push('\n');
        out += &comment(&method.docs.join("\n"), "  ");
        if deprecated(method.docs).is_some() {
            out += "  @java.lang.Deprecated\n";
        }
        let _ = write!(
            out,
            "  public {returns} {name}({}) {{\n    {body}\n  }}\n",
            taken.join(", ")
        );
    }
    out
}

pub(super) fn print(
    service: &Service,
    name: &str,
    functions: &[Function<'_>],
    classes: &BTreeMap<String, Class>,
    written: &mut Written,
) {
    for (name, found) in classes {
        written.add(name, "java", &class(found));
    }
    let of =
        |on: Option<&str>| -> Vec<_> { functions.iter().filter(|f| f.method.on == on).collect() };
    for object in &service.classes {
        let functions = of(Some(object));
        // On the way it has the name that Rust gave it.
        let (named, object) = (object, &super::class(object));
        let service = if functions.is_empty() {
            (String::new(), String::new())
        } else {
            (
                "  private final nativeboundary.Service service;\n\n".to_owned(),
                format!("\n    service = service(library, {name}.TABLE);"),
            )
        };
        written.add(
            object,
            "java",
            &format!(
                "/** Lives in Rust. Close it when nobody needs it any more. */
public final class {object} extends nativeboundary.RustObject {{
  public static final nativeboundary.Codec<{object}> CODEC =
      nativeboundary.Codecs.kept(\"{named}\",
          new nativeboundary.Codecs.Wrap<{object}>() {{
            @Override
            public {object} wrap(nativeboundary.Library library, int id) {{
              return new {object}(library, id);
            }}
          }});

{}  private {object}(nativeboundary.Library library, int id) {{
    super(library, id);{}
  }}
{}}}\n",
                service.0,
                service.1,
                methods(&functions, Some(object), classes)
            ),
        );
    }
    let docs = comment(&service.docs.join("\n"), "");
    written.add(
        name,
        "java",
        &format!(
            "{}public final class {name} {{
  static final nativeboundary.Service.Table TABLE =
      new nativeboundary.Service.Table(
          {}, {}, {:.1}, {}, new nativeboundary.s{}.Entry.Loader());

  private final nativeboundary.Service service;

  /** The functions of this library. Any number of these can share one. */
  public {name}(nativeboundary.Library library) {{
    service = library.service(TABLE);
  }}
{}}}\n",
            docs,
            quoted(service.name),
            quoted(service.symbol),
            service.types,
            service.limit.unwrap_or(0),
            service.java,
            methods(&of(None), None, classes)
        ),
    );
}

pub(super) fn entry(service: &str, package: &str) -> String {
    format!(
        "{}package nativeboundary.{package};

/** The native methods of one service. Their names hold its fingerprint, so no other build fits. */
public final class Entry extends nativeboundary.Carrier {{
  private Entry() {{}}

  /** Java finds native methods only for the class loader that loaded the library. */
  public static final class Loader implements nativeboundary.Carrier.Entry {{
    @Override
    public nativeboundary.Carrier load(String file, String name) {{
      if (file != null) System.load(file);
      else if (name != null) System.loadLibrary(name);
      return new nativeboundary.{package}.Entry();
    }}
  }}

  @Override
  public native double call(int call, long request, int length, long reply, int capacity);

  @Override
  public native long address(java.nio.ByteBuffer direct);

  @Override
  public native long invoker(Class<?> functions);
}}\n",
        entry_note(service)
    )
}
