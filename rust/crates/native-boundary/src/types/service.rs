//! The TypeScript side of an exported module.

use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    fmt::Write as _,
};

use super::{
    Config, Direction, ExportError, TS, escape,
    export::{self, Beside, NOTE, Needs, Reachable, bind_imports},
};

/// What the exporter asks of a Rust type.
#[derive(Clone, Copy)]
pub struct RustType {
    /// Prints a mention of the type.
    name: fn(&Config) -> String,
    /// Collects its imports.
    needs: fn(&mut Needs<'_>),
    /// Renders its declaration and the ones it needs.
    reach: fn(&mut Reachable<'_>),
    /// Finds what cannot cross as JSON.
    beside: fn(&mut Beside),
    /// Says what it holds, for other languages.
    #[cfg(feature = "java")]
    pub(super) describe: fn(&mut super::tree::Describer) -> super::tree::Form,
}

/// One value at the edge of a call.
#[derive(Clone, Copy)]
pub enum Shape {
    /// A Rust type, with everything the exporter asks of it.
    Type(RustType),
    /// Numbers that cross as this typed array.
    Array(&'static str),
    /// An object of this service.
    Object {
        /// Its class.
        name: &'static str,
        /// Whether the function can return none.
        nullable: bool,
    },
    /// An async iterator over these.
    Stream(&'static Shape),
    /// A JavaScript function. What it receives comes from Rust and what it returns goes back.
    Function {
        /// What Rust passes.
        arguments: &'static [Shape],
        /// What Rust reads.
        value: &'static Shape,
    },
}

impl Shape {
    /// A type with its own TypeScript name.
    pub const fn of<T: TS + 'static>() -> Self {
        Self::Type(RustType {
            name: T::name,
            needs: |v| export::visit_reference::<T>(v),
            reach: |v| export::visit_reference::<T>(v),
            beside: |v| export::visit_reference::<T>(v),
            #[cfg(feature = "java")]
            describe: T::describe,
        })
    }

    /// No answer.
    pub const VOID: Self = Self::Type(RustType {
        name: |_| "void".to_owned(),
        needs: |_| {},
        reach: |_| {},
        beside: |_| {},
        #[cfg(feature = "java")]
        describe: |_| super::tree::Form::Nothing,
    });

    /// Call `visit` with the description of every type in it.
    #[cfg(feature = "java")]
    pub(super) fn each(
        self,
        visit: &mut impl FnMut(fn(&mut super::tree::Describer) -> super::tree::Form),
    ) {
        match self {
            Self::Type(ty) => visit(ty.describe),
            Self::Array(_) | Self::Object { .. } => {}
            Self::Stream(item) => item.each(visit),
            Self::Function { arguments, value } => {
                arguments.iter().for_each(|shape| shape.each(visit));
                value.each(visit);
            }
        }
    }

    /// Add the types that cross in `wanted` when this value crosses in `direction`.
    fn collect(
        self,
        direction: Direction,
        wanted: Direction,
        needs: &mut Needs<'_>,
        reachable: &mut Reachable<'_>,
    ) {
        match self {
            Self::Type(ty) if direction == wanted => {
                (ty.needs)(needs);
                (ty.reach)(reachable);
            }
            Self::Type(_) | Self::Array(_) | Self::Object { .. } => {}
            Self::Stream(item) => item.collect(direction, wanted, needs, reachable),
            Self::Function { arguments, value } => {
                let back = match direction {
                    Direction::IntoRust => Direction::FromRust,
                    Direction::FromRust => Direction::IntoRust,
                };
                for argument in arguments {
                    argument.collect(back, wanted, needs, reachable);
                }
                value.collect(direction, wanted, needs, reachable);
            }
        }
    }

    /// Find what cannot cross as JSON when this value crosses in `direction`.
    fn beside(self, direction: Direction) -> Beside {
        let mut found = Beside::new(direction);
        match self {
            Self::Type(ty) => (ty.beside)(&mut found),
            Self::Object { .. } => found.objects = true,
            Self::Stream(item) => found = item.beside(direction),
            // Its arguments and answers find their own way.
            Self::Function { .. } | Self::Array(_) => {}
        }
        found
    }

    /// `here` prints what crosses this way and `back` what crosses the other way.
    fn print(self, here: &Config, back: &Config, later: bool) -> String {
        match self {
            Self::Type(ty) => (ty.name)(here),
            // A plain list of numbers is welcome too. One in place of bytes is nearly always a mistake.
            Self::Array(name)
                if name != "Uint8Array" && here.direction() == Some(Direction::IntoRust) =>
            {
                format!("{name} | ReadonlyArray<number>")
            }
            Self::Array(name) => name.to_owned(),
            Self::Object { name, nullable } => {
                format!("{name}{}", if nullable { " | null" } else { "" })
            }
            Self::Stream(item) => {
                format!("AsyncIterableIterator<{}>", item.print(here, back, false))
            }
            Self::Function { arguments, value } => {
                let arguments: Vec<_> = arguments
                    .iter()
                    .enumerate()
                    .map(|(index, shape)| {
                        format!("arg{}: {}", index + 1, shape.print(back, here, false))
                    })
                    .collect();
                let value = value.print(here, back, false);
                // Only an async function can wait for JavaScript.
                let promise = if later {
                    format!(" | Promise<{value}>")
                } else {
                    String::new()
                };
                format!("({}) => {value}{promise}", arguments.join(", "))
            }
        }
    }
}

/// One exported function, in the order of its call number.
pub struct Method {
    /// The TypeScript method.
    pub name: &'static str,
    /// The class that has this method.
    pub on: Option<&'static str>,
    /// Whether it returns a promise.
    pub later: bool,
    /// Its doc comment, already formatted.
    pub docs: Option<String>,
    /// Name, type and whether a caller can leave it out.
    pub arguments: &'static [(&'static str, Shape, bool)],
    /// What it returns, or the `Ok` side.
    pub value: Shape,
    /// The `Err` side of a function that can fail.
    pub error: Option<Shape>,
    /// How the runtime encodes this call, as the fields of a `CallForm`.
    pub form: &'static str,
    /// The same for other languages, one letter for each argument. The object with this method is
    /// the first.
    pub takes: &'static str,
    /// One letter for the answer.
    pub returns: char,
    /// Whether it cleans up after a cancellation and then still answers.
    pub ends_itself: bool,
}

impl Method {
    /// Every value of a call.
    #[cfg(feature = "java")]
    pub(super) fn shapes(&self) -> impl Iterator<Item = Shape> {
        let arguments = self.arguments.iter().map(|(_, shape, _)| *shape);
        arguments.chain([self.value]).chain(self.error)
    }

