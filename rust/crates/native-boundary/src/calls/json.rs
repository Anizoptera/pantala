//! The library that reads and writes the JSON of a service.

use serde_core::{Deserialize, Serialize};

use super::{Reply, exact_numbers::Exact};

/// `#[export(json = path)]` implements it with the `from_str` and `to_vec` at that path.
#[doc(hidden)]
pub trait Json: 'static {
    /// JavaScript printed this text, so it is JSON. The type may still refuse what it says.
    fn read<'de, T: Deserialize<'de>>(text: &'de str) -> Result<T, String>;

    /// Write a value that passed through [`Exact`], which holds the rules every library must keep.
    fn write(value: &(impl Serialize + ?Sized), reply: &mut Reply<'_>) -> Result<(), String>;
}

/// The library of a service that names none. It writes straight into the reply.
#[doc(hidden)]
pub struct SerdeJson;

impl Json for SerdeJson {
    fn read<'de, T: Deserialize<'de>>(text: &'de str) -> Result<T, String> {
        serde_json::from_str(text).map_err(|error| error.to_string())
    }

    fn write(value: &(impl Serialize + ?Sized), reply: &mut Reply<'_>) -> Result<(), String> {
        let writer = &mut serde_json::Serializer::new(reply);
        value
            .serialize(Exact::<_, true>(writer))
            .map_err(|error| error.to_string())
    }
}

/// Refuse half of a surrogate pair before another library reads it. JavaScript escapes nothing else
/// that way. `serde_json` refuses it too, but others put another letter in its place without a word.
#[doc(hidden)]
pub fn whole_letters(text: &str) -> Result<&str, String> {
    let halved = text.match_indices("\\ud").any(|(at, _)| {
        let before = text.as_bytes()[..at].iter().rev();
        // An escaped backslash in front makes it an ordinary text about surrogates.
        before.take_while(|byte| **byte == b'\\').count() % 2 == 0
    });
    if halved {
        return Err("a text contains half of a surrogate pair, which Rust cannot hold".to_owned());
    }
    Ok(text)
}

/// What another library gets to write.
#[doc(hidden)]
pub fn exact<T: Serialize + ?Sized>(value: &T) -> impl Serialize {
    Exact::<_, false>(value)
}

#[cfg(test)]
mod tests {
    use super::whole_letters;

    #[test]
    fn half_a_letter_is_refused_and_a_text_about_one_is_not() {
        for halved in [r#""\ud800""#, r#"["a","\\\udfff"]"#, r#""\\ud800\ud800""#] {
            assert!(whole_letters(halved).is_err(), "{halved}");
        }
        for whole in [
            r#""\\ud800""#,
            r#""\u0001ud800""#,
            r#""ud800""#,
            "\"\u{1f600}\"",
        ] {
            assert!(whole_letters(whole).is_ok(), "{whole}");
        }
    }
}
