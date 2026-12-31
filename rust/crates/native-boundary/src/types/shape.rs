//! What crosses at the edge of a call, before any language has a word for it.

use super::{
    Config, Direction, TS,
    export::{self, Beside, Needs, Reachable},
    interface::Interface,
    object_name,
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
    #[cfg(feature = "described")]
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
    /// An object whose functions the caller writes. Rust keeps it until it drops it.
    CallerObject {
        /// Its functions.
        interface: &'static Interface,
        /// Whether the caller can pass none.
        optional: bool,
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
            #[cfg(feature = "described")]
            describe: T::describe,
        })
    }

    /// No answer.
    pub const VOID: Self = Self::Type(RustType {
        name: |_| "void".to_owned(),
        needs: |_| {},
        reach: |_| {},
        beside: |_| {},
        #[cfg(feature = "described")]
        describe: |_| super::tree::Form::Nothing,
    });

    /// Call `visit` with the description of every type in it.
    #[cfg(feature = "described")]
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
            Self::CallerObject { interface, .. } => {
                interface.each(Direction::IntoRust, &mut |shape, _| shape.each(visit));
            }
        }
    }

    /// Add the types that cross in `wanted` when this value crosses in `direction`.
    pub(super) fn collect(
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
                for argument in arguments {
                    argument.collect(direction.reversed(), wanted, needs, reachable);
                }
                value.collect(direction, wanted, needs, reachable);
            }
            Self::CallerObject { interface, .. } => {
                interface.each(direction, &mut |shape, direction| {
                    shape.collect(direction, wanted, needs, reachable);
                });
            }
        }
    }

    /// Find what cannot cross as JSON when this value crosses in `direction`.
    pub(super) fn beside(self, direction: Direction) -> Beside {
        let mut found = Beside::new(direction);
        match self {
            Self::Type(ty) => (ty.beside)(&mut found),
            Self::Object { .. } => found.objects = true,
            Self::Stream(item) => found = item.beside(direction),
            // Its arguments and answers find their own way.
            Self::Function { .. } | Self::CallerObject { .. } | Self::Array(_) => {}
        }
        found
    }

    /// `here` prints what crosses this way and `back` what crosses the other way.
    pub(super) fn print(self, here: &Config, back: &Config, later: bool) -> String {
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
                let name = object_name(name);
                format!("{name}{}", if nullable { " | null" } else { "" })
            }
            Self::CallerObject {
                interface,
                optional,
            } => {
                format!(
                    "{}{}",
                    object_name(interface.name),
                    if optional { " | null" } else { "" }
                )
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
