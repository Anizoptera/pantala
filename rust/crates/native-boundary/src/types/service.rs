//! The TypeScript side of an exported module.

use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    fmt::Write as _,
};

use super::{
    Config, Direction, ExportError, escape,
    export::{self, NOTE, Needs, Reachable, bind_imports, names},
    format_docs,
    interface::Interface,
    shape::Shape,
};

/// One exported function, in the order of its call number.
pub struct Method {
    /// The TypeScript method.
    pub name: &'static str,
    /// The class that has this method.
    pub on: Option<&'static str>,
    /// Whether it returns a promise.
    pub later: bool,
    /// The lines of its doc comment.
    pub docs: &'static [&'static str],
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
    #[cfg(feature = "described")]
    pub(super) fn shapes(&self) -> impl Iterator<Item = Shape> {
        let arguments = self.arguments.iter().map(|(_, shape, _)| *shape);
        arguments.chain([self.value]).chain(self.error)
    }

    /// Whether it leaves something with Rust, so the service needs a port.
    fn outlives_its_call(&self) -> bool {
        let argument = |a: &(_, Shape, _)| {
            matches!(a.1, Shape::Function { .. } | Shape::CallerObject { .. })
                || a.1.beside(Direction::IntoRust).objects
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

    /// The objects of the caller it takes, by their place.
    fn interfaces(&self) -> impl Iterator<Item = (usize, &'static Interface, bool)> {
        let arguments = self.arguments.iter().enumerate();
        arguments.filter_map(|(place, (_, shape, _))| match shape {
            Shape::CallerObject {
                interface,
                optional,
            } => Some((place, *interface, *optional)),
            _ => None,
        })
    }

    fn print(&self, into: &Config, from: &Config, out: &mut String) -> Result<(), ExportError> {
        out.push_str(&format_docs(self.docs));
        let mut arguments: Vec<_> = self
            .arguments
            .iter()
            .map(|(name, shape, optional)| {
                let optional = if *optional { "?" } else { "" };
                format!("{name}{optional}: {}", shape.print(into, from, self.later))
            })
            .collect();
        if self.later {
            // The author may have an argument of this name.
            let mut signal = "signal".to_owned();
            while self.arguments.iter().any(|(name, ..)| *name == signal) {
                signal.push('_');
            }
            arguments.push(format!("{signal}?: AbortSignal"));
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
    /// Where the module stands, from its crate on.
    pub module: &'static str,
    /// The interface.
    pub type_name: &'static str,
    /// The lines of the module's doc comment.
    pub docs: &'static [&'static str],
    /// The C symbol, which changes with every signature.
    pub symbol: &'static str,
    /// The C symbol that says the module is there, whatever its signatures are.
    pub marker: &'static str,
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
    /// The type of the module itself. It gives way to every type the author named.
    pub(super) fn free_type_name(&self, taken: impl Fn(&str) -> bool) -> String {
        let mut name = self.type_name.to_owned();
        while taken(&name) {
            name.push('_');
        }
        name
    }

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
        // Only types are imported between these files, and there every compiler takes the real name of
        // a file. Without the ending `deno check` and `nodenext` find nothing.
        let ending = cfg.import_extension().unwrap_or("ts").to_owned();
        let cfg = &cfg.clone().with_import_extension(Some(ending));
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
        let interfaces = self.interfaces()?;
        let classes: Vec<_> = self
            .classes
            .iter()
            .map(|class| names::object(class))
            .collect();
        let type_name = &*self.free_type_name(|name| {
            name == self.table_type()
                || names::GLOBALS.contains(&name)
                || classes.iter().any(|class| class == name)
                || interfaces.contains_key(name)
        });
        let own = [self.table_type(), type_name, self.name];
        let mut taken: HashSet<String> = own
            .iter()
            .map(|name| (*name).to_owned())
            .chain(classes.iter().cloned())
            .chain(interfaces.keys().cloned())
            .collect();
        let mut claimed = taken.clone();
        claimed.extend(names::GLOBALS.map(str::to_owned));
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

        let text = export::format_source(
            &path,
            self.print(type_name, &into, &from, &imports, &interfaces)?,
        )?;
        export::publish(rendered, vec![(path, text)])?;
        // Miri starts no other program, and nobody ships what it writes.
        if !cfg!(miri) {
            super::library::export(cfg, self.module)?;
        }
        #[cfg(feature = "described")]
        super::classes::export(self)?;
        // Passing without a word would leave the author looking for the classes.
        #[cfg(not(feature = "described"))]
        for (variable, feature) in [
            ("NATIVE_BOUNDARY_JAVA", "java"),
            ("NATIVE_BOUNDARY_KOTLIN", "java"),
            ("NATIVE_BOUNDARY_BLOOD", "blood"),
        ] {
            if std::env::var_os(variable).is_some() {
                return Err(ExportError::UnknownShape {
                    ty: self.name,
                    reasons: vec![format!(
                        "`{variable}` asks for generated code. Enable the feature `{feature}` of native-boundary"
                    )],
                });
            }
        }
        Ok(())
    }

    /// Every object of the caller by its name. Fails where the generated file would declare a name twice.
    fn interfaces(&self) -> Result<BTreeMap<String, &'static Interface>, ExportError> {
        let twice = |name: &str| ExportError::UnknownShape {
            ty: self.name,
            reasons: vec![format!("Two things are called `{name}`. Rename one")],
        };
        let mut own = HashSet::<&str>::new();
        let interfaces = self.methods.iter().flat_map(Method::interfaces);
        for name in interfaces
            .map(|(_, interface, _)| interface.name)
            .chain(self.classes.iter().copied())
        {
            names::declarable(name)?;
        }
        if let Some(class) = self.classes.iter().find(|class| !own.insert(**class)) {
            return Err(twice(class));
        }
        let mut found = BTreeMap::<String, &Interface>::new();
        for (_, interface, _) in self.methods.iter().flat_map(Method::interfaces) {
            let other = found.insert(names::object(interface.name), interface);
            if other.is_some_and(|other| (other.id)() != (interface.id)())
                || own.contains(interface.name)
            {
                return Err(twice(interface.name));
            }
        }
        Ok(found)
    }

    fn print(
        &self,
        type_name: &str,
        into: &Config,
        from: &Config,
        imports: &BTreeMap<String, BTreeSet<String>>,
        interfaces: &BTreeMap<String, &Interface>,
    ) -> Result<String, ExportError> {
        let table = self.table_type();
        let mut out =
            format!("{NOTE}import type {{ {table} }} from \"native-boundary/binding\";\n");
        out.push_str(&export::print_imports(imports));
        for interface in interfaces.values() {
            out.push_str(&interface.declare(into, from));
        }
        for class in &self.classes {
            writeln!(out, "\nexport type {} = {{", names::object(class))?;
            for method in self.methods.iter().filter(|m| m.on == Some(*class)) {
                method.print(into, from, &mut out)?;
            }
            out.push_str("/** Let Rust drop the object. Calls that already started finish. */\nclose(): void;\n} & import(\"native-boundary/binding\").ClosedByUsing;\n");
        }
        writeln!(
            out,
            "\n{}export type {} = {{",
            format_docs(self.docs),
            type_name
        )?;
        for method in self.methods.iter().filter(|m| m.on.is_none()) {
            method.print(into, from, &mut out)?;
        }
        write!(
            out,
            "}};\n\n/** The calls of this module. A library built from other source is refused. */\nexport const {}: {table}<{}> = {{\nsymbol: \"{}\",\nmarker: \"{}\",\ntypes: {},\n{}{}{}port: {},\ncalls: [\n",
            self.name,
            type_name,
            escape(self.symbol),
            self.marker,
            self.types,
            // The crate then registers itself with a host that loads the library as an addon.
            if cfg!(feature = "node-addon") {
                "addon: true,\n"
            } else {
                ""
            },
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
            let mut form = method.form.to_owned();
            if method.packs() {
                form.push_str(", packs: true");
            }
            let interfaces = method.interfaces();
            let interfaces: Vec<_> = interfaces
                .map(|(place, interface, optional)| {
                    format!("{place}: {}", interface.form(optional))
                })
                .collect();
            if !interfaces.is_empty() {
                form += &format!(", interfaces: {{ {} }}", interfaces.join(", "));
            }
            writeln!(out, "{{ name: \"{}\", {form} }},", method.name)?;
        }
        for form in &self.reads {
            writeln!(out, "{{ name: \"next\", {form} }},")?;
        }
        out.push_str("],\n};\n");
        Ok(out)
    }
}
