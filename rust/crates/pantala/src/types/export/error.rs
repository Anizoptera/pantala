use std::{error::Error, fmt, io, path::PathBuf};

/// Why a type could not be exported.
#[derive(Debug)]
pub enum ExportError {
    /// The type has no output file of its own, such as a primitive or tuple. Holds its Rust name.
    CannotBeExported(&'static str),
    /// Two different things need this name in one file. Rename one or export it elsewhere.
    NameTaken {
        /// The contested TypeScript name.
        name: String,
        /// The file that would have declared or imported it twice.
        path: PathBuf,
    },
    /// TypeScript cannot declare a type with this name.
    Keyword(String),
    /// Serde reads or writes part of this type through custom code, so the derive cannot see the JSON
    /// that crosses in the chosen direction.
    UnknownShape {
        /// The Rust type.
        ty: &'static str,
        /// Each hidden part and the attribute that would state it.
        reasons: Vec<String>,
    },
    /// The enum is not a plain list of distinct strings. Holds what Rust writes instead.
    NotAValueList(String),
    /// The formatter rejected the generated TypeScript.
    #[cfg(feature = "format")]
    Formatting(String),
    /// Reading or writing an output file failed.
    Io(io::Error),
    /// Rendering into a string failed.
    Fmt(fmt::Error),
}

impl fmt::Display for ExportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::CannotBeExported(ty) => {
                write!(f, "{ty} has no output file. Export a type that derives TS")
            }
            Self::NameTaken { name, path } => write!(
                f,
                "{} needs {name} for two different types. Rename one with #[ts(rename = \"..\")] or give it another file with #[ts(export_to = \"..\")]",
                path.display()
            ),
            Self::Keyword(name) => write!(
                f,
                "`{name}` is a word of TypeScript. Name the type with #[ts(rename = \"..\")], or rename the object or trait"
            ),
            Self::UnknownShape { ty, reasons } => {
                write!(f, "cannot declare {ty}: {}", reasons.join("; "))
            }
            Self::NotAValueList(reason) => write!(f, "cannot export a value list: {reason}"),
            #[cfg(feature = "format")]
            Self::Formatting(reason) => {
                write!(f, "cannot format the generated TypeScript: {reason}")
            }
            Self::Io(_) => f.write_str("cannot read or write the exported file"),
            Self::Fmt(_) => f.write_str("cannot render the declaration"),
        }
    }
}

impl Error for ExportError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::Io(error) => Some(error),
            Self::Fmt(error) => Some(error),
            _ => None,
        }
    }
}

impl From<io::Error> for ExportError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

impl From<fmt::Error> for ExportError {
    fn from(error: fmt::Error) -> Self {
        Self::Fmt(error)
    }
}
