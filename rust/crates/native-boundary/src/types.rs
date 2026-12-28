//! TypeScript declarations from Rust types, so both sides of a call share one definition.
//!
//! ```
//! use native_boundary::types::{Config, TS};
//!
//! #[derive(TS)]
//! struct User {
//!     id: u32,
//!     name: Option<String>,
//! }
//!
//! assert_eq!(User::decl(&Config::new()), "type User = { id: number, name: string | null, };");
//! ```
//!
//! Existing `ts-rs` types move over by changing the dependency and the import. The derive,
//! `#[ts(..)]` attributes, `TS_RS_*` variables and `*-impl` features keep their names and meaning.
//! One difference: `serde` attributes are always read. In `ts-rs` a Cargo feature decided that,
//! so an unrelated crate in the same build could change your exported names.

use std::{
    any::TypeId,
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, SocketAddrV4, SocketAddrV6},
    num::{
        NonZeroI8, NonZeroI16, NonZeroI32, NonZeroI64, NonZeroI128, NonZeroIsize, NonZeroU8,
        NonZeroU16, NonZeroU32, NonZeroU64, NonZeroU128, NonZeroUsize,
    },
    ops::{Range, RangeInclusive},
    path::{Component, Path, PathBuf},
};

pub use native_boundary_derive::{TS, WireValues};

pub use crate::types::{export::ExportError, values::WireValues};

#[cfg(feature = "astrolabe-impl")]
mod astrolabe;
#[cfg(feature = "bson-uuid-impl")]
mod bson;
#[cfg(feature = "chrono-impl")]
mod chrono;
#[cfg(feature = "java")]
mod classes;
#[cfg(feature = "either-impl")]
mod either;
mod export;
#[cfg(feature = "calls")]
pub(crate) mod interface;
#[cfg(feature = "jiff-impl")]
mod jiff;
#[cfg(feature = "nonempty-impl")]
mod nonempty;
#[cfg(feature = "serde-json-impl")]
mod serde_json;
#[cfg(feature = "calls")]
pub(crate) mod service;
#[cfg(feature = "calls")]
pub(crate) mod shape;
#[cfg(feature = "tokio-impl")]
mod tokio;
#[cfg(feature = "java")]
#[doc(hidden)]
pub mod tree;
mod values;

