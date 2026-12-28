//! Turns a service and its types into classes. Kotlin and Java print the same ones, each in its own
//! words.

use std::{
    any::TypeId,
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    path::{Path, PathBuf},
};

use super::{
    Direction, ExportError,
    export::{absolute, write_files},
    service::{Method, Service, Shape},
    tree::{Body, Content, Describer, Field, Form, Tagging, Variant},
};

mod java;
mod kotlin;

/// What one value is to a caller.
#[derive(Clone, Debug, PartialEq)]
pub(super) enum Kind {
    Nothing,
    Truth,
    Number(&'static str),
    Text,
    Big,
    Bytes,
    Json,
    /// A generated class. `lazy` where the class contains the one that mentions it.
    Class {
        name: String,
        lazy: bool,
    },
    /// A class whose objects stay in Rust.
    Kept(String),
    Maybe(Box<Kind>),
    List(Box<Kind>),
    Map(Box<Kind>, Box<Kind>),
    Tuple(Vec<Kind>),
    Outcome(Box<Kind>, Box<Kind>),
    /// A list of numbers that crosses as memory, by its TypeScript array.
    Memory(&'static str),
    Stream(Box<Kind>),
    /// What Rust passes, and what it reads.
    Function(Vec<Kind>, Box<Kind>),
}

impl Kind {
    /// Visit the name of every generated class.
    fn each_name(&mut self, visit: &mut impl FnMut(&mut String)) {
        match self {
            Self::Class { name, .. } | Self::Kept(name) => visit(name),
            Self::Maybe(a) | Self::List(a) | Self::Stream(a) => a.each_name(visit),
            Self::Map(a, b) | Self::Outcome(a, b) => {
                a.each_name(visit);
                b.each_name(visit);
            }
            Self::Tuple(all) => all.iter_mut().for_each(|kind| kind.each_name(visit)),
            _ => {}
        }
    }
}

/// One field of a class.
pub(super) struct Part {
    /// In JSON.
    pub wire: String,
    /// In the program.
    pub ident: String,
    pub docs: String,
    pub kind: Kind,
    /// Rust has another value for a missing one than for null.
    pub omit: bool,
    pub flat: bool,
}

pub(super) enum Inside {
    Nothing,
    One(Kind),
    Tuple(Vec<Kind>),
    Record(Vec<Part>),
}

pub(super) struct Case {
    pub class: String,
    /// The name of a constant.
    pub constant: String,
    pub wire: String,
    pub docs: String,
    pub untagged: bool,
    pub inside: Inside,
}

pub(super) enum Holds {
    Record(Vec<Part>),
    Tuple(Vec<Kind>),
    /// The names of constants and what they are in JSON.
    Named(Vec<(String, String, String)>),
    Numbered(Vec<(String, i64)>),
    Choice(Tagging, Vec<Case>),
}

pub(super) struct Class {
    pub name: String,
    pub docs: String,
    pub holds: Holds,
}

/// One function of a service.
pub(super) struct Function<'a> {
    pub method: &'a Method,
    /// In the program.
    pub name: String,
    pub number: usize,
    pub constant: String,
    /// Names and what they are.
    pub arguments: Vec<(String, Kind, bool)>,
    pub value: Kind,
    pub error: Option<Kind>,
    /// The number of the call that reads its stream, how a batch crosses, and the batch.
    pub read: Option<(usize, char, Kind)>,
}

impl Function<'_> {
    /// What a codec reads. An object alone crosses as a number, and zero stands for none.
    fn read_value(&self) -> &Kind {
        match &self.value {
            Kind::Maybe(object) if self.method.returns == 'o' => object,
            value => value,
        }
    }
}

/// Both descriptions of every type below a service.
struct Types {
    into: Describer,
    from: Describer,
    /// Types that are the same both ways. Only those get one class, so that a program can send back
    /// what it received.
    same: HashSet<TypeId>,
}