    /// Whether it leaves something with Rust, so the service needs a port.
    fn outlives_its_call(&self) -> bool {
        let argument = |a: &(_, Shape, _)| {
            matches!(a.1, Shape::Function { .. }) || a.1.beside(Direction::IntoRust).objects
        };
        let answer = |shape: Shape| shape.beside(Direction::FromRust).objects;
        self.later
            || self.on.is_some()
            || matches!(self.value, Shape::Stream(_))
            || answer(self.value)
            || self.error.is_some_and(answer)
            || self.arguments.iter().any(argument)
    }

    /// Whether JavaScript has to look for bytes and big integers inside the arguments.
    fn packs(&self) -> bool {
        let mut arguments = self.arguments.iter();
        arguments.any(|a| a.1.beside(Direction::IntoRust).converted)
    }

    fn print(&self, into: &Config, from: &Config, out: &mut String) -> Result<(), ExportError> {
        out.push_str(self.docs.as_deref().unwrap_or_default());
        let mut arguments: Vec<_> = self
            .arguments
            .iter()
            .map(|(name, shape, optional)| {
                let optional = if *optional { "?" } else { "" };
                format!("{name}{optional}: {}", shape.print(into, from, self.later))
            })
            .collect();
        if self.later {
            arguments.push("signal?: AbortSignal".to_owned());
        }
        let mut answer = self.value.print(from, into, false);
        if let Some(error) = self.error {
            answer = format!(
                "{{ ok: true; value: {answer} }} | {{ ok: false; error: {} }}",
                error.print(from, into, false)
            );
        }
        if self.later {
            answer = format!("Promise<{answer}>");
        }
        writeln!(out, "{}({}): {answer};", self.name, arguments.join(", "))?;
        Ok(())
    }
}

/// Everything JavaScript needs to know about one exported module.
pub struct Service {
    /// The constant, and the name of the file.
    pub name: &'static str,
    /// The interface.
    pub type_name: &'static str,
    /// The module's doc comment, already formatted.
    pub docs: Option<String>,
    /// The C symbol, which changes with every signature.
    pub symbol: &'static str,
    /// The same change in the names Java looks for.
    pub java: &'static str,
    /// Changes with every field of every type in the signatures.
    pub types: f64,
    /// Whether every call can go to another copy of the code.
    pub stateless: bool,
    /// How many async calls run at once.
    pub limit: Option<u32>,
    /// The objects this module declares.
    pub classes: Vec<&'static str>,
    /// In the order of their call numbers.
    pub methods: Vec<Method>,
    /// The forms of the calls that read a stream. Their numbers follow the methods.
    pub reads: Vec<&'static str>,
}

impl Service {
    fn table_type(&self) -> &'static str {
        if self.stateless {
            "StatelessTable"
        } else {
            "CallTable"
        }
    }