/// A type which can be represented in TypeScript.
/// Most of the time, you'd want to derive this trait instead of implementing it manually.
/// This crate implements it for all primitives, most collections, tuples,
/// arrays and containers.
///
/// ### exporting
/// Because Rusts procedural macros are evaluated before other compilation steps, TypeScript
/// bindings __cannot__ be exported during compile time.
///
/// Bindings can be exported within a test, which the derive generates for you by adding `#[ts(export)]`
/// to a type you wish to export to a file.
/// When `cargo test` is run, all types annotated with `#[ts(export)]` and all of their
/// dependencies will be written to `TS_RS_EXPORT_DIR`, or `./bindings` by default.
///
/// For each individual type, path and filename within the output directory can be changed using
/// `#[ts(export_to = "...")]`. By default, the filename will be derived from the name of the type.
///
/// If, for some reason, you need to do this during runtime or cannot use `#[ts(export)]`, bindings
/// can be exported manually using [`TS::export_all`], [`TS::export`], or [`TS::export_to_string`].
///
/// ### serde compatibility
/// The derive reads serde attributes and adjusts the generated TypeScript to match.
/// Not all serde attributes are supported yet - if you use an unsupported attribute, you'll see a
/// warning. These warnings can be disabled by enabling the `no-serde-warnings` cargo feature.
///
/// ### container attributes
/// attributes applicable for both structs and enums
///
/// - **`#[ts(crate = "..")]`** \
///   Generates code which references the module passed to it instead of defaulting to `::native_boundary::types`
///   This is useful for cases where you have to re-export the crate.
///
/// - **`#[ts(export)]`** \
///   Generates a test which will export the type, by default to `bindings/<name>.ts` when running
///   `cargo test`. The default base directory can be overridden with the `TS_RS_EXPORT_DIR` environment variable.
///   Adding the variable to a project's [config.toml](https://doc.rust-lang.org/cargo/reference/config.html#env) can
///   make it easier to manage.
///   ```toml
///   # <project-root>/.cargo/config.toml
///   [env]
///   TS_RS_EXPORT_DIR = { value = "<OVERRIDE_DIR>", relative = true }
///   ```
///
/// - **`#[ts(export_to = "..")]`** \
///   Specifies where the type should be exported to. Defaults to `<name>.ts`.
///   The path given to the `export_to` attribute is relative to the `TS_RS_EXPORT_DIR` environment variable,
///   or, if `TS_RS_EXPORT_DIR` is not set, to `./bindings`
///   If the provided path ends in a trailing `/`, it is interpreted as a directory.
///   This attribute also accepts arbitrary expressions.
///   Note that you need to add the `export` attribute as well, in order to generate a test which exports the type.
///
/// - **`#[ts(as = "..")]`** \
///   Overrides the type used in Typescript, using the provided Rust type instead. \
///   This is useful when you have a custom serializer and deserializer and don't want to implement `TS` manually
///
/// - **`#[ts(type = "..")]`** \
///   Overrides the type used in TypeScript. \
///   This is useful when you have a custom serializer and deserializer and don't want to implement `TS` manually
///
/// - **`#[ts(rename = "..")]`** \
///   Sets the typescript name of the generated type. \
///   Also accepts expressions, e.g `#[ts(rename = module_path!().rsplit_once("::").unwrap().1)]`.
///
/// - **`#[ts(rename_all = "..")]`** \
///   Rename all fields/variants of the type. \
///   Valid values are `lowercase`, `UPPERCASE`, `camelCase`, `snake_case`, `PascalCase`, `SCREAMING_SNAKE_CASE`, "kebab-case" and "SCREAMING-KEBAB-CASE"
///
/// - **`#[ts(concrete(..)]`** \
///   Disables one ore more generic type parameters by specifying a concrete type for them. \
///   The resulting TypeScript definition will not be generic over these parameters and will use the
///   provided type instead. \
///   This is especially useful for generic types containing associated types. Since TypeScript does
///   not have an equivalent construct to associated types, we cannot generate a generic definition
///   for them. Using `#[ts(concrete(..)]`, we can however generate a non-generic definition. \
///   Example:
///   ```
///   # use native_boundary::types::TS;
///   ##[derive(TS)]
///   ##[ts(concrete(I = std::vec::IntoIter<String>))]
///   struct SearchResult<I: Iterator>(Vec<I::Item>);
///   // will always generate `type SearchResult = Array<String>`.
///   ```
///
/// - **`#[ts(bound)]`** \
///   Override the bounds generated on the `TS` implementation for this type. This is useful in
///   combination with `#[ts(concrete)]`, when the type's generic parameters aren't directly used
///   in a field or variant.
///
///   Example:
///   ```
///   # use native_boundary::types::TS;
///
///   trait Container {
///       type Value: TS;
///   }
///
///   struct MyContainer;
///
///   ##[derive(TS)]
///   struct MyValue;
///
///   impl Container for MyContainer {
///       type Value = MyValue;
///   }
///
///   ##[derive(TS)]
///   ##[ts(export, concrete(C = MyContainer))]
///   struct Inner<C: Container> {
///       value: C::Value,
///   }
///
///   ##[derive(TS)]
///   // Without `#[ts(bound)]`, `#[derive(TS)]` would generate an unnecessary
///   // `C: TS` bound
///   ##[ts(export, concrete(C = MyContainer), bound = "C::Value: TS")]
///   struct Outer<C: Container> {
///       inner: Inner<C>,
///   }
///   ```
///
/// ### struct attributes
/// - **`#[ts(tag = "..")]`** \
///   Include the structs name (or value of `#[ts(rename = "..")]`) as a field with the given key.
///
/// - **`#[ts(optional_fields)]`** \
///   Makes all `Option<T>` fields in a struct optional. \
///   If `#[ts(optional_fields)]` is present, `t?: T` is generated for every `Option<T>` field of the struct.
///   If `#[ts(optional_fields = nullable)]` is present, `t?: T | null` is generated for every `Option<T>` field of the struct.
///
/// ### struct field attributes
///
/// - **`#[ts(type = "..")]`** \
///   Overrides the type used in TypeScript. \
///   This is useful when there's a type for which you cannot derive `TS`.
///
/// - **`#[ts(as = "..")]`** \
///   Overrides the type of the annotated field, using the provided Rust type instead. \
///   This is useful when there's a type for which you cannot derive `TS`.
///   `_` may be used to refer to the type of the field, e.g `#[ts(as = "Option<_>")]`.
///
/// - **`#[ts(rename = "..")]`** \
///   Renames this field. To rename all fields of a struct, see the container attribute `#[ts(rename_all = "..")]`.
///
/// - **`#[ts(inline)]`** \
///   Inlines the type of this field, replacing its name with its definition.
///
/// - **`#[ts(skip)]`** \
///   Skips this field, omitting it from the generated *TypeScript* type.
///
/// - **`#[ts(optional)]`** \
///   May be applied on a struct field of type `Option<T>`. By default, such a field would turn into `t: T | null`. \
///   If `#[ts(optional)]` is present, `t?: T` is generated instead.
///   If `#[ts(optional = nullable)]` is present, `t?: T | null` is generated.
///   `#[ts(optional = false)]` can override the behaviour for this field if `#[ts(optional_fields)]`
///   is present on the struct itself.
///
/// - **`#[ts(flatten)]`** \
///   Flatten this field, inlining all the keys of the field's type into its parent.
///
/// ### enum attributes
///
/// - **`#[ts(tag = "..")]`** \
///   Changes the representation of the enum to store its tag in a separate field. \
///   See [the serde docs](https://serde.rs/enum-representations.html) for more information.
///
/// - **`#[ts(content = "..")]`** \
///   Changes the representation of the enum to store its content in a separate field. \
///   See [the serde docs](https://serde.rs/enum-representations.html) for more information.
///
/// - **`#[ts(untagged)]`** \
///   Changes the representation of the enum to not include its tag. \
///   See [the serde docs](https://serde.rs/enum-representations.html) for more information.
///
/// - **`#[ts(rename_all = "..")]`** \
///   Rename all variants of this enum. \
///   Valid values are `lowercase`, `UPPERCASE`, `camelCase`, `snake_case`, `PascalCase`, `SCREAMING_SNAKE_CASE`, "kebab-case" and "SCREAMING-KEBAB-CASE"
///
/// - **`#[ts(rename_all_fields = "..")]`** \
///   Renames the fields of all the struct variants of this enum. This is equivalent to using
///   `#[ts(rename_all = "..")]` on all of the enum's variants.
///   Valid values are `lowercase`, `UPPERCASE`, `camelCase`, `snake_case`, `PascalCase`, `SCREAMING_SNAKE_CASE`, "kebab-case" and "SCREAMING-KEBAB-CASE"
///
/// - **`#[ts(repr(enum))]`** \
///   Exports the enum as a TypeScript enum instead of type union. \
///   Discriminants (`= {integer}`) are included in the exported enum's variants
///   If `#[ts(repr(enum = name))]` is used, all variants without a discriminant will be exported
///   as `VariantName = "VariantName"`
///
/// ### enum variant attributes
///
/// - **`#[ts(rename = "..")]`** \
///   Renames this variant. To rename all variants of an enum, see the container attribute `#[ts(rename_all = "..")]`.
///   This attribute also accepts expressions, e.g `#[ts(rename = module_path!().rsplit_once("::").unwrap().1)]`.
///
/// - **`#[ts(skip)]`** \
///   Skip this variant, omitting it from the generated *TypeScript* type.
///
/// - **`#[ts(untagged)]`** \
///   Changes this variant to be treated as if the enum was untagged, regardless of the enum's tag
///   and content attributes
///
/// - **`#[ts(rename_all = "..")]`** \
///   Renames all the fields of a struct variant. \
///   Valid values are `lowercase`, `UPPERCASE`, `camelCase`, `snake_case`, `PascalCase`, `SCREAMING_SNAKE_CASE`, "kebab-case" and "SCREAMING-KEBAB-CASE"
///   <br/><br/>
#[diagnostic::on_unimplemented(
    note = "derive `TS` for a type of your own. An object that the caller implements crosses only as an argument, `Arc<dyn Trait>`, never inside another value or as an answer"
)]
pub trait TS {
    /// If this type does not have generic parameters, then `WithoutGenerics` should just be `Self`.
    /// If the type does have generic parameters, then all generic parameters must be replaced with
    /// a dummy type, e.g `native_boundary::types::Dummy` or `()`. \
    /// The only requirement for these dummy types is that `EXPORT_TO` must be `None`.
    ///
    /// # Example:
    /// ```
    /// use native_boundary::types::TS;
    /// struct GenericType<A, B>(A, B);
    /// impl<A, B> TS for GenericType<A, B> {
    ///     type WithoutGenerics = GenericType<native_boundary::types::Dummy, native_boundary::types::Dummy>;
    ///     type OptionInnerType = Self;
    ///     // ...
    ///     # fn name(_: &native_boundary::types::Config) -> String { todo!() }
    ///     # fn inline(_: &native_boundary::types::Config) -> String { todo!() }
    /// }
    /// ```
    type WithoutGenerics: TS + ?Sized;