impl Types {
    fn of(service: &Service) -> Self {
        let mut types = Self {
            into: Describer::new(Direction::IntoRust),
            from: Describer::new(Direction::FromRust),
            same: HashSet::new(),
        };
        for shape in service.methods.iter().flat_map(Method::shapes) {
            shape.each(&mut |form| {
                form(&mut types.into);
                form(&mut types.from);
            });
        }
        // The name of a class must not depend on the service that asks. So a type reached in one
        // direction is described in the other as well.
        loop {
            let missing = |a: &Describer, b: &Describer| {
                let mut found = Vec::new();
                for (id, named) in &a.types {
                    if !b.types.contains_key(id) {
                        found.push(named.describe);
                    }
                }
                found
            };
            let into = missing(&types.from, &types.into);
            let from = missing(&types.into, &types.from);
            if into.is_empty() && from.is_empty() {
                break;
            }
            into.iter()
                .for_each(|describe| drop(describe(&mut types.into)));
            from.iter()
                .for_each(|describe| drop(describe(&mut types.from)));
        }
        // Assume that all are the same, and drop those that are not until nothing changes. A type
        // that contains itself is compared this way too.
        types.same = types.into.types.keys().copied().collect();
        loop {
            let other: Vec<_> = (types.same.iter())
                .filter(|id| !types.alike(**id))
                .copied()
                .collect();
            if other.is_empty() {
                break types;
            }
            for id in other {
                types.same.remove(&id);
            }
        }
    }

    fn alike(&self, id: TypeId) -> bool {
        let forms = |a: &[Form], b: &[Form]| {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| self.same_form(a, b))
        };
        let fields = |a: &[Field], b: &[Field]| {
            a.len() == b.len()
                && a.iter().zip(b).all(|(a, b)| {
                    let ((x, maybe_x), (y, maybe_y)) = (nullable(a), nullable(b));
                    a.name == b.name
                        && a.flat == b.flat
                        && maybe_x == maybe_y
                        && self.same_form(x, y)
                })
        };
        match (&self.into.types[&id].body, &self.from.types[&id].body) {
            (Body::Record { fields: a, .. }, Body::Record { fields: b, .. }) => fields(a, b),
            (Body::Tuple(a), Body::Tuple(b)) => forms(a, b),
            (Body::Numbered(a), Body::Numbered(b)) => a == b,
            (
                Body::Choice {
                    tagging: a,
                    variants: of_a,
                },
                Body::Choice {
                    tagging: b,
                    variants: of_b,
                },
            ) => {
                a == b
                    && of_a.len() == of_b.len()
                    && of_a.iter().zip(of_b).all(|(a, b)| {
                        a.name == b.name
                            && a.untagged == b.untagged
                            && match (&a.content, &b.content) {
                                (Content::Nothing, Content::Nothing) => true,
                                (Content::One(a), Content::One(b)) => self.same_form(a, b),
                                (Content::Tuple(a), Content::Tuple(b)) => forms(a, b),
                                (Content::Record(a), Content::Record(b)) => fields(a, b),
                                _ => false,
                            }
                    })
            }
            _ => false,
        }
    }

    fn same_form(&self, a: &Form, b: &Form) -> bool {
        match (a, b) {
            (Form::Named(a), Form::Named(b)) => a == b && self.same.contains(a),
            (Form::Unknown(_), _) | (_, Form::Unknown(_)) => false,
            (Form::Option(a), Form::Option(b)) | (Form::List(a), Form::List(b)) => {
                self.same_form(a, b)
            }
            (Form::Map(a, x), Form::Map(b, y)) | (Form::Outcome(a, x), Form::Outcome(b, y)) => {
                self.same_form(a, b) && self.same_form(x, y)
            }
            (Form::Tuple(a), Form::Tuple(b)) => {
                a.len() == b.len() && a.iter().zip(b).all(|(a, b)| self.same_form(a, b))
            }
            _ => a == b,
        }
    }

    fn side(&self, direction: Direction) -> &Describer {
        match direction {
            Direction::IntoRust => &self.into,
            Direction::FromRust => &self.from,
        }
    }

    /// Answers are what a caller handles most, so they keep the plain names.
    fn class_name(&self, id: TypeId, direction: Direction) -> String {
        let name = free(&self.side(direction).types[&id].name, &BUILT_IN);
        if direction == Direction::IntoRust && !self.same.contains(&id) {
            format!("{name}Input")
        } else {
            name
        }
    }
}

