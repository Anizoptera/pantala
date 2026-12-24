//! The TypeScript side of an exported module.

use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    fmt::Write as _,
};

use super::{
    Config, Direction, ExportError, TS, escape,
    export::{self, NOTE, Needs, Reachable, bind_imports},
};

/// One type at the edge of a call, with everything the exporter asks of it.
#[derive(Clone, Copy)]
pub struct Shape {
    name: fn(&Config) -> String,
    needs: fn(&mut Needs<'_>),
    reach: fn(&mut Reachable<'_>),
}

impl Shape {
    /// A type with its own TypeScript name.
    pub const fn of<T: TS + 'static>() -> Self {
        Self {
            name: T::name,
            needs: |v| export::visit_reference::<T>(v),
            reach: |v| export::visit_reference::<T>(v),
        }
    }

    /// Bytes cross as they are, without a type of their own.
    pub const BYTES: Self = Self {
        name: |_| "Uint8Array".to_owned(),
        needs: |_| {},
        reach: |_| {},
    };

    /// No answer.
    pub const VOID: Self = Self {
        name: |_| "void".to_owned(),
        needs: |_| {},
        reach: |_| {},
    };
}

/// One exported function, in the order of its call number.
pub struct Method {
    /// The TypeScript method.
    pub name: &'static str,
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
    /// In the order of their call numbers.
    pub methods: Vec<Method>,
}

impl Service {
    /// Write the service beside `into` and `from`, the folders with the types it takes and returns.
    ///
    /// # Errors
    /// Fails before writing when a type cannot be declared in the direction it crosses.
    pub fn export(&self, cfg: &Config) -> Result<(), ExportError> {
        let side = |folder, direction| {
            cfg.clone()
                .with_out_dir(cfg.out_dir().join(folder))
                .with_direction(direction)
                // JSON carries them as numbers. The reply writer refuses one that would be rounded.
                .with_large_int("number")
        };
        let into = side("into", Direction::IntoRust);
        let from = side("from", Direction::FromRust);
        let arguments = || {
            self.methods
                .iter()
                .flat_map(|m| m.arguments.iter().map(|a| a.1))
        };
        let answers = || {
            self.methods
                .iter()
                .flat_map(|m| [Some(m.value), m.error].into_iter().flatten())
        };

        let mut rendered = Vec::new();
        let mut unknown = BTreeSet::new();
        let mut needed = Vec::new();
        for (cfg, shapes) in [
            (&into, &mut arguments() as &mut dyn Iterator<Item = Shape>),
            (&from, &mut answers()),
        ] {
            let mut needs = Needs::new(cfg);
            let mut reachable = Reachable::new(cfg);
            for shape in shapes {
                (shape.needs)(&mut needs);
                (shape.reach)(&mut reachable);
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
        let mut taken: HashSet<String> = ["CallTable", self.type_name, self.name]
            .map(str::to_owned)
            .into();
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
        export::publish(rendered, vec![(path, text)])
    }

    fn print(
        &self,
        into: &Config,
        from: &Config,
        imports: &BTreeMap<String, BTreeSet<String>>,
    ) -> Result<String, ExportError> {
        let mut out =
            format!("{NOTE}import type {{ CallTable }} from \"native-boundary/binding\";\n");
        out.push_str(&export::print_imports(imports));
        write!(
            out,
            "\n{}export type {} = {{\n",
            self.docs.as_deref().unwrap_or_default(),
            self.type_name
        )?;
        for method in &self.methods {
            out.push_str(method.docs.as_deref().unwrap_or_default());
            let arguments: Vec<_> = method
                .arguments
                .iter()
                .map(|(name, shape, optional)| {
                    let optional = if *optional { "?" } else { "" };
                    format!("{name}{optional}: {}", (shape.name)(into))
                })
                .collect();
            let value = (method.value.name)(from);
            let answer = match method.error {
                None => value,
                Some(error) => format!(
                    "{{ ok: true; value: {value} }} | {{ ok: false; error: {} }}",
                    (error.name)(from)
                ),
            };
            writeln!(out, "{}({}): {answer};", method.name, arguments.join(", "))?;
        }
        write!(
            out,
            "}};\n\n/** Pass this to `nativeCalls` or `wasmCalls`. A library built from other source is refused. */\nexport const {}: CallTable<{}> = {{\nsymbol: \"{}\",\ncalls: [\n",
            self.name,
            self.type_name,
            escape(self.symbol)
        )?;
        for method in &self.methods {
            writeln!(out, "{{ name: \"{}\", {} }},", method.name, method.form)?;
        }
        out.push_str("],\n};\n");
        Ok(out)
    }
}
