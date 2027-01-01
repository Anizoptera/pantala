//! The TypeScript of an object that the caller implements.

use std::{any::TypeId, fmt::Write as _};

use super::{Config, Direction, format_docs, object_name, shape::Shape};

/// What the caller's object has to offer. One for each trait marked `implemented_by_caller`.
#[derive(Clone, Copy)]
pub struct Interface {
    /// The trait, and the type a caller sees.
    pub name: &'static str,
    /// Tells two traits of one name apart.
    pub id: fn() -> TypeId,
    /// The lines of its doc comment.
    pub docs: &'static [&'static str],
    /// In the order of their numbers.
    pub methods: &'static [Asked],
}

/// One function Rust asks for.
#[derive(Clone, Copy)]
pub struct Asked {
    /// In the caller's language.
    pub name: &'static str,
    /// The lines of its doc comment.
    pub docs: &'static [&'static str],
    /// Names and what Rust passes.
    pub arguments: &'static [(&'static str, Shape)],
    /// What the caller answers, or the `Ok` side.
    pub value: Shape,
    /// The `Err` side, where the trait has an error of its own.
    pub error: Option<Shape>,
    /// Whether Rust waits for it without a thread.
    pub later: bool,
}

impl Interface {
    /// Visit every value of its functions with the way it crosses. `direction` is that of the object.
    pub(super) fn each(self, direction: Direction, visit: &mut impl FnMut(Shape, Direction)) {
        let back = direction.reversed();
        for asked in self.methods {
            asked.arguments.iter().for_each(|(_, it)| visit(*it, back));
            visit(asked.value, direction);
            if let Some(error) = asked.error {
                visit(error, direction);
            }
        }
    }

    /// `into` prints what the caller answers and `from` what Rust passes.
    pub(super) fn declare(self, into: &Config, from: &Config) -> String {
        let mut out = format!(
            "\n{}export type {} = {{\n",
            format_docs(self.docs),
            object_name(self.name)
        );
        for asked in self.methods {
            out.push_str(&format_docs(asked.docs));
            let mut arguments: Vec<_> = asked
                .arguments
                .iter()
                .map(|(name, shape)| format!("{name}: {}", shape.print(from, into, false)))
                .collect();
            if asked.later {
                arguments.push("signal: AbortSignal".to_owned());
            }
            let value = asked.value.print(into, from, false);
            let answer = match asked.error {
                None => value,
                Some(error) => {
                    // Nobody should have to write `value: undefined`.
                    let maybe = if value == "void" { "?" } else { "" };
                    let error = error.print(into, from, false);
                    format!(
                        "{{ ok: true; value{maybe}: {value} }} | {{ ok: false; error: {error} }}"
                    )
                }
            };
            let promise = if asked.later {
                format!(" | Promise<{answer}>")
            } else {
                String::new()
            };
            let arguments = arguments.join(", ");
            let _ = writeln!(out, "{}({arguments}): {answer}{promise};", asked.name);
        }
        out + "};\n"
    }

    /// What the runtime has to know to ask it.
    pub(super) fn form(self, optional: bool) -> String {
        let methods: Vec<_> = self
            .methods
            .iter()
            .map(|asked| {
                let later = if asked.later { ", later: true" } else { "" };
                let fails = if asked.error.is_some() {
                    ", fails: true"
                } else {
                    ""
                };
                format!("{{ name: \"{}\"{later}{fails} }}", asked.name)
            })
            .collect();
        let optional = if optional { "optional: true, " } else { "" };
        format!(
            "{{ name: \"{}\", {optional}methods: [{}] }}",
            self.name,
            methods.join(", ")
        )
    }
}