    /// If the implementing type is `std::option::Option<T>`, then this associated type is set to `T`.
    /// All other implementations of `TS` should set this type to `Self` instead.
    type OptionInnerType: ?Sized;

    #[doc(hidden)]
    const IS_OPTION: bool = false;

    #[doc(hidden)]
    const IS_ENUM: bool = false;

    #[doc(hidden)]
    const CROSSING: Crossing = Crossing::Plain;

    /// Changes when the source of this type does. The types inside it have their own. A generated
    /// service compares all of them, so a library with another field is refused. A handwritten
    /// implementation leaves zero, and its changes go unnoticed.
    #[doc(hidden)]
    const SHAPE: u64 = 0;

    /// JSDoc comment to describe this type in TypeScript - when `TS` is derived, docs are
    /// automatically read from your doc comments or `#[doc = ".."]` attributes
    fn docs() -> Option<String> {
        None
    }

    /// Identifier of this type, excluding generic parameters.
    fn ident(cfg: &Config) -> String {
        // by default, fall back to `TS::name()`.
        let name = <Self as crate::types::TS>::name(cfg);

        match name.find('<') {
            Some(i) => name[..i].to_owned(),
            None => name,
        }
    }

    /// Declaration of this type, e.g. `type User = { user_id: number, ... }`.
    /// This function will panic if the type has no declaration.
    ///
    /// If this type is generic, then all provided generic parameters will be swapped for
    /// placeholders, resulting in a generic typescript definition.
    /// Both `SomeType::<i32>::decl()` and `SomeType::<String>::decl()` will therefore result in
    /// the same TypeScript declaration `type SomeType<A> = ...`.
    fn decl(cfg: &Config) -> String {
        panic!("{} cannot be declared", Self::name(cfg))
    }

    /// Declaration of this type using the supplied generic arguments.
    /// The resulting TypeScript definition will not be generic. For that, see `TS::decl()`.
    /// If this type is not generic, then this function is equivalent to `TS::decl()`.
    fn decl_concrete(cfg: &Config) -> String {
        panic!("{} cannot be declared", Self::name(cfg))
    }

    /// Name of this type in TypeScript, including generic parameters
    fn name(cfg: &Config) -> String;

    /// Formats this types definition in TypeScript, e.g `{ user_id: number }`.
    /// This function will panic if the type cannot be inlined.
    fn inline(cfg: &Config) -> String;

    /// Flatten a type declaration.
    /// This function will panic if the type cannot be flattened.
    fn inline_flattened(cfg: &Config) -> String {
        panic!("{} cannot be flattened", Self::name(cfg))
    }

    /// Iterates over all dependency of this type.
    fn visit_dependencies(_: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
    }

    /// Iterates over all type parameters of this type.
    fn visit_generics(_: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
    }

    /// What this type holds, for languages other than TypeScript. A handwritten implementation is
    /// taken at its word: what its TypeScript says, where that is simple enough.
    #[cfg(feature = "java")]
    #[doc(hidden)]
    fn describe(_: &mut tree::Describer) -> tree::Form
    where
        Self: 'static,
    {
        tree::Form::stated(&Self::name(&Config::default()))
    }

    /// Resolves all dependencies of this type recursively.
    fn dependencies(cfg: &Config) -> Vec<Dependency>
    where
        Self: 'static,
    {
        struct Visit<'a>(&'a Config, &'a mut Vec<Dependency>);
        impl TypeVisitor for Visit<'_> {
            fn direction(&self) -> Option<Direction> {
                self.0.direction
            }

            fn visit<T: TS + 'static + ?Sized>(&mut self) {
                let Visit(cfg, deps) = self;
                if let Some(dep) = Dependency::from_ty::<T>(cfg) {
                    deps.push(dep);
                }
            }
        }

        let mut deps: Vec<Dependency> = vec![];
        Self::visit_dependencies(&mut Visit(cfg, &mut deps));
        deps
    }

    /// Manually export this type to the filesystem.
    /// To export this type together with all of its dependencies, use [`TS::export_all`].
    ///
    /// # Automatic Exporting
    /// Types annotated with `#[ts(export)]`, together with all of their dependencies, will be
    /// exported automatically whenever `cargo test` is run.
    /// In that case, there is no need to manually call this function.
    ///
    /// To alter the filename or path of the type within the target directory,
    /// use `#[ts(export_to = "...")]`.
    fn export(cfg: &Config) -> Result<(), ExportError>
    where
        Self: 'static,
    {
        export::export::<Self>(cfg)
    }

    /// Manually export this type to the filesystem, together with all of its dependencies.
    /// To export only this type, without its dependencies, use [`TS::export`].
    ///
    /// # Automatic Exporting
    /// Types annotated with `#[ts(export)]`, together with all of their dependencies, will be
    /// exported automatically whenever `cargo test` is run.
    /// In that case, there is no need to manually call this function.
    ///
    /// To alter the filenames or paths of the types within the target directory,
    /// use `#[ts(export_to = "...")]`.
    fn export_all(cfg: &Config) -> Result<(), ExportError>
    where
        Self: 'static,
    {
        export::export_all::<Self>(cfg)
    }

    /// Manually generate bindings for this type, returning a [`String`].
    /// This function does not format the output, even if the `format` feature is enabled.
    ///
    /// # Automatic Exporting
    /// Types annotated with `#[ts(export)]`, together with all of their dependencies, will be
    /// exported automatically whenever `cargo test` is run.
    /// In that case, there is no need to manually call this function.
    fn export_to_string(cfg: &Config) -> Result<String, ExportError>
    where
        Self: 'static,
    {
        export::export_to_string::<Self>(cfg)
    }

    /// Returns the output path to where `T` should be exported, relative to the output directory.
    /// The returned path does _not_ include any base directory.
    ///
    /// When deriving `TS`, the output path can be altered using `#[ts(export_to = "...")]`.
    /// See the documentation of [`TS`] for more details.
    ///
    /// If `T` cannot be exported (e.g because it's a primitive type), this function will return
    /// `None`.
    fn output_path() -> Option<PathBuf> {
        None
    }
}

