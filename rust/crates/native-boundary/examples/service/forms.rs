//! One value with every form serde can give a type. A caller sends back what it received, and Rust
//! compares. Reading or writing one form wrongly changes the answer.

use std::{
    collections::{BTreeMap, BTreeSet, VecDeque},
    ops::{Range, RangeFrom},
    time::{Duration, SystemTime},
};

use native_boundary::types::TS;
use serde::{Deserialize, Serialize};

use super::strange_names;

#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Forms {
    corner: Around<Corner>,
    words: Around<Vec<String>>,
    five: (u8, String, bool, f64, Option<u32>),
    ticked: Vec<Ticked>,
    shades: BTreeMap<Shade, u32>,
    outcomes: Vec<Result<u32, String>>,
    signals: Vec<Signal>,
    messages: Vec<Message>,
    outlines: Vec<Outline>,
    weights: Vec<Weight>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    tags: Vec<String>,
    #[serde(skip)]
    #[allow(dead_code)]
    cache: u32,
    tree: Branch,
    length: Metres,
    unit: Unit,
    letter: char,
    range: Range<u32>,
    bytes: [u8; 3],
    set: BTreeSet<i16>,
    short: f32,
    signed: (i8, i16, i32, i64),
    unsigned: (u8, u16, u32, u64),
    clashes: Vec<Clash>,
    words_of_languages: Reserved,
    sizes: Vec<Size>,
    strange: Vec<strange_names::List>,
    from: RangeFrom<u8>,
    queue: VecDeque<u8>,
    took: Duration,
    at: SystemTime,
    truths: BTreeMap<bool, i8>,
    nobody: Option<Nobody>,
}

/// Has no value.
#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub enum Nobody {}

// Comments cross into every language, and ordinary paths end or break them there.

/// Only their case differs. Used in `src/**/*.rs` and C:\users.
#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub enum Size {
    /// As in `src/**/*.rs` and C:\users.
    Kb,
    KB,
}

/// Variants with names that already mean something where they stand.
#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub enum Clash {
    Clash(u8),
    String(String),
    List(Vec<String>),
    Corner(Corner),
    Codec,
}

/// The same for fields, as in `src/**/*.rs` and C:\users.
#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Reserved {
    class: u8,
    object: bool,
    other: u8,
    value: u8,
    fields: u8,
    r#in: Option<u8>,
    /// As in `src/**/*.rs` and C:\users.
    #[serde(rename = "with-dash and space")]
    dash: u8,
    #[serde(rename = "$")]
    no_letters: u8,
    #[serde(rename = "two\r\nlines")]
    two_lines: u8,
}

#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Around<T> {
    inside: T,
    others: Vec<T>,
}

#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Corner {
    x: f64,
    /// `null` differs from a missing field only for a caller who cares.
    y: Option<f64>,
}

/// Its last two fields stand among its own.
#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Ticked {
    id: u32,
    #[serde(flatten)]
    corner: Corner,
    #[serde(flatten)]
    more: BTreeMap<String, serde_json::Value>,
}

#[derive(Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, TS)]
pub enum Shade {
    Dark,
    #[serde(rename = "light grey")]
    LightGrey,
}

#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "is", rename_all = "kebab-case")]
pub enum Signal {
    TurnedOff,
    /// Its fields stand beside the name.
    Corner(Corner),
    Level {
        value: i8,
    },
}

#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "t", content = "c")]
pub enum Message {
    Quit,
    Write(String),
    Move { x: i32, y: i32 },
    Pair(u8, Option<u8>),
}

#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub enum Outline {
    Dot,
    Circle(f64),
    Rectangle {
        width: f64,
        height: f64,
    },
    Pair(u8, u8),
    /// Any other text.
    #[serde(untagged)]
    Other(String),
}

/// Crosses as its number.
#[derive(Clone, Copy, Debug, PartialEq, TS)]
#[ts(repr(enum))]
#[repr(u8)]
pub enum Weight {
    Light = 1,
    Heavy = 40,
}

impl Serialize for Weight {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u8(*self as u8)
    }
}

impl<'de> Deserialize<'de> for Weight {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match u8::deserialize(deserializer)? {
            1 => Ok(Self::Light),
            40 => Ok(Self::Heavy),
            other => Err(serde::de::Error::custom(format!("{other} is no weight"))),
        }
    }
}

/// Contains itself, alone and in a list.
#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Branch {
    name: String,
    only: Option<Box<Self>>,
    all: Vec<Self>,
}

#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Metres(f64);

#[derive(Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct Unit;

/// Every form, as in `src/**/*.rs` and C:\users.
#[native_boundary::calls::export]
#[allow(clippy::inherent_to_string)]
pub mod every_form {
    use native_boundary::calls::Callback;

    use super::*;

