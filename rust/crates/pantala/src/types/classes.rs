//! Turns a service and its types into classes. Kotlin, Java and Blood print the same ones, each in its
//! own words.

use std::{
    any::TypeId,
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
};

use super::{
    Direction, ExportError,
    export::{absolute, write_files},
    service::{Method, Service},
    shape::Shape,
    tree::{Body, Content, Describer, Field, Form, Tagging, Variant},
};

mod blood;
mod interface;
mod java;
mod kotlin;
mod words;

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

/// One function that Rust asks an object of the program for.
pub(super) struct Wanted {
    pub name: String,
    pub docs: String,
    pub later: bool,
    /// Names and what they are.
    pub arguments: Vec<(String, Kind)>,
    pub answer: Kind,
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
    /// The program writes its functions.
    Interface(Vec<Wanted>),
}

pub(super) struct Class {
    pub name: String,
    pub docs: String,
    pub holds: Holds,
}

impl Class {
    /// Every class with a constructor that takes values, and those values.
    fn constructors(&self) -> Vec<(&str, Vec<&Kind>)> {
        fn of(parts: &[Part]) -> Vec<&Kind> {
            parts.iter().map(|part| &part.kind).collect()
        }
        match &self.holds {
            Holds::Record(parts) => vec![(&self.name, of(parts))],
            Holds::Tuple(kinds) => vec![(&self.name, kinds.iter().collect())],
            Holds::Choice(_, cases) => cases
                .iter()
                .filter_map(|case| match &case.inside {
                    Inside::Nothing | Inside::One(_) => None,
                    Inside::Tuple(kinds) => Some((&*case.class, kinds.iter().collect())),
                    Inside::Record(parts) => Some((&*case.class, of(parts))),
                })
                .collect(),
            Holds::Named(_) | Holds::Numbered(_) | Holds::Interface(_) => Vec::new(),
        }
    }
}

/// Whether a constructor can take these values. The JVM allows 255 words, and a `long` or `double` is two.
/// `javac` refuses more, but `kotlinc` writes a class that fails when the program first uses it.
fn fits(kinds: &[&Kind], kotlin: bool) -> bool {
    let words = |kind: &&Kind| match kind {
        Kind::Number("i8" | "i16" | "u8" | "u16" | "i32" | "f32" | "u128" | "i128") => 1,
        Kind::Number(_) => 2,
        _ => 1,
    };
    // The object itself. `copy` of a data class also takes a bit for each value left out, and a marker.
    let own = if kotlin {
        2 + kinds.len().div_ceil(32)
    } else {
        1
    };
    own + kinds.iter().map(words).sum::<usize>() <= 255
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
        let name = class(&self.side(direction).types[&id].name);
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
            Form::Object(name) => Kind::Kept(class(name)),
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
            class: class(&variant.own),
            constant,
            wire: variant.name.clone(),
            docs: variant.docs.clone(),
            untagged: untagged || variant.untagged,
            inside,
        }
    }

    /// The class of a variant hides every other of its name. `Corner(Corner)` means the outer one. In Java the
    /// constant of a variant without content does so too: `Url` hides the class `URL`.
    fn tell_apart(&self, outer: &str, cases: &mut [Case]) {
        for case in &mut *cases {
            if case.class == outer {
                case.class.push('_');
            }
        }
        let hidden: HashSet<_> = cases
            .iter()
            .flat_map(|case| [case.class.clone(), case.constant.clone()])
            .collect();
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
                let kept = Kind::Kept(class(name));
                if nullable {
                    Kind::Maybe(Box::new(kept))
                } else {
                    kept
                }
            }
            Shape::CallerObject {
                interface,
                optional,
            } => {
                let object = self.interface(interface, direction);
                if optional {
                    Kind::Maybe(Box::new(object))
                } else {
                    object
                }
            }
            Shape::Stream(item) => Kind::Stream(Box::new(self.shape(*item, direction))),
            Shape::Function { arguments, value } => {
                let back = direction.reversed();
                let arguments = arguments
                    .iter()
                    .map(|shape| self.shape(*shape, back))
                    .collect();
                Kind::Function(arguments, Box::new(self.shape(*value, direction)))
            }
        }
    }
}

/// What generated code mentions without a package. A class of this name would hide it.
const BUILT_IN: [&str; 33] = [
    "Any",
    "Array",
    "Boolean",
    "Byte",
    "ByteArray",
    "CODEC",
    "Class",
    "Companion",
    "Double",
    "DoubleArray",
    "Exception",
    "Float",
    "FloatArray",
    "Int",
    "IntArray",
    "Integer",
    "JvmField",
    "JvmName",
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
    "TABLE",
    "Throwable",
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

/// Java keeps these for types alone, so a field may have such a name and a class may not.
const NO_CLASS: [&str; 5] = ["permits", "record", "sealed", "var", "yield"];

/// The name of a class. A quoted keyword would do in Kotlin, but both languages keep the same names.
fn class(name: &str) -> String {
    if NO_CLASS.contains(&name)
        || java::KEYWORDS.contains(&name)
        || kotlin::KEYWORDS.contains(&name)
    {
        return format!("{name}_");
    }
    free(name, &BUILT_IN)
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
    // A value of this name hides our package from the code that stands around it.
    free(&out, &["pantala"])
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
        let word = if extension == "blood" {
            "namespace"
        } else {
            "package"
        };
        let text = format!("{note}{word} {}{end}\n\n{text}", self.package);
        // Blood describes the package itself in `package.blood`, and macOS and Windows ignore the case.
        // No name of a type has a hyphen.
        let end = if extension == "blood" && name.eq_ignore_ascii_case("package") {
            "-type"
        } else {
            ""
        };
        self.files
            .push((self.folder.join(format!("{name}{end}.{extension}")), text));
    }
}