/// A visitor used to iterate over all dependencies or generics of a type.
/// When an instance of [`TypeVisitor`] is passed to [`TS::visit_dependencies`] or
/// [`TS::visit_generics`], the [`TypeVisitor::visit`] method will be invoked for every dependency
/// or generic parameter respectively.
pub trait TypeVisitor: Sized {
    /// Called once per visited type. A type can be visited more than once.
    fn visit<T: TS + 'static + ?Sized>(&mut self);

    /// Which declaration the visits are for. Without one, the types of the legacy declaration.
    fn direction(&self) -> Option<Direction> {
        None
    }

    /// Called with the reason when an attribute hides the JSON of a field in this direction.
    fn unknown_shape(&mut self, _reason: &str) {}

    /// Called for a type whose definition stands in place of its name. Only what it depends on is
    /// visited then.
    #[doc(hidden)]
    fn inlined<T: TS + 'static + ?Sized>(&mut self) {}
}

/// FNV-1a, small enough to run in the compiler.
#[doc(hidden)]
pub const fn shape_of(text: &str) -> u64 {
    let (bytes, mut hash, mut at) = (text.as_bytes(), 0xcbf2_9ce4_8422_2325_u64, 0);
    while at < bytes.len() {
        hash = (hash ^ bytes[at] as u64).wrapping_mul(0x0100_0000_01b3);
        at += 1;
    }
    hash
}

/// How a value travels in an exported call.
#[doc(hidden)]
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Crossing {
    /// As JSON.
    Plain,
    /// Beside the JSON.
    Bytes,
    /// As its digits inside the JSON.
    BigInt,
    /// By number. The generated service declares its type.
    Object,
}

/// Which way a value crosses the boundary. Rust often writes a shape it would not require back:
/// it can omit an empty field, read a missing one as a default or go by another name.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    /// JavaScript sends the value and Rust reads it. Describes what Rust accepts.
    IntoRust,
    /// Rust sends the value and JavaScript reads it. Describes what Rust writes.
    FromRust,
}

impl Direction {
    /// Which way the other side of a function crosses.
    #[cfg(feature = "calls")]
    pub(crate) fn reversed(self) -> Self {
        match self {
            Self::IntoRust => Self::FromRust,
            Self::FromRust => Self::IntoRust,
        }
    }
}

/// A typescript type which is depended upon by other types.
/// This information is required for generating the correct import statements.
#[derive(Debug, Eq, PartialEq)]
pub struct Dependency {
    /// Type ID of the rust type
    pub type_id: TypeId,
    /// Name of the type in TypeScript
    pub ts_name: String,
    /// Path to where the type would be exported. By default, a filename is derived from the types
    /// name, which can be customized with `#[ts(export_to = "..")]`.
    /// This path does _not_ include a base directory.
    pub output_path: PathBuf,
}

impl Ord for Dependency {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.output_path
            .cmp(&other.output_path)
            .then_with(|| self.ts_name.cmp(&other.ts_name))
            .then_with(|| self.type_id.cmp(&other.type_id))
    }
}

impl PartialOrd for Dependency {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl Dependency {
    /// Constructs a [`Dependency`] from the given type `T`.
    /// If `T` is not exportable (meaning `T::EXPORT_TO` is `None`), this function will return
    /// `None`
    pub fn from_ty<T: TS + 'static + ?Sized>(cfg: &Config) -> Option<Self> {
        let output_path = <T as crate::types::TS>::output_path()?;
        Some(Dependency {
            type_id: TypeId::of::<T>(),
            ts_name: <T as crate::types::TS>::ident(cfg),
            output_path,
        })
    }
}

/// Configuration that affects the generation of TypeScript bindings and how they are exported.  
#[derive(Clone)]
pub struct Config {
    // TS_RS_LARGE_INT
    large_int_type: String,
    // TS_RS_USE_V11_HASHMAP
    use_v11_hashmap: bool,
    // TS_RS_EXPORT_DIR
    export_dir: PathBuf,
    // TS_RS_IMPORT_EXTENSION
    import_extension: Option<String>,
    array_tuple_limit: usize,
    direction: Option<Direction>,
    /// Whether every type stays in the output folder, even one that names a place outside it.
    self_contained: bool,
    /// What the file being written calls an imported type, by the file and name it is exported
    /// under. Holds only types whose own name was already taken in that file.
    aliases: HashMap<(PathBuf, String), String>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            large_int_type: "bigint".to_owned(),
            use_v11_hashmap: false,
            export_dir: "./bindings".into(),
            import_extension: None,
            array_tuple_limit: 64,
            direction: None,
            self_contained: false,
            aliases: HashMap::new(),
        }
    }
}

impl Config {
    /// Creates a new `Config` with default values.  
    pub fn new() -> Self {
        Self::default()
    }

    /// Creates a new `Config` with values read from environment variables.
    ///
    /// | Variable                 | Description                                                         | Default      |
    /// |--------------------------|---------------------------------------------------------------------|--------------|
    /// | `TS_RS_EXPORT_DIR`       | Base directory into which bindings will be exported                 | `./bindings` |
    /// | `TS_RS_IMPORT_EXTENSION` | File extension used in `import` statements                          | *none*       |
    /// | `TS_RS_LARGE_INT`        | Binding used for large integer types (`i64`, `u64`, `i128`, `u128`) | `bigint`     |
    pub fn from_env() -> Self {
        let mut cfg = Self::default();

        if let Ok(ty) = std::env::var("TS_RS_LARGE_INT") {
            cfg = cfg.with_large_int(ty);
        }

        if let Ok(dir) = std::env::var("TS_RS_EXPORT_DIR") {
            cfg = cfg.with_out_dir(dir);
        }

        if let Ok(ext) = std::env::var("TS_RS_IMPORT_EXTENSION")
            && !ext.trim().is_empty()
        {
            cfg = cfg.with_import_extension(Some(ext));
        }

        #[allow(deprecated)]
        if let Ok("1" | "true" | "on" | "yes") = std::env::var("TS_RS_USE_V11_HASHMAP").as_deref() {
            cfg = cfg.with_v11_hashmap();
        }

        cfg
    }

    /// Sets the TypeScript type used to represent large integers.
    /// Here, "large" refers to integers that can not be losslessly stored using the 64-bit "binary64" IEEE 754 float format used by JavaScript.  
    /// Those include `u64`, `i64, `u128`, and `i128`.
    ///
    /// Default: `"bigint"`
    pub fn with_large_int(mut self, ty: impl Into<String>) -> Self {
        self.large_int_type = ty.into();
        self
    }

    /// Returns the TypeScript type used to represent large integers.
    pub fn large_int(&self) -> &str {
        &self.large_int_type
    }

