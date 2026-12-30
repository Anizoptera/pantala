//! Raw JSON as packed values, so that whoever reads those needs no reader of JSON.

use std::borrow::Cow;

use serde_core::{de::value::Error, ser};

use super::{
    super::wire::{
        PACKED_DIGITS, PACKED_END, PACKED_FALSE, PACKED_LIST, PACKED_NONE, PACKED_REAL,
        PACKED_RECORD, PACKED_TEXT, PACKED_TRUE,
    },
    write::Packer,
};

impl Packer<'_, '_> {
    /// Text that is JSON already, as `serde_json` hands over raw JSON and exact numbers. This does
    /// not call itself, because nothing limits how deep such a text goes.
    pub(super) fn raw(&mut self, json: &str) -> Result<(), Error> {
        let broken = || ser::Error::custom("the raw JSON is broken");
        let mut rest = json;
        let mut in_records = Vec::new();
        let mut key = false;
        while let Some(first) = rest.bytes().next() {
            let mut length = 1;
            match first {
                b' ' | b'\t' | b'\n' | b'\r' | b':' => {}
                b',' => key = in_records.last() == Some(&true),
                b'{' | b'[' => {
                    key = first == b'{';
                    in_records.push(key);
                    self.reply
                        .bytes(&[if key { PACKED_RECORD } else { PACKED_LIST }]);
                }
                b'}' => {
                    in_records.pop();
                    self.end_record();
                }
                b']' => {
                    in_records.pop();
                    self.reply.bytes(&[PACKED_END]);
                }
                b'"' => {
                    let mut escaped = false;
                    let end = rest[1..].find(|letter| {
                        let ends = letter == '"' && !escaped;
                        escaped = letter == '\\' && !escaped;
                        ends
                    });
                    let inside = &rest[1..=end.ok_or_else(broken)?];
                    let text = unescaped(inside).ok_or_else(broken)?;
                    if key {
                        self.text_key(&text)?;
                    } else {
                        self.tagged(PACKED_TEXT, text.as_bytes())?;
                    }
                    key = false;
                    length = inside.len() + 2;
                }
                _ => {
                    let end = rest.find([',', ']', '}', ' ', '\t', '\n', '\r']);
                    let word = &rest[..end.unwrap_or(rest.len())];
                    length = word.len();
                    match word {
                        "null" => self.reply.bytes(&[PACKED_NONE]),
                        "true" => self.reply.bytes(&[PACKED_TRUE]),
                        "false" => self.reply.bytes(&[PACKED_FALSE]),
                        _ if word.contains(['.', 'e', 'E']) => {
                            let value: f64 = word.parse().map_err(|_| broken())?;
                            self.eight(PACKED_REAL, value.to_le_bytes());
                        }
                        _ => match word.parse() {
                            Ok(value) => self.whole(value),
                            Err(_) => self.tagged(PACKED_DIGITS, word.as_bytes())?,
                        },
                    }
                }
            }
            rest = rest.get(length..).ok_or_else(broken)?;
        }
        Ok(())
    }
}

/// A text of JSON without its escapes. Half of a surrogate pair is no letter, and JavaScript writes
/// one all the same. It becomes U+FFFD, because a `str` cannot hold it.
fn unescaped(inside: &str) -> Option<Cow<'_, str>> {
    if !inside.contains('\\') {
        return Some(inside.into());
    }
    let mut units = Vec::with_capacity(inside.len());
    let mut letters = inside.chars();
    while let Some(letter) = letters.next() {
        let letter = match letter {
            '\\' => match letters.next()? {
                'u' => {
                    let digits = letters.as_str().get(..4)?;
                    units.push(u16::from_str_radix(digits, 16).ok()?);
                    letters = letters.as_str()[4..].chars();
                    continue;
                }
                'n' => '\n',
                't' => '\t',
                'r' => '\r',
                'b' => '\u{8}',
                'f' => '\u{c}',
                itself => itself,
            },
            letter => letter,
        };
        units.extend_from_slice(letter.encode_utf16(&mut [0; 2]));
    }
    Some(String::from_utf16_lossy(&units).into())
}