    /// Write the service beside `into` and `from`, the folders with the types it takes and returns.
    ///
    /// # Errors
    /// Fails before writing when a type cannot be declared in the direction it crosses.
    pub fn export(&self, cfg: &Config) -> Result<(), ExportError> {
        let side = |folder, direction| {
            let mut side = cfg
                .clone()
                .with_out_dir(cfg.out_dir().join(folder))
                .with_direction(direction)
                // JSON carries them as numbers. The reply writer refuses one that would be rounded.
                .with_large_int("number");
            side.self_contained = true;
            side
        };
        let into = side("into", Direction::IntoRust);
        let from = side("from", Direction::FromRust);
        // Every value with the way it crosses.
        let values: Vec<_> = self
            .methods
            .iter()
            .flat_map(|method| {
                let given = method.arguments.iter().map(|a| (a.1, Direction::IntoRust));
                let answers = [Some(method.value), method.error].into_iter().flatten();
                given.chain(answers.map(|shape| (shape, Direction::FromRust)))
            })
            .collect();

        let mut rendered = Vec::new();
        let mut unknown = BTreeSet::new();
        let mut needed = Vec::new();
        for (cfg, wanted) in [(&into, Direction::IntoRust), (&from, Direction::FromRust)] {
            let mut needs = Needs::new(cfg);
            let mut reachable = Reachable::new(cfg);
            for (shape, direction) in &values {
                shape.collect(*direction, wanted, &mut needs, &mut reachable);
            }
            rendered.extend(reachable.finish()?);
            unknown.append(&mut needs.unknown);
            needed.push(needs.dependencies);
        }
        if !unknown.is_empty() {
            return Err(ExportError::UnknownShape {
                ty: self.name,
                reasons: unknown.into_iter().collect(),
            });
        }

        let path = export::absolute(cfg.out_dir().join(format!("{}.ts", self.name)))?;
        // Replies are what a caller handles most, so they keep the plain names.
        let own = [self.table_type(), self.type_name, self.name];
        let mut taken: HashSet<String> = own
            .iter()
            .chain(&self.classes)
            .map(|name| (*name).to_owned())
            .collect();
        let mut claimed = taken.clone();
        taken.extend(needed.iter().flatten().map(|d| d.ts_name.clone()));
        let mut imports = BTreeMap::new();
        let arguments = needed.remove(0);
        let answers = needed.remove(0);
        let from = bind_imports(
            &from,
            &path,
            answers,
            &mut claimed,
            &mut taken,
            &mut imports,
            "Reply",
        )?;
        let into = bind_imports(
            &into,
            &path,
            arguments,
            &mut claimed,
            &mut taken,
            &mut imports,
            "Input",
        )?;

        let text = export::format_source(&path, self.print(&into, &from, &imports)?)?;
        export::publish(rendered, vec![(path, text)])?;
        #[cfg(feature = "java")]
        super::classes::export(self)?;
        Ok(())
    }

    fn print(
        &self,
        into: &Config,
        from: &Config,
        imports: &BTreeMap<String, BTreeSet<String>>,
    ) -> Result<String, ExportError> {
        let table = self.table_type();
        let mut out =
            format!("{NOTE}import type {{ {table} }} from \"native-boundary/binding\";\n");
        out.push_str(&export::print_imports(imports));
        for class in &self.classes {
            writeln!(out, "\nexport type {class} = {{")?;
            for method in self.methods.iter().filter(|m| m.on == Some(*class)) {
                method.print(into, from, &mut out)?;
            }
            out.push_str("/** Let Rust drop the object. Calls that already started finish. */\nclose(): void;\n} & import(\"native-boundary/binding\").ClosedByUsing;\n");
        }
        writeln!(
            out,
            "\n{}export type {} = {{",
            self.docs.as_deref().unwrap_or_default(),
            self.type_name
        )?;
        for method in self.methods.iter().filter(|m| m.on.is_none()) {
            method.print(into, from, &mut out)?;
        }
        write!(
            out,
            "}};\n\n/** Pass this to `offerBuilds`. A library built from other source is refused. */\nexport const {}: {table}<{}> = {{\nsymbol: \"{}\",\ntypes: {},\n{}{}port: {},\ncalls: [\n",
            self.name,
            self.type_name,
            escape(self.symbol),
            self.types,
            if self.stateless {
                "stateless: true,\n"
            } else {
                ""
            },
            self.limit
                .map(|limit| format!("limit: {limit},\n"))
                .unwrap_or_default(),
            self.methods.iter().any(Method::outlives_its_call)
        )?;
        for method in &self.methods {
            let packs = if method.packs() { ", packs: true" } else { "" };
            writeln!(
                out,
                "{{ name: \"{}\", {}{packs} }},",
                method.name, method.form
            )?;
        }
        for form in &self.reads {
            writeln!(out, "{{ name: \"next\", {form} }},")?;
        }
        out.push_str("],\n};\n");
        Ok(out)
    }
}