    /// When enabled, `HashMap<K, V>` and similar types will always be translated to `{ [key in K]?: V }`.  
    /// Normally, with this option disabled, `{ [key in K]: V }` is generated instead, unless the key `K` is an enum.  
    /// This option is only intended to aid migration and will be removed in a future release.
    ///
    /// Default: disabled
    #[deprecated = "this option is merely meant to aid migration to v12 and will be removed in a future release"]
    pub fn with_v11_hashmap(mut self) -> Self {
        self.use_v11_hashmap = true;
        self
    }

    /// Sets the output directory into which bindings will be exported.  
    /// This affects `TS::export`, `TS::export_all`, and the automatic export of types annotated with `#[ts(export)]` when `cargo test` is run.
    ///
    /// Default: `./bindings`
    pub fn with_out_dir(mut self, dir: impl Into<PathBuf>) -> Self {
        self.export_dir = dir.into();
        self
    }

    /// Returns the output directory into which bindings will be exported.
    pub fn out_dir(&self) -> &Path {
        &self.export_dir
    }

    /// Sets the file extension used for `import` statements in generated TypeScript files.  
    ///
    /// Default: `None`
    pub fn with_import_extension(mut self, ext: Option<impl Into<String>>) -> Self {
        self.import_extension = ext.map(Into::into);
        self
    }

    /// Returns the file extension used for `import` statements in generated TypeScript files.  
    pub fn import_extension(&self) -> Option<&str> {
        self.import_extension.as_deref()
    }

    /// Sets the maximum size of arrays (`[T; N]`) up to which they are treated as TypeScript tuples (`[T, T, ...]`).  
    /// Arrays beyond this size will instead result in a TypeScript array (`Array<T>`).
    ///
    /// Default: `64`
    pub fn with_array_tuple_limit(mut self, limit: usize) -> Self {
        self.array_tuple_limit = limit;
        self
    }

    /// Returns the maximum size of arrays (`[T; N]`) up to which they are treated as TypeScript tuples (`[T, T, ...]`).  
    pub fn array_tuple_limit(&self) -> usize {
        self.array_tuple_limit
    }

    /// Declare exactly what serde reads or writes, instead of the one compromise `ts-rs` prints for
    /// both. Names stay the same, so give each direction its own [output folder](Self::with_out_dir).
    ///
    /// | Serde | [`Direction::IntoRust`] | [`Direction::FromRust`] |
    /// |---|---|---|
    /// | `Option<T>` | `x?: T \| null` | `x: T \| null` |
    /// | `default` on the field or struct | `x?: T` | `x: T` |
    /// | `skip_serializing_if` | no effect | `x?: T` |
    /// | `skip_serializing`, `skip_deserializing` | absent if never read | absent if never written |
    /// | `rename(serialize = "a", deserialize = "b")` | `b` | `a` |
    /// | `transparent` | the inner type | the inner type |
    ///
    /// `with`, `serialize_with`, `deserialize_with`, `into`, `from` and `try_from` hide the JSON from
    /// the derive. Exporting such a type fails until it says what crosses, for example
    /// `#[ts(type(deserialize = "string | null"))]`. The `type`, `as`, `rename` and `rename_all`
    /// attributes all take `serialize` and `deserialize`.
    ///
    /// `#[ts(optional)]` has no effect here, because serde alone decides what can be missing. A
    /// hand-written `Serialize` or `Deserialize` is invisible to the derive, so use `#[ts(as)]` there.
    ///
    /// Default: none, the declaration `ts-rs` prints
    pub fn with_direction(mut self, direction: Direction) -> Self {
        self.direction = Some(direction);
        self
    }

    /// Which way the declared values cross.
    pub fn direction(&self) -> Option<Direction> {
        self.direction
    }

    /// Where a type goes. A service declares one type once per direction, so a type with a fixed
    /// place such as `#[ts(export_to = "../client/")]` would put both declarations into one file.
    fn file_for(&self, output_path: &Path) -> PathBuf {
        // A class starts with `./` because it does belong beside the folders, in the file of its service.
        let outside = !matches!(
            output_path.components().next(),
            Some(Component::Normal(_) | Component::CurDir)
        );
        match output_path.file_name() {
            Some(name) if self.self_contained && outside => self.export_dir.join(name),
            _ => self.export_dir.join(output_path),
        }
    }

    /// Rust only reads what it is given, so a caller can pass a list it must not change itself.
    pub fn readonly(&self, modifier: &'static str) -> &'static str {
        match self.direction {
            Some(Direction::IntoRust) => modifier,
            _ => "",
        }
    }

    /// The name a derived type goes by in the file being written.
    #[doc(hidden)]
    pub fn local_name(&self, name: String, exported_to: fn() -> Option<PathBuf>) -> String {
        // Almost no file needs an alias, so skip building the path.
        if self.aliases.is_empty() {
            return name;
        }
        let Some(path) = exported_to() else {
            return name;
        };
        let key = (path, name);
        self.aliases.get(&key).cloned().unwrap_or(key.1)
    }
}

/// Stands where a type would, for callers that print a declaration without exporting it.
#[doc(hidden)]
pub fn unknown_shape(reason: &str) -> String {
    panic!("{reason}")
}

/// Text that stands between double quotes in the output.
#[doc(hidden)]
pub fn escape(text: impl AsRef<str>) -> String {
    let mut out = String::new();
    for c in text.as_ref().chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            // Java reads `\u000a` as a real line break, even inside a text.
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            // JavaScript also ends a line at the last two.
            c if c.is_control() || matches!(c, '\u{2028}' | '\u{2029}') => {
                out.push_str(&format!("\\u{:04x}", u32::from(c)));
            }
            c => out.push(c),
        }
    }
    out
}

#[doc(hidden)]
#[diagnostic::on_unimplemented(
    message = "`#[ts(optional)]` can only be used on fields of type `Option`",
    note = "`#[ts(optional)]` was used on a field of type {Self}, which is not permitted",
    label = "`#[ts(optional)]` is not allowed on field of type {Self}"
)]
pub trait IsOption {
    type Inner;
}

impl<T> IsOption for Option<T> {
    type Inner = T;
}

// generate impls for primitive types
macro_rules! impl_primitives {
    ($($($ty:ty),* => $l:expr),*) => { $($(
        impl TS for $ty {
            type WithoutGenerics = Self;
            type OptionInnerType = Self;
            const SHAPE: u64 = $crate::types::shape_of(stringify!($ty));
            fn name(_: &$crate::types::Config) -> String { String::from($l) }
            fn inline(cfg: &$crate::types::Config) -> String { <Self as $crate::types::TS>::name(cfg) }
            #[cfg(feature = "java")]
            fn describe(_: &mut $crate::types::tree::Describer) -> $crate::types::tree::Form {
                $crate::types::tree::Form::of(stringify!($ty), $l)
            }
        }
    )*)* };
}

