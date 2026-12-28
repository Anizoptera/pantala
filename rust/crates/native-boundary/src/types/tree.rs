//! What a type holds, as data. Languages other than TypeScript are printed from this.
//!
//! JSON alone decides what is here: a newtype is what it wraps, and a skipped field does not exist.

use std::{
    any::TypeId,
    collections::{HashMap, HashSet},
};

use super::{Config, Direction, TS};

/// One value.
#[derive(Clone, Debug, PartialEq)]
pub enum Form {
    /// `()` and unit structs.
    Nothing,
    Truth,
    /// A number, by the name of its Rust type: `u8`, `f32`.
    Number(&'static str),
    Text,
    /// An integer of any size, as digits.
    Big,
    Bytes,
    /// Whatever JSON can say.
    Json,
    /// An object that stays in Rust, by its class.
    Object(&'static str),
    Option(Box<Form>),
    List(Box<Form>),
    Map(Box<Form>, Box<Form>),
    Tuple(Vec<Form>),
    /// A `Result` inside another value.
    Outcome(Box<Form>, Box<Form>),
    /// A type with a name, in [`Describer::types`].
    Named(TypeId),
    /// The derive cannot know it, for this reason.
    Unknown(String),
}

/// A type with a name.
#[derive(Clone, Debug)]
pub struct Named {
    pub name: String,
    pub docs: String,
    pub body: Body,
    /// Describes it again, for the other direction.
    pub(crate) describe: fn(&mut Describer) -> Form,
}

#[derive(Clone, Debug)]
pub enum Body {
    Record {
        /// A constant field that says which type this is.
        tag: Option<(String, String)>,
        fields: Vec<Field>,
    },
    Tuple(Vec<Form>),
    /// An enum whose variants are numbers.
    Numbered(Vec<(String, i64)>),
    Choice {
        tagging: Tagging,
        variants: Vec<Variant>,
    },
}

#[derive(Clone, Debug)]
pub struct Field {
    /// In JSON.
    pub name: String,
    pub docs: String,
    pub form: Form,
    /// Whether it can be missing.
    pub optional: bool,
    /// Its own fields stand among those around it.
    pub flat: bool,
}

/// Where the name of a variant stands.
#[derive(Clone, Debug, PartialEq)]
pub enum Tagging {
    External,
    Internal { tag: String },
    Adjacent { tag: String, content: String },
    Untagged,
}

#[derive(Clone, Debug)]
pub struct Variant {
    /// In Rust.
    pub own: String,
    /// In JSON.
    pub name: String,
    pub docs: String,
    pub untagged: bool,
    pub content: Content,
}

#[derive(Clone, Debug)]
pub enum Content {
    Nothing,
    One(Form),
    Tuple(Vec<Form>),
    Record(Vec<Field>),
}

/// Give each variant its number. One without counts on from the last.
pub fn numbered(variants: &[(String, Option<i64>)]) -> Vec<(String, i64)> {
    let mut next = 0;
    variants
        .iter()
        .map(|(name, number)| {
            let number = number.unwrap_or(next);
            next = number + 1;
            (name.clone(), number)
        })
        .collect()
}

impl Form {
    /// What `#[ts(type = "...")]` says. Only words every language has mean anything here, and the
    /// rest is JSON without a type.
    pub fn stated(text: &str) -> Self {
        let text = text.trim();
        if let Some((some, "null" | "undefined")) =
            text.rsplit_once('|').map(|(a, b)| (a, b.trim()))
        {
            return Self::Option(Box::new(Self::stated(some)));
        }
        let element = text
            .strip_suffix("[]")
            .or_else(|| text.strip_prefix("Array<")?.strip_suffix('>'));
        if let Some(element) = element {
            return Self::List(Box::new(Self::stated(element)));
        }
        match text {
            "string" => Self::Text,
            "number" => Self::Number("f64"),
            "boolean" => Self::Truth,
            "null" => Self::Nothing,
            _ => Self::Json,
        }
    }

    /// A type of the standard library or another crate, by its Rust name and its TypeScript one.
    pub(crate) fn of(rust: &str, typescript: &str) -> Self {
        const NUMBERS: [&str; 14] = [
            "u8", "i8", "u16", "i16", "u32", "i32", "u64", "i64", "usize", "isize", "u128", "i128",
            "f32", "f64",
        ];
        let plain = rust.strip_prefix("NonZero").map(str::to_ascii_lowercase);
        let plain = plain.as_deref().unwrap_or(rust);
        match NUMBERS.iter().find(|name| **name == plain) {
            Some(name) => Self::Number(name),
            None => Self::stated(typescript),
        }
    }
}

/// Collects every named type below the ones it is asked about.
pub struct Describer {
    direction: Direction,
    pub types: HashMap<TypeId, Named>,
    /// Types without a name that are being described, because one can stand inside itself.
    open: HashSet<TypeId>,
}

impl Describer {
    pub fn new(direction: Direction) -> Self {
        Self {
            direction,
            types: HashMap::new(),
            open: HashSet::new(),
        }
    }

    pub fn direction(&self) -> Direction {
        self.direction
    }

    /// Note a type with a name. `filled` are its type parameters, which every language here makes a
    /// part of the name.
    pub fn define<T: TS + ?Sized + 'static>(
        &mut self,
        docs: String,
        filled: impl FnOnce(&mut Self) -> Vec<Form>,
        body: impl FnOnce(&mut Self) -> Body,
    ) -> Form {
        let id = TypeId::of::<T>();
        if self.types.contains_key(&id) {
            return Form::Named(id);
        }
        let filled = filled(self);
        let mut name = T::ident(&Config::default());
        for form in &filled {
            name.push_str(&self.label(form));
        }
        // One that contains itself finds this.
        let named = Named {
            name,
            docs,
            body: Body::Tuple(Vec::new()),
            describe: T::describe,
        };
        self.types.insert(id, named);
        let body = body(self);
        if let Some(named) = self.types.get_mut(&id) {
            named.body = body;
        }
        Form::Named(id)
    }

    /// Look through a type that JSON does not show.
    pub fn alias<T: ?Sized + 'static>(&mut self, form: impl FnOnce(&mut Self) -> Form) -> Form {
        let id = TypeId::of::<T>();
        if !self.open.insert(id) {
            // Only a type with a name can contain itself in a language with classes.
            return Form::Json;
        }
        let form = form(self);
        self.open.remove(&id);
        form
    }

    fn label(&self, form: &Form) -> String {
        let joined = |forms: &[Form]| forms.iter().map(|form| self.label(form)).collect();
        match form {
            Form::Nothing => "Nothing".to_owned(),
            Form::Truth => "Boolean".to_owned(),
            Form::Number(name) => name.to_ascii_uppercase(),
            Form::Text => "String".to_owned(),
            Form::Big => "BigInt".to_owned(),
            Form::Bytes => "Bytes".to_owned(),
            Form::Json | Form::Unknown(_) => "Json".to_owned(),
            Form::Object(class) => (*class).to_owned(),
            Form::Option(some) => format!("Optional{}", self.label(some)),
            Form::List(element) => format!("{}List", self.label(element)),
            Form::Map(key, value) => format!("{}By{}", self.label(value), self.label(key)),
            Form::Tuple(parts) => joined(parts),
            Form::Outcome(value, error) => format!("{}Or{}", self.label(value), self.label(error)),
            Form::Named(id) => self.types[id].name.clone(),
        }
    }
}