/// Print a service for every language the environment names a folder for.
pub(super) fn export(service: &Service) -> Result<(), ExportError> {
    let folder = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let package = std::env::var("PANTALA_PACKAGE").unwrap_or_else(|_| "bindings".to_owned());
    for (variable, extension) in [
        ("PANTALA_JAVA", "java"),
        ("PANTALA_KOTLIN", "kt"),
        ("PANTALA_BLOOD", "blood"),
    ] {
        if let Some(root) = folder(variable) {
            if extension != "blood" && !cfg!(feature = "java") {
                return Err(ExportError::UnknownShape {
                    ty: service.name,
                    reasons: vec![format!(
                        "`{variable}` asks for classes that call native methods. Enable the feature `java` of pantala"
                    )],
                });
            }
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
            // A type may have the name of the function in capitals, as `URL` beside `url`.
            constant: format!("{}_CALL", constant(method.name)),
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
    // Everybody writes `mod query` with a `Query` in it. Nobody writes the name of the class for the module.
    let called = |name: &str| match extension {
        "blood" => blood::type_name(&class(name)),
        _ => class(name),
    };
    let own = service.free_type_name(|name| {
        let types = classes.found.keys().map(String::as_str);
        called(name) != name
            || types
                .chain(service.classes.iter().copied())
                .any(|other| called(other) == name)
    });
    for name in service.classes.iter().copied() {
        if classes.found.contains_key(&class(name)) {
            classes.problems.insert(format!(
                "Two types are called `{name}`. Rename one, a record or enum with `#[ts(rename = \"...\")]`"
            ));
        }
    }
    for class in classes.found.values() {
        for (name, kinds) in class.constructors() {
            if extension != "blood" && !fits(&kinds, extension == "kt") {
                classes.problems.insert(format!(
                    "`{name}` has more fields than a class of Java can take. Move some of them into a record of their own"
                ));
            }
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
    if extension == "blood" {
        written.folder = root.join(package);
        blood::print(service, &own, &functions, &classes.found, &mut written);
        written.files.extend(blood::packages(root, package));
        claim(service.name, &written.files)?;
        return write_files(&written.files);
    }
    let entry = format!("s{}", service.java);
    let native = root.join("pantala");
    remove_old_entries(&native, service.name, &entry);
    let entry_file = native.join(&entry).join(format!("Entry.{extension}"));
    if extension == "java" {
        java::print(service, &own, &functions, &classes.found, &mut written);
        written
            .files
            .push((entry_file, java::entry(service.name, &entry)));
    } else {
        kotlin::print(service, &own, &functions, &classes.found, &mut written);
        written
            .files
            .push((entry_file, kotlin::entry(service.name, &entry)));
    }
    claim(service.name, &written.files)?;
    write_files(&written.files)
}

/// All modules of a program share one package, so two of them can want one file for different classes. The second
/// would replace the first, and which of them came second changes from run to run.
fn claim(service: &'static str, files: &[(PathBuf, String)]) -> Result<(), ExportError> {
    static CLAIMED: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());
    let mut claimed = CLAIMED.lock().unwrap_or_else(PoisonError::into_inner);
    for (path, text) in files {
        // On macOS and Windows `Kb.java` and `KB.java` are one file.
        let key = path.to_string_lossy().to_lowercase();
        match claimed.get(&key) {
            Some(other) if other != text => {
                let name = path.file_stem().unwrap_or_default().display();
                return Err(ExportError::UnknownShape {
                    ty: service,
                    reasons: vec![format!(
                        "`{name}` is already another class in the same package. Rename one of the two"
                    )],
                });
            }
            Some(_) => {}
            None => {
                claimed.insert(key, text.clone());
            }
        }
    }
    Ok(())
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

#[cfg(test)]
mod tests {
    use super::{Kind, fits};

    /// The last sizes that a JVM loaded, for classes from `javac` and `kotlinc`.
    #[test]
    fn a_class_that_no_program_can_load_is_refused() {
        for (kind, java, kotlin) in [
            (Kind::Number("i32"), 254, 245),
            (Kind::Number("f64"), 127, 124),
            (Kind::Maybe(Box::new(Kind::Number("f64"))), 254, 245),
        ] {
            assert!(fits(&vec![&kind; java], false) && !fits(&vec![&kind; java + 1], false));
            assert!(fits(&vec![&kind; kotlin], true) && !fits(&vec![&kind; kotlin + 1], true));
        }
    }
}