// generate impls for big integers
macro_rules! impl_large_integers {
    ($($ty:ty),*) => { $(
        impl TS for $ty {
            type WithoutGenerics = Self;
            type OptionInnerType = Self;
            const SHAPE: u64 = $crate::types::shape_of(stringify!($ty));
            fn name(cfg: &$crate::types::Config) -> String { cfg.large_int_type.clone() }
            fn inline(cfg: &$crate::types::Config) -> String { <Self as $crate::types::TS>::name(cfg) }
            #[cfg(feature = "java")]
            fn describe(_: &mut $crate::types::tree::Describer) -> $crate::types::tree::Form {
                $crate::types::tree::Form::of(stringify!($ty), "")
            }
        }
    )* };
}

// generate impls for tuples
macro_rules! impl_tuples {
    ( impl $($i:ident),* ) => {
        impl<$($i: TS),*> TS for ($($i,)*) {
            type WithoutGenerics = (Dummy, );
            type OptionInnerType = Self;
            const SHAPE: u64 = $crate::types::shape_of(stringify!(($($i,)*)));
            fn name(cfg: &$crate::types::Config) -> String {
                format!("{}[{}]", cfg.readonly("readonly "), [$(<$i as $crate::types::TS>::name(cfg)),*].join(", "))
            }
            fn inline(_: &$crate::types::Config) -> String {
                panic!("tuple cannot be inlined!");
            }
            fn visit_generics(v: &mut impl TypeVisitor)
            where
                Self: 'static
            {
                $(
                    v.visit::<$i>();
                    <$i as $crate::types::TS>::visit_generics(v);
                )*
            }
            fn inline_flattened(_: &$crate::types::Config) -> String { panic!("tuple cannot be flattened") }
            #[cfg(feature = "java")]
            fn describe(d: &mut $crate::types::tree::Describer) -> $crate::types::tree::Form
            where
                Self: 'static,
            {
                $crate::types::tree::Form::Tuple(vec![$(<$i as $crate::types::TS>::describe(d)),*])
            }
            fn decl(_: &$crate::types::Config) -> String { panic!("tuple cannot be declared") }
            fn decl_concrete(_: &$crate::types::Config) -> String { panic!("tuple cannot be declared") }
        }
    };
    ( $i2:ident $(, $i:ident)* ) => {
        impl_tuples!(impl $i2 $(, $i)* );
        impl_tuples!($($i),*);
    };
    () => {};
}

// generate impls for wrapper types
macro_rules! impl_wrapper {
    ($($t:tt)*) => {
        $($t)* {
            type WithoutGenerics = Self;
            type OptionInnerType = Self;
            const SHAPE: u64 = <T as $crate::types::TS>::SHAPE;
            fn name(cfg: &$crate::types::Config) -> String { <T as $crate::types::TS>::name(cfg) }
            fn inline(cfg: &$crate::types::Config) -> String { <T as $crate::types::TS>::inline(cfg) }
            fn inline_flattened(cfg: &$crate::types::Config) -> String { <T as $crate::types::TS>::inline_flattened(cfg) }
            fn visit_dependencies(v: &mut impl TypeVisitor)
            where
                Self: 'static,
            {
                <T as $crate::types::TS>::visit_dependencies(v);
            }

            fn visit_generics(v: &mut impl TypeVisitor)
            where
                Self: 'static,
            {
                <T as $crate::types::TS>::visit_generics(v);
                v.visit::<T>();
            }
            #[cfg(feature = "java")]
            fn describe(d: &mut $crate::types::tree::Describer) -> $crate::types::tree::Form
            where
                Self: 'static,
            {
                <T as $crate::types::TS>::describe(d)
            }
            fn decl(_: &$crate::types::Config) -> String { panic!("wrapper type cannot be declared") }
            fn decl_concrete(_: &$crate::types::Config) -> String { panic!("wrapper type cannot be declared") }
        }
    };
}

// implement TS for the $shadow, deferring to the impl $s
macro_rules! impl_shadow {
    (as $s:ty: $($impl:tt)*) => {
        $crate::types::impl_shadow!(as $s, holding (|d| <$s as $crate::types::TS>::describe(d)): $($impl)*);
    };
    (as $s:ty, holding ($describe:expr): $($impl:tt)*) => {
        $($impl)* {
            type WithoutGenerics = <$s as $crate::types::TS>::WithoutGenerics;
            type OptionInnerType = <$s as $crate::types::TS>::OptionInnerType;
            const SHAPE: u64 = <$s as $crate::types::TS>::SHAPE;
            fn ident(cfg: &$crate::types::Config) -> String { <$s as $crate::types::TS>::ident(cfg) }
            fn name(cfg: &$crate::types::Config) -> String { <$s as $crate::types::TS>::name(cfg) }
            fn inline(cfg: &$crate::types::Config) -> String { <$s as $crate::types::TS>::inline(cfg) }
            fn inline_flattened(cfg: &$crate::types::Config) -> String { <$s as $crate::types::TS>::inline_flattened(cfg) }
            fn visit_dependencies(v: &mut impl $crate::types::TypeVisitor)
            where
                Self: 'static,
            {
                <$s as $crate::types::TS>::visit_dependencies(v);
            }
            fn visit_generics(v: &mut impl $crate::types::TypeVisitor)
            where
                Self: 'static,
            {
                <$s as $crate::types::TS>::visit_generics(v);
            }
            #[cfg(feature = "java")]
            fn describe(d: &mut $crate::types::tree::Describer) -> $crate::types::tree::Form
            where
                Self: 'static,
            {
                let describe: fn(&mut $crate::types::tree::Describer) -> $crate::types::tree::Form = $describe;
                describe(d)
            }
            fn decl(cfg: &$crate::types::Config) -> String { <$s as $crate::types::TS>::decl(cfg) }
            fn decl_concrete(cfg: &$crate::types::Config) -> String { <$s as $crate::types::TS>::decl_concrete(cfg) }
            fn output_path() -> Option<std::path::PathBuf> { <$s as $crate::types::TS>::output_path() }
        }
    };
}

impl<T: TS> TS for Option<T> {
    type WithoutGenerics = Self;
    type OptionInnerType = T;
    const IS_OPTION: bool = true;
    const SHAPE: u64 = shape_of("Option");

    #[cfg(feature = "java")]
    fn describe(d: &mut tree::Describer) -> tree::Form
    where
        Self: 'static,
    {
        tree::Form::Option(Box::new(T::describe(d)))
    }