/// Whether null can stand for the value of a field, and what stands there otherwise.
fn nullable(field: &Field) -> (&Form, bool) {
    match &field.form {
        Form::Option(some) => (some, true),
        form => (form, field.optional),
    }
}

/// Gathers the classes a service needs.
struct Classes<'a> {
    types: &'a Types,
    package: &'a str,
    found: BTreeMap<String, Class>,
    /// Which type each class stands for. Two types cannot share one.
    owners: HashMap<String, TypeId>,
    /// The class that is being written, to find the mentions that need to wait.
    current: Option<TypeId>,
    problems: BTreeSet<String>,
}

impl Classes<'_> {
    fn kind(&mut self, form: &Form, direction: Direction) -> Kind {
        let mut boxed = |form: &Form| Box::new(self.kind(form, direction));
        match form {
            Form::Nothing => Kind::Nothing,
            Form::Truth => Kind::Truth,
            Form::Number(name) => Kind::Number(name),
            Form::Text => Kind::Text,
            Form::Big => Kind::Big,
            Form::Bytes => Kind::Bytes,
            Form::Json => Kind::Json,
            Form::Object(class) => Kind::Kept((*class).to_owned()),
            Form::Option(some) => match &**some {
                // One null cannot say which of two is missing. TypeScript has the same limit.
                Form::Option(_) => self.kind(some, direction),
                some => Kind::Maybe(boxed(some)),
            },
            Form::List(element) => Kind::List(boxed(element)),
            Form::Map(key, value) => Kind::Map(boxed(key), boxed(value)),
            Form::Outcome(value, error) => Kind::Outcome(boxed(value), boxed(error)),
            Form::Tuple(parts) => Kind::Tuple(self.kinds(parts, direction)),
            Form::Named(id) => {
                self.class(*id, direction);
                Kind::Class {
                    name: self.types.class_name(*id, direction),
                    lazy: self
                        .current
                        .is_some_and(|current| self.reaches(*id, current, direction)),
                }
            }
            Form::Unknown(reason) => {
                self.problems.insert(reason.clone());
                Kind::Json
            }
        }
    }

    fn kinds(&mut self, forms: &[Form], direction: Direction) -> Vec<Kind> {
        forms
            .iter()
            .map(|form| self.kind(form, direction))
            .collect()
    }

    /// Whether describing one type leads to the other.
    fn reaches(&self, from: TypeId, to: TypeId, direction: Direction) -> bool {
        fn walk(form: &Form, next: &mut Vec<TypeId>) {
            match form {
                Form::Named(id) => next.push(*id),
                Form::Option(a) | Form::List(a) => walk(a, next),
                Form::Map(a, b) | Form::Outcome(a, b) => {
                    walk(a, next);
                    walk(b, next);
                }
                Form::Tuple(all) => all.iter().for_each(|form| walk(form, next)),
                _ => {}
            }
        }
        let mut seen = HashSet::new();
        let mut next = vec![from];
        while let Some(id) = next.pop() {
            if id == to {
                return true;
            }
            if !seen.insert(id) {
                continue;
            }
            let mut fields =
                |fields: &[Field]| fields.iter().for_each(|f| walk(&f.form, &mut next));
            match &self.types.side(direction).types[&id].body {
                Body::Record { fields: all, .. } => fields(all),
                Body::Tuple(all) => all.iter().for_each(|form| walk(form, &mut next)),
                Body::Numbered(_) => {}
                Body::Choice { variants, .. } => {
                    for variant in variants {
                        match &variant.content {
                            Content::Nothing => {}
                            Content::One(form) => walk(form, &mut next),
                            Content::Tuple(all) => {
                                all.iter().for_each(|form| walk(form, &mut next))
                            }
                            Content::Record(all) => {
                                all.iter().for_each(|f| walk(&f.form, &mut next));
                            }
                        }
                    }
                }
            }
        }
        false
    }

    fn class(&mut self, id: TypeId, direction: Direction) {
        // One class stands for both directions, so describe it the same way whoever asks.
        let same = self.types.same.contains(&id);
        let direction = if same { Direction::FromRust } else { direction };
        let name = self.types.class_name(id, direction);
        match self.owners.get(&name) {
            Some(owner) if *owner == id => return,
            Some(_) => {
                self.problems.insert(format!(
                    "Two types are called `{name}`. Rename one with `#[ts(rename = \"...\")]`"
                ));
                return;
            }
            None => {}
        }
        self.owners.insert(name.clone(), id);
        let outer = self.current.replace(id);
        let named = &self.types.side(direction).types[&id];
        let mut taken = HashSet::new();
        let mut constant = |own: &str| unique(constant(own), &mut taken);
        let holds = match &named.body {
            Body::Record { fields, .. } => {
                let into = match &self.types.into.types[&id].body {
                    Body::Record { fields, .. } if same => fields,
                    _ => fields,
                };
                Holds::Record(self.parts(fields, into, direction))
            }
            Body::Tuple(forms) => Holds::Tuple(self.kinds(forms, direction)),
            Body::Numbered(all) => {
                let constants = all.iter().map(|(own, number)| (constant(own), *number));
                Holds::Numbered(constants.collect())
            }
            Body::Choice { tagging, variants } => {
                let plain = |v: &Variant| matches!(v.content, Content::Nothing) && !v.untagged;
                if *tagging == Tagging::External
                    && !variants.is_empty()
                    && variants.iter().all(plain)
                {
                    let named = variants.iter();
                    let named = named.map(|v| (constant(&v.own), v.name.clone(), v.docs.clone()));
                    Holds::Named(named.collect())
                } else {
                    let into = match &self.types.into.types[&id].body {
                        Body::Choice { variants, .. } if same => variants,
                        _ => variants,
                    };
                    let mut cases = Vec::new();
                    for (variant, into) in variants.iter().zip(into) {
                        cases.push(self.case(
                            variant,
                            into,
                            constant(&variant.own),
                            *tagging == Tagging::Untagged,
                            direction,
                        ));
                    }
                    self.tell_apart(&name, &mut cases);
                    Holds::Choice(tagging.clone(), cases)
                }
            }
        };
        self.current = outer;
        let class = Class {
            name: name.clone(),
            docs: named.docs.clone(),
            holds,
        };
        self.found.insert(name, class);
    }

    fn case(
        &mut self,
        variant: &Variant,
        into: &Variant,
        constant: String,
        untagged: bool,
        d: Direction,
    ) -> Case {
        let inside = match (&variant.content, &into.content) {
            (Content::Nothing, _) => Inside::Nothing,
            (Content::One(form), _) => Inside::One(self.kind(form, d)),
            (Content::Tuple(forms), _) => Inside::Tuple(self.kinds(forms, d)),
            (Content::Record(fields), Content::Record(into)) => {
                Inside::Record(self.parts(fields, into, d))
            }
            (Content::Record(fields), _) => Inside::Record(self.parts(fields, fields, d)),
        };
        Case {
            class: free(&variant.own, &BUILT_IN),
            constant,
            wire: variant.name.clone(),
            docs: variant.docs.clone(),
            untagged: untagged || variant.untagged,
            inside,
        }
    }

    /// The class of a variant hides every other of its name. `Corner(Corner)` means the outer one.
    fn tell_apart(&self, outer: &str, cases: &mut [Case]) {
        for case in &mut *cases {
            if case.class == outer {
                case.class.push('_');
            }
        }
        let hidden: HashSet<_> = cases.iter().map(|case| case.class.clone()).collect();
        let mut name = |name: &mut String| {
            if hidden.contains(name) {
                *name = format!("{}.{name}", self.package);
            }
        };
        for case in cases {
            match &mut case.inside {
                Inside::Nothing => {}
                Inside::One(kind) => kind.each_name(&mut name),
                Inside::Tuple(kinds) => kinds.iter_mut().for_each(|k| k.each_name(&mut name)),
                Inside::Record(parts) => {
                    parts.iter_mut().for_each(|p| p.kind.each_name(&mut name));
                }
            }
        }
    }

    /// `into` says which of them Rust wants left out.
    fn parts(&mut self, fields: &[Field], into: &[Field], direction: Direction) -> Vec<Part> {
        let mut taken = HashSet::new();
        let mut parts = Vec::new();
        for (field, into) in fields.iter().zip(into) {
            let (form, maybe) = nullable(field);
            let kind = self.kind(form, direction);
            let ident = unique(camel(&field.name), &mut taken);
            parts.push(Part {
                wire: field.name.clone(),
                ident,
                docs: field.docs.clone(),
                kind: if maybe && !matches!(kind, Kind::Maybe(_)) {
                    Kind::Maybe(Box::new(kind))
                } else {
                    kind
                },
                omit: into.optional && !matches!(into.form, Form::Option(_)),
                flat: field.flat,
            });
        }
        parts
    }

    fn shape(&mut self, shape: Shape, direction: Direction) -> Kind {
        match shape {
            Shape::Type(ty) => {
                let describe = ty.describe;
                // Everything below it was described before.
                let mut again = Describer::new(direction);
                let form = describe(&mut again);
                self.kind(&form, direction)
            }
            Shape::Array(name) => Kind::Memory(name),
            Shape::Object { name, nullable } => {
                let kept = Kind::Kept(name.to_owned());
                if nullable {
                    Kind::Maybe(Box::new(kept))
                } else {
                    kept
                }
            }
            Shape::Stream(item) => Kind::Stream(Box::new(self.shape(*item, direction))),
            Shape::Function { arguments, value } => {
                let back = match direction {
                    Direction::IntoRust => Direction::FromRust,
                    Direction::FromRust => Direction::IntoRust,
                };
                let arguments = arguments
                    .iter()
                    .map(|shape| self.shape(*shape, back))
                    .collect();
                Kind::Function(arguments, Box::new(self.shape(*value, direction)))
            }
        }
    }
}