    /// As in `src/**/*.rs` and C:\users.
    pub fn all_forms() -> Forms {
        let corner = |x, y| Corner { x, y };
        let branch = |name: &str| Branch {
            name: name.to_owned(),
            only: None,
            all: Vec::new(),
        };
        Forms {
            corner: Around {
                inside: corner(1.5, None),
                others: vec![corner(-0.25, Some(1e300))],
            },
            words: Around {
                inside: vec!["wörd".to_owned()],
                others: vec![Vec::new(), vec!["\u{0}\"\\\n😀".to_owned()]],
            },
            five: (255, "five".to_owned(), true, 0.1, None),
            ticked: vec![Ticked {
                id: 7,
                corner: corner(2.0, Some(3.0)),
                more: BTreeMap::from([
                    ("list".to_owned(), serde_json::json!([1, null, {"a": "b"}])),
                    ("text".to_owned(), serde_json::json!("more")),
                ]),
            }],
            shades: BTreeMap::from([(Shade::Dark, 1), (Shade::LightGrey, 2)]),
            outcomes: vec![Ok(1), Err("no".to_owned())],
            signals: vec![
                Signal::TurnedOff,
                Signal::Corner(corner(4.0, None)),
                Signal::Level { value: -128 },
            ],
            messages: vec![
                Message::Quit,
                Message::Write("hi".to_owned()),
                Message::Move { x: -1, y: 1 },
                Message::Pair(1, None),
            ],
            outlines: vec![
                Outline::Dot,
                Outline::Circle(0.5),
                Outline::Rectangle {
                    width: 1.0,
                    height: 2.0,
                },
                Outline::Pair(1, 2),
                Outline::Other("else".to_owned()),
            ],
            weights: vec![Weight::Light, Weight::Heavy],
            tags: Vec::new(),
            cache: 0,
            tree: Branch {
                name: "root".to_owned(),
                only: Some(Box::new(branch("only"))),
                all: vec![branch("a"), branch("b")],
            },
            length: Metres(1.25),
            unit: Unit,
            letter: '😀',
            range: 3..9,
            bytes: [0, 128, 255],
            set: BTreeSet::from([-5, 5]),
            short: 0.1,
            signed: (i8::MIN, i16::MIN, i32::MIN, -((1 << 53) - 1)),
            unsigned: (u8::MAX, u16::MAX, u32::MAX, (1 << 53) - 1),
            clashes: vec![
                Clash::Clash(1),
                Clash::String("text".to_owned()),
                Clash::List(vec!["item".to_owned()]),
                Clash::Corner(corner(5.0, None)),
                Clash::Codec,
            ],
            words_of_languages: Reserved {
                class: 1,
                object: true,
                other: 2,
                value: 3,
                fields: 4,
                r#in: None,
                dash: 5,
                no_letters: 6,
                two_lines: 7,
            },
            sizes: vec![Size::Kb, Size::KB],
            strange: strange_names::lists(),
            from: 3..,
            queue: VecDeque::from([1, 2]),
            took: Duration::new(2, 999_999_999),
            at: SystemTime::UNIX_EPOCH + Duration::new(1_700_000_000, 5),
            truths: BTreeMap::from([(false, -1), (true, 1)]),
            nobody: None,
        }
    }

    /// An object with methods that every object of Java has.
    pub struct Toy(String);

    pub fn toy(service: String) -> Toy {
        Toy(service)
    }

    impl Toy {
        pub fn to_string(&self) -> String {
            self.0.clone()
        }

        pub fn get_class(&self, it: Callback<(u8,), u8>, arguments: Callback<(), u8>) -> u8 {
            it.call((1,)).unwrap_or(0) + arguments.call(()).unwrap_or(0)
        }
    }

    /// Whether every form came back as it left.
    pub fn is_all_forms(forms: Forms) -> bool {
        forms == all_forms()
    }

    /// The same, through a queue and a list, which can cross in another way.
    pub async fn are_all_forms(forms: Vec<Forms>) -> bool {
        forms.iter().all(|forms| *forms == all_forms())
    }
}

/// Integers above 2^53, which a JavaScript number cannot hold.
#[cfg(feature = "java")]
#[native_boundary::calls::export]
pub mod wide_forms {
    use native_boundary::{calls::Callback, types::TS};
    use serde::{Deserialize, Serialize};

    #[derive(Serialize, Deserialize, TS)]
    pub struct Wide {
        signed: i64,
        unsigned: u64,
        large: i128,
        larger: Vec<u128>,
    }

    pub fn widest() -> Wide {
        Wide {
            signed: i64::MIN,
            unsigned: i64::MAX as u64,
            large: i128::MIN,
            larger: vec![0, u128::MAX],
        }
    }

    pub fn is_widest(wide: Wide) -> bool {
        wide.signed == i64::MIN
            && wide.unsigned == i64::MAX as u64
            && wide.large == i128::MIN
            && wide.larger == [0, u128::MAX]
    }

    /// Rust starts these calls, on a thread that Java has never seen.
    pub async fn ring(bell: Callback<(u32,), u32>, times: u32) -> Result<u32, String> {
        let ringing = std::thread::spawn(move || {
            (0..times).try_fold(0, |sum, turn| Ok(sum + bell.call((turn,))?))
        });
        ringing
            .join()
            .map_err(|_| "the thread failed")?
            .map_err(|failed: native_boundary::calls::CallbackFailed| failed.to_string())
    }
}