    fn name(cfg: &Config) -> String {
        format!("{} | null", T::name(cfg))
    }

    fn inline(cfg: &Config) -> String {
        format!("{} | null", T::inline(cfg))
    }

    fn visit_dependencies(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        <T as crate::types::TS>::visit_dependencies(v);
    }

    fn visit_generics(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        <T as crate::types::TS>::visit_generics(v);
        v.visit::<T>();
    }
}

impl<T: TS, E: TS> TS for Result<T, E> {
    type WithoutGenerics = Result<Dummy, Dummy>;
    type OptionInnerType = Self;
    const SHAPE: u64 = shape_of("Result");

    #[cfg(feature = "java")]
    fn describe(d: &mut tree::Describer) -> tree::Form
    where
        Self: 'static,
    {
        tree::Form::Outcome(Box::new(T::describe(d)), Box::new(E::describe(d)))
    }

    fn name(cfg: &Config) -> String {
        format!("{{ Ok : {} }} | {{ Err : {} }}", T::name(cfg), E::name(cfg))
    }

    fn inline(cfg: &Config) -> String {
        format!(
            "{{ Ok : {} }} | {{ Err : {} }}",
            T::inline(cfg),
            E::inline(cfg)
        )
    }

    fn visit_dependencies(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        <T as crate::types::TS>::visit_dependencies(v);
        <E as crate::types::TS>::visit_dependencies(v);
    }

    fn visit_generics(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        <T as crate::types::TS>::visit_generics(v);
        v.visit::<T>();
        <E as crate::types::TS>::visit_generics(v);
        v.visit::<E>();
    }
}

impl<T: TS> TS for Vec<T> {
    type WithoutGenerics = Vec<Dummy>;
    type OptionInnerType = Self;
    const SHAPE: u64 = shape_of("Vec");

    #[cfg(feature = "java")]
    fn describe(d: &mut tree::Describer) -> tree::Form
    where
        Self: 'static,
    {
        tree::Form::List(Box::new(T::describe(d)))
    }

    fn ident(_: &Config) -> String {
        "Array".to_owned()
    }

    fn name(cfg: &Config) -> String {
        format!("{}Array<{}>", cfg.readonly("Readonly"), T::name(cfg))
    }

    fn inline(cfg: &Config) -> String {
        format!("{}Array<{}>", cfg.readonly("Readonly"), T::inline(cfg))
    }

    fn visit_dependencies(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        <T as crate::types::TS>::visit_dependencies(v);
    }

    fn visit_generics(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        <T as crate::types::TS>::visit_generics(v);
        v.visit::<T>();
    }
}

impl<T: TS, const N: usize> TS for [T; N] {
    type WithoutGenerics = [Dummy; N];
    type OptionInnerType = Self;
    const SHAPE: u64 = shape_of("array").wrapping_add(N as u64);

    #[cfg(feature = "java")]
    fn describe(d: &mut tree::Describer) -> tree::Form
    where
        Self: 'static,
    {
        tree::Form::List(Box::new(T::describe(d)))
    }

    fn name(cfg: &Config) -> String {
        if N > cfg.array_tuple_limit() {
            return <Vec<T> as crate::types::TS>::name(cfg);
        }

        format!(
            "{}[{}]",
            cfg.readonly("readonly "),
            (0..N)
                .map(|_| T::name(cfg))
                .collect::<Box<[_]>>()
                .join(", ")
        )
    }

    fn inline(cfg: &Config) -> String {
        if N > cfg.array_tuple_limit() {
            return <Vec<T> as crate::types::TS>::inline(cfg);
        }

        format!(
            "{}[{}]",
            cfg.readonly("readonly "),
            (0..N)
                .map(|_| T::inline(cfg))
                .collect::<Box<[_]>>()
                .join(", ")
        )
    }

    fn visit_dependencies(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        <T as crate::types::TS>::visit_dependencies(v);
    }

    fn visit_generics(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        <T as crate::types::TS>::visit_generics(v);
        v.visit::<T>();
    }
}

impl<K: TS, V: TS, H> TS for HashMap<K, V, H> {
    type WithoutGenerics = HashMap<Dummy, Dummy>;
    type OptionInnerType = Self;
    const SHAPE: u64 = shape_of("HashMap");

    #[cfg(feature = "java")]
    fn describe(d: &mut tree::Describer) -> tree::Form
    where
        Self: 'static,
    {
        tree::Form::Map(Box::new(K::describe(d)), Box::new(V::describe(d)))
    }

    fn ident(_: &Config) -> String {
        panic!()
    }

    fn name(cfg: &Config) -> String {
        let optional = K::IS_ENUM || cfg.use_v11_hashmap;
        format!(
            "{{ [key in {}]{}: {} }}",
            K::name(cfg),
            if optional { "?" } else { "" },
            V::name(cfg),
        )
    }

    fn inline(cfg: &Config) -> String {
        let optional = K::IS_ENUM || cfg.use_v11_hashmap;
        format!(
            "{{ [key in {}]{}: {} }}",
            K::inline(cfg),
            if optional { "?" } else { "" },
            V::inline(cfg),
        )
    }

    fn visit_dependencies(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        K::visit_dependencies(v);
        V::visit_dependencies(v);
    }

    fn visit_generics(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        K::visit_generics(v);
        v.visit::<K>();
        V::visit_generics(v);
        v.visit::<V>();
    }

    fn inline_flattened(cfg: &Config) -> String {
        format!("({})", Self::inline(cfg))
    }
}

impl<I: TS> TS for Range<I> {
    type WithoutGenerics = Range<Dummy>;
    type OptionInnerType = Self;
    const SHAPE: u64 = shape_of("Range");

    fn ident(_: &Config) -> String {
        "Range".to_owned()
    }

    #[cfg(feature = "java")]
    fn describe(d: &mut tree::Describer) -> tree::Form
    where
        Self: 'static,
    {
        d.define::<Self>(
            String::new(),
            |d| vec![I::describe(d)],
            |d| {
                let end = |name: &str, form| tree::Field {
                    name: name.to_owned(),
                    docs: String::new(),
                    form,
                    optional: false,
                    flat: false,
                };
                let form = I::describe(d);
                tree::Body::Record {
                    tag: None,
                    fields: vec![end("start", form.clone()), end("end", form)],
                }
            },
        )
    }

    fn name(cfg: &Config) -> String {
        let name = I::name(cfg);
        format!("{{ start: {name}, end: {name}, }}")
    }

    fn visit_dependencies(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        I::visit_dependencies(v);
    }