/// Types that generated code mentions without a package. A class of this name would hide one.
const BUILT_IN: [&str; 27] = [
    "Any",
    "Array",
    "Boolean",
    "Byte",
    "ByteArray",
    "Class",
    "Companion",
    "Double",
    "DoubleArray",
    "Float",
    "FloatArray",
    "Int",
    "IntArray",
    "Integer",
    "List",
    "Long",
    "LongArray",
    "Map",
    "Object",
    "Override",
    "Short",
    "ShortArray",
    "String",
    "Suppress",
    "SuppressWarnings",
    "Unit",
    "Void",
];
/// Methods every object has.
const METHODS: [&str; 9] = [
    "clone",
    "equals",
    "finalize",
    "getClass",
    "hashCode",
    "notify",
    "notifyAll",
    "toString",
    "wait",
];
/// What the body of a generated method calls its own values.
const ARGUMENTS: [&str; 3] = ["arguments", "it", "service"];

/// The name, changed where it means something else already.
fn free(name: &str, taken: &[&str]) -> String {
    if taken.contains(&name) {
        format!("{name}_")
    } else {
        name.to_owned()
    }
}

/// Rust tells `Kb` from `KB`, and both give the same constant.
fn unique(mut name: String, taken: &mut HashSet<String>) -> String {
    while !taken.insert(name.clone()) {
        name.push('_');
    }
    name
}

