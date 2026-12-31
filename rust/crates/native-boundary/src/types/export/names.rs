//! Names that TypeScript or the generated files need for themselves.

use super::ExportError;

const KEYWORDS: [&str; 56] = [
    "any",
    "await",
    "bigint",
    "boolean",
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "debugger",
    "default",
    "delete",
    "do",
    "else",
    "enum",
    "export",
    "extends",
    "false",
    "finally",
    "for",
    "function",
    "if",
    "implements",
    "import",
    "in",
    "instanceof",
    "interface",
    "let",
    "never",
    "new",
    "null",
    "number",
    "object",
    "package",
    "private",
    "protected",
    "public",
    "return",
    "static",
    "string",
    "super",
    "switch",
    "symbol",
    "this",
    "throw",
    "true",
    "try",
    "typeof",
    "undefined",
    "unknown",
    "var",
    "void",
    "while",
    "with",
    "yield",
];

/// What generated files use. A type of the author with such a name is imported under another.
pub(in crate::types) const GLOBALS: [&str; 13] = [
    "Array",
    "ReadonlyArray",
    "Promise",
    "AbortSignal",
    "AsyncIterableIterator",
    "Uint8Array",
    "Int8Array",
    "Uint16Array",
    "Int16Array",
    "Uint32Array",
    "Int32Array",
    "Float32Array",
    "Float64Array",
];

/// No type can be declared under a word of the language.
pub(in crate::types) fn declarable(name: &str) -> Result<(), ExportError> {
    if KEYWORDS.contains(&name) {
        return Err(ExportError::Keyword(name.to_owned()));
    }
    Ok(())
}

/// The name of an object in TypeScript. It gives way to what the file of its module uses.
#[cfg(feature = "calls")]
pub(crate) fn object(name: &str) -> String {
    let taken = GLOBALS.contains(&name) || ["CallTable", "StatelessTable"].contains(&name);
    format!("{name}{}", if taken { "_" } else { "" })
}

/// How often a name stands in this text as a whole word.
pub(super) fn mentions(text: &str, name: &str) -> usize {
    text.split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|word| *word == name)
        .count()
}