    fn visit_generics(v: &mut impl TypeVisitor)
    where
        Self: 'static,
    {
        I::visit_generics(v);
        v.visit::<I>();
    }

    fn inline(cfg: &Config) -> String {
        panic!("{} cannot be inlined", Self::name(cfg))
    }
}

impl_shadow!(as Range<I>: impl<I: TS> TS for RangeInclusive<I>);
impl_shadow!(as Vec<T>: impl<T: TS, H> TS for HashSet<T, H>);
impl_shadow!(as Vec<T>: impl<T: TS> TS for BTreeSet<T>);
impl_shadow!(as HashMap<K, V>: impl<K: TS, V: TS> TS for BTreeMap<K, V>);
impl_shadow!(as Vec<T>: impl<T: TS> TS for [T]);

impl_wrapper!(impl<T: TS + ?Sized> TS for &T);
impl_wrapper!(impl<T: TS + ?Sized> TS for Box<T>);
impl_wrapper!(impl<T: TS + ?Sized> TS for std::sync::Arc<T>);
impl_wrapper!(impl<T: TS + ?Sized> TS for std::rc::Rc<T>);
impl_wrapper!(impl<'a, T: TS + ToOwned + ?Sized> TS for std::borrow::Cow<'a, T>);
impl_wrapper!(impl<T: TS> TS for std::cell::Cell<T>);
impl_wrapper!(impl<T: TS> TS for std::cell::RefCell<T>);
impl_wrapper!(impl<T: TS> TS for std::sync::Mutex<T>);
impl_wrapper!(impl<T: TS> TS for std::sync::RwLock<T>);
// Once the value is gone, Serde writes null.
impl_shadow!(as Option<std::sync::Arc<T>>: impl<T: TS + ?Sized> TS for std::sync::Weak<T>);
impl_shadow!(as (): impl<T: ?Sized> TS for std::marker::PhantomData<T>);

impl_tuples!(T1, T2, T3, T4, T5, T6, T7, T8, T9, T10);

#[cfg(feature = "bigdecimal-impl")]
impl_primitives! { bigdecimal::BigDecimal => "string" }

#[cfg(feature = "smol_str-impl")]
impl_primitives! { smol_str::SmolStr => "string" }

#[cfg(feature = "uuid-impl")]
impl_primitives! { uuid::Uuid => "string" }

#[cfg(feature = "url-impl")]
impl_primitives! { url::Url => "string" }

#[cfg(feature = "ordered-float-impl")]
impl_primitives! { ordered_float::OrderedFloat<f32> => "number" }

#[cfg(feature = "ordered-float-impl")]
impl_primitives! { ordered_float::OrderedFloat<f64> => "number" }

#[cfg(feature = "indexmap-impl")]
impl_shadow!(as Vec<T>: impl<T: TS> TS for indexmap::IndexSet<T>);

#[cfg(feature = "indexmap-impl")]
impl_shadow!(as HashMap<K, V>: impl<K: TS, V: TS> TS for indexmap::IndexMap<K, V>);

#[cfg(feature = "heapless-impl")]
impl_shadow!(as Vec<T>: impl<T: TS, const N: usize> TS for heapless::Vec<T, N>);

#[cfg(feature = "heapless-impl")]
impl_shadow!(as String: impl<const N: usize> TS for heapless::String<N>);

#[cfg(feature = "arrayvec-impl")]
impl_shadow!(as Vec<T>: impl<T: TS, const N: usize> TS for arrayvec::ArrayVec<T, N>);

#[cfg(feature = "arrayvec-impl")]
impl_shadow!(as String: impl<const N: usize> TS for arrayvec::ArrayString<N>);

#[cfg(feature = "semver-impl")]
impl_primitives! { semver::Version => "string" }

#[cfg(feature = "bytes-impl")]
mod bytes {
    use super::TS;

    impl_shadow!(as Vec<u8>: impl TS for bytes::Bytes);
    impl_shadow!(as Vec<u8>: impl TS for bytes::BytesMut);
}

impl_primitives! {
    u8, i8, NonZeroU8, NonZeroI8,
    u16, i16, NonZeroU16, NonZeroI16,
    u32, i32, NonZeroU32, NonZeroI32,
    usize, isize, NonZeroUsize, NonZeroIsize, f32, f64 => "number",
    bool => "boolean",
    char, Path, PathBuf, String, str,
    Ipv4Addr, Ipv6Addr, IpAddr, SocketAddrV4, SocketAddrV6, SocketAddr => "string",
    () => "null"
}

impl_large_integers! {
    u64, i64, NonZeroU64, NonZeroI64,
    u128, i128, NonZeroU128, NonZeroI128
}

#[allow(unused_imports)]
#[rustfmt::skip]
pub(crate) use impl_primitives;
#[allow(unused_imports)]
#[rustfmt::skip]
pub(crate) use impl_shadow;
#[allow(unused_imports)]
#[rustfmt::skip]
pub(crate) use impl_wrapper;

#[doc(hidden)]
#[derive(Copy, Clone, Debug, Hash, Eq, PartialEq, Ord, PartialOrd)]
pub struct Dummy;

impl std::fmt::Display for Dummy {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:?}", self)
    }
}

impl TS for Dummy {
    type WithoutGenerics = Self;
    type OptionInnerType = Self;

    fn name(_: &Config) -> String {
        "Dummy".to_owned()
    }

    fn inline(cfg: &Config) -> String {
        panic!("{} cannot be inlined", Self::name(cfg))
    }
}

/// Formats rust doc comments, turning them into a JSDoc comments.
/// Expects a `&[&str]` where each element corresponds to the value of one `#[doc]` attribute.
/// This work is deferred to runtime, allowing expressions in `#[doc]`, e.g `#[doc = file!()]`.
#[doc(hidden)]
pub fn format_docs(docs: &[&str]) -> String {
    // A path such as `src/**/*.rs` would end the comment in its middle.
    let docs: Vec<_> = docs.iter().map(|doc| doc.replace("*/", "*\\/")).collect();
    match &*docs {
        // No docs
        [] => String::new(),

        // Multi-line block doc comment (/** ... */)
        [doc] if doc.contains('\n') => format!("/**{doc}*/\n"),

        // Regular doc comment(s) (///) or single line block doc comment
        _ => {
            let mut buffer = String::from("/**\n");
            let mut lines = docs.iter().peekable();

            while let Some(line) = lines.next() {
                buffer.push_str(" *");
                buffer.push_str(line);

                if lines.peek().is_some() {
                    buffer.push('\n');
                }
            }
            buffer.push_str("\n */\n");
            buffer
        }
    }
}
