use std::{error::Error, fmt, io};

/// Why a type could not be exported.
#[derive(Debug)]
pub enum ExportError {
    /// The type has no output file of its own, such as a primitive or tuple. Holds its Rust name.
    CannotBeExported(&'static str),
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