/// A Java or Kotlin name from one serde wrote.
fn camel(name: &str) -> String {
    let mut out = String::new();
    let mut raise = false;
    for c in name.chars() {
        if !(c.is_alphabetic() || c.is_ascii_digit()) {
            raise = !out.is_empty();
        } else if raise {
            out.extend(c.to_uppercase());
            raise = false;
        } else if out.is_empty() {
            out.extend(c.to_lowercase());
        } else {
            out.push(c);
        }
    }
    // Names in capitals would start with one small letter.
    if name.chars().all(|c| !c.is_lowercase()) {
        out = out.to_lowercase();
    }
    // No letters at all, as in `$`. Java took `_` for itself.
    if out.is_empty() {
        out.push_str("value");
    }
    if out.starts_with(|c: char| c.is_ascii_digit()) {
        out.insert(0, '_');
    }
    out
}

fn constant(name: &str) -> String {
    let mut out = String::new();
    let mut before = false;
    for c in name.chars() {
        if c.is_uppercase() && before {
            out.push('_');
        }
        before = c.is_lowercase() || c.is_numeric();
        out.extend(c.to_uppercase());
    }
    // These belong to the generated class.
    free(&out, &["CODEC", "TABLE"])
}

/// A comment, or nothing. `indent` stands before each line.
fn comment(docs: &str, indent: &str) -> String {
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
        .collect();
    if let [only] = lines[..] {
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
fn flags(method: &Method) -> &'static str {
    if method.ends_itself {
        "nativeboundary.Call.ENDS_ITSELF"
    } else {
        "0"
    }
}

/// The values a tuple of this length has a class for.
fn tuple(length: usize) -> Option<(&'static str, &'static str)> {
    match length {
        2 => Some(("Two", "two")),
        3 => Some(("Three", "three")),
        4 => Some(("Four", "four")),
        _ => None,
    }
}

/// The name of the value at this place in a tuple.
fn place(index: usize) -> String {
    match index {
        0 => "first".to_owned(),
        1 => "second".to_owned(),
        2 => "third".to_owned(),
        3 => "fourth".to_owned(),
        _ => format!("value{}", index + 1),
    }
}

/// The codec of a kind. The words are the same in both languages, apart from one that has to wait.
fn codec(kind: &Kind, lazy: &impl Fn(&str) -> String) -> String {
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

fn list<T>(items: &[T], print: impl FnMut(&T) -> String) -> String {
    items.iter().map(print).collect::<Vec<_>>().join(", ")
}

/// The arguments of `new RecordCodec`.
fn record_parts(parts: &[Part], new: &str, lazy: &impl Fn(&str) -> String) -> String {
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

fn quoted(text: &str) -> String {
    // Java and Kotlin escape as JavaScript does, and Kotlin fills in what follows a dollar sign.
    format!("\"{}\"", super::escape(text).replace('$', "\\u0024"))
}

struct Written {
    package: String,
    folder: PathBuf,
    files: Vec<(PathBuf, String)>,
}

impl Written {
    fn add(&mut self, name: &str, extension: &str, text: &str) {
        let note = super::export::NOTE;
        let end = if extension == "java" { ";" } else { "" };
        // A list whose items start on lines of their own.
        let text = text.replace(", \n", ",\n");
        let text = format!("{note}package {}{end}\n\n{text}", self.package);
        self.files
            .push((self.folder.join(format!("{name}.{extension}")), text));
    }
}

/// Print a service for every language the environment names a folder for.
pub(super) fn export(service: &Service) -> Result<(), ExportError> {
    let folder = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let package =
        std::env::var("NATIVE_BOUNDARY_PACKAGE").unwrap_or_else(|_| "bindings".to_owned());
    for (variable, extension) in [
        ("NATIVE_BOUNDARY_JAVA", "java"),
        ("NATIVE_BOUNDARY_KOTLIN", "kt"),
    ] {
        if let Some(root) = folder(variable) {
            print(service, &absolute(root)?, &package, extension)?;
        }
    }
    Ok(())
}

fn print(
    service: &Service,
    root: &Path,
    package: &str,
    extension: &str,
) -> Result<(), ExportError> {
    let types = Types::of(service);
    let mut classes = Classes {
        types: &types,
        package,
        found: BTreeMap::new(),
        owners: HashMap::new(),
        current: None,
        problems: BTreeSet::new(),
    };
    let mut streams = 0;
    let mut functions = Vec::new();
    for (number, method) in service.methods.iter().enumerate() {
        let value = classes.shape(method.value, Direction::FromRust);
        let read = match (&value, method.value) {
            (Kind::Stream(item), Shape::Stream(shape)) => {
                let memory = matches!(shape, Shape::Array(_));
                let batch = if memory {
                    (**item).clone()
                } else {
                    Kind::List(item.clone())
                };
                streams += 1;
                let number = service.methods.len() + streams - 1;
                Some((number, if memory { 'a' } else { 'j' }, batch))
            }
            _ => None,
        };
        functions.push(Function {
            method,
            name: free(method.name, &METHODS),
            number,
            constant: constant(method.name),
            arguments: (method.arguments.iter())
                .map(|(name, shape, optional)| {
                    (
                        free(&camel(name), &ARGUMENTS),
                        classes.shape(*shape, Direction::IntoRust),
                        *optional,
                    )
                })
                .collect(),
            error: (method.error).map(|shape| classes.shape(shape, Direction::FromRust)),
            value,
            read,
        });
    }
    for name in service.classes.iter().copied().chain([service.type_name]) {
        if classes.found.contains_key(name) || BUILT_IN.contains(&name) {
            classes.problems.insert(format!(
                "The type `{name}` has a name the generated classes need. Rename it with `#[ts(rename = \"...\")]`"
            ));
        }
    }
    if !classes.problems.is_empty() {
        return Err(ExportError::UnknownShape {
            ty: service.name,
            reasons: classes.problems.into_iter().collect(),
        });
    }
    let mut written = Written {
        package: package.to_owned(),
        folder: package
            .split('.')
            .fold(root.to_owned(), |path, part| path.join(part)),
        files: Vec::new(),
    };
    let entry = format!("s{}", service.java);
    let native = root.join("nativeboundary");
    remove_old_entries(&native, service.name, &entry);
    let entry_file = native.join(&entry).join(format!("Entry.{extension}"));
    if extension == "java" {
        java::print(service, &functions, &classes.found, &mut written);
        written
            .files
            .push((entry_file, java::entry(service.name, &entry)));
    } else {
        kotlin::print(service, &functions, &classes.found, &mut written);
        written
            .files
            .push((entry_file, kotlin::entry(service.name, &entry)));
    }
    write_files(&written.files)
}

/// The first line of an entry names its service, so that a changed one replaces it.
fn entry_note(service: &str) -> String {
    format!("{}// Service: {service}\n", super::export::NOTE)
}

/// The folder of an entry holds the fingerprint, so every change of a signature makes a new one.
fn remove_old_entries(native: &Path, service: &str, current: &str) {
    let note = entry_note(service);
    let Ok(folders) = std::fs::read_dir(native) else {
        return;
    };
    for folder in folders.flatten() {
        if folder.file_name() == *current {
            continue;
        }
        for name in ["Entry.java", "Entry.kt"] {
            let file = folder.path().join(name);
            if std::fs::read_to_string(&file).is_ok_and(|text| text.starts_with(&note)) {
                // One that stays compiles as before and is never asked for.
                let _ = std::fs::remove_file(file);
                let _ = std::fs::remove_dir(folder.path());
            }
        }
    }
}
