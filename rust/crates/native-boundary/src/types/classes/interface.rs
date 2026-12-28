//! An object whose functions the program writes, for Kotlin and Java.

use std::fmt::Write as _;

use super::{
    ARGUMENTS, Class, Classes, Holds, Kind, METHODS, Wanted, camel, free, java, kotlin,
    words::{codec, comment, list, quoted},
};
use crate::types::{Direction, interface::Interface};

impl Classes<'_> {
    /// `direction` is that of the object. What Rust passes to its functions goes the other way.
    pub(super) fn interface(&mut self, interface: &Interface, direction: Direction) -> Kind {
        let kind = Kind::Class {
            name: interface.name.to_owned(),
            lazy: false,
        };
        let id = (interface.id)();
        match self.owners.insert(interface.name.to_owned(), id) {
            Some(owner) if owner == id => return kind,
            Some(_) => {
                self.problems.insert(format!(
                    "Two types are called `{}`. Rename one",
                    interface.name
                ));
                return kind;
            }
            None => {}
        }
        let mut wanted = Vec::new();
        for asked in interface.methods {
            let argument = |(name, shape): &(&str, _)| {
                let name = free(&camel(name), &ARGUMENTS);
                (name, self.shape(*shape, direction.reversed()))
            };
            let arguments = asked.arguments.iter().map(argument).collect();
            let value = self.shape(asked.value, direction);
            wanted.push(Wanted {
                name: free(asked.name, &METHODS),
                docs: asked.docs.join("\n"),
                later: asked.later,
                arguments,
                answer: match asked.error {
                    None => value,
                    Some(error) => {
                        Kind::Outcome(Box::new(value), Box::new(self.shape(error, direction)))
                    }
                },
            });
        }
        let class = Class {
            name: interface.name.to_owned(),
            docs: interface.docs.join("\n"),
            holds: Holds::Interface(wanted),
        };
        self.found.insert(class.name.clone(), class);
        kind
    }
}

/// The codec of each function, as one passed alone would have.
fn signatures(wanted: &[Wanted], lazy: &impl Fn(&str) -> String) -> String {
    let codecs = wanted.iter().map(|function| {
        let arguments = function.arguments.iter().map(|(_, kind)| kind.clone());
        let kind = Kind::Function(arguments.collect(), Box::new(function.answer.clone()));
        format!(",\n      {}", codec(&kind, lazy))
    });
    codecs.collect()
}

pub(super) fn in_java(name: &str, docs: &str, wanted: &[Wanted]) -> String {
    let (mut asks, mut functions) = (String::new(), String::new());
    for function in wanted {
        let own = java::word(&function.name);
        let nothing = function.answer == Kind::Nothing;
        let returns = if nothing {
            "void".to_owned()
        } else {
            java::plain(&function.answer)
        };
        let taken = list(&function.arguments, |(name, kind)| {
            format!("{} {}", java::plain(kind), java::word(name))
        });
        let _ = write!(
            functions,
            "\n{}  {returns} {own}({taken}) throws Exception;\n",
            comment(&function.docs, "  ")
        );
        let mut index = 0;
        let given = list(&function.arguments, |(_, kind)| {
            java::index_cast(&mut index, kind, "arguments")
        });
        let run = if nothing {
            format!("object.{own}({given});\n                return null;")
        } else {
            format!("return object.{own}({given});")
        };
        let comma = if asks.is_empty() { "" } else { "," };
        let _ = write!(
            asks,
            "{comma}
            new nativeboundary.Passed() {{
              @Override
              @SuppressWarnings(\"unchecked\")
              public Object run(Object[] arguments) throws Throwable {{
                {run}
              }}
            }}"
        );
    }
    let codecs = signatures(wanted, &java::lazy);
    let quoted = quoted(name);
    format!(
        "{docs}public interface {name} {{{functions}
  nativeboundary.Codec<{name}> CODEC = new nativeboundary.InterfaceCodec<{name}>({quoted}{codecs}) {{
        @Override
        protected nativeboundary.Passed[] functions(final {name} object) {{
          return new nativeboundary.Passed[] {{{asks}}};
        }}
      }};
}}\n"
    )
}

pub(super) fn in_kotlin(name: &str, docs: &str, wanted: &[Wanted]) -> String {
    let (mut asks, mut functions) = (String::new(), String::new());
    for function in wanted {
        let own = kotlin::word(&function.name);
        let taken = list(&function.arguments, |(name, kind)| {
            format!("{}: {}", kotlin::word(name), kotlin::ty(kind))
        });
        let returns = match function.answer {
            Kind::Nothing => String::new(),
            ref answer => format!(": {}", kotlin::ty(answer)),
        };
        let (suspend, how) = if function.later {
            ("suspend ", "keptAsked")
        } else {
            ("", "passed")
        };
        let _ = write!(
            functions,
            "\n{}  {suspend}fun {own}({taken}){returns}\n",
            comment(&function.docs, "  ")
        );
        let mut index = 0;
        let given = list(&function.arguments, |(_, kind)| {
            kotlin::cast(&mut index, kind, "it")
        });
        let _ = write!(
            asks,
            "\n          nativeboundary.{how} {{ value.{own}({given}) }},"
        );
    }
    let codecs = signatures(wanted, &kotlin::lazy);
    let quoted = quoted(name);
    format!(
        "{docs}interface {name} {{{functions}
  companion object {{
    @JvmField val CODEC: nativeboundary.Codec<{name}> =
      object : nativeboundary.InterfaceCodec<{name}>({quoted}{codecs}) {{
        @Suppress(\"UNCHECKED_CAST\")
        override fun functions(value: {name}): Array<nativeboundary.Passed> = arrayOf({asks}
        )
      }}
  }}
}}\n"
    )
}
