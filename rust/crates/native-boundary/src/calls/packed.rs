//! Values as bytes instead of text, for a caller whose language has no fast JSON of its own.
//!
//! Every value starts with what it is. The name of a field crosses once and is a number after that,
//! so a list of records says its names one time. Reading and writing keep to what `serde_json` does
//! with the same types, because one Rust type serves callers of both kinds.

mod raw;
mod read;
mod rows;
mod write;

pub(super) use read::read;
pub(super) use write::write;

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use serde::{Deserialize, Serialize, de::DeserializeOwned};
    use serde_json::{Value, value::RawValue};

    use super::{super::Reply, read, write};

    fn packed(value: &impl Serialize) -> Vec<u8> {
        let mut reply = Reply::detached();
        write(&mut reply, value).expect("a form in bytes");
        reply.written()[1..].to_vec()
    }

    #[derive(Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
    enum Side {
        Left,
        Right,
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    enum Choice {
        Alone,
        One(Option<f32>),
        Two(u8, String),
        Named { side: Side, last: () },
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    #[serde(tag = "kind")]
    enum Tagged {
        A { number: f64 },
        B(BTreeMap<String, i64>),
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    #[serde(untagged)]
    enum Any {
        Whole(i64),
        Real(f64),
        Text(String),
        Many(Vec<Any>),
    }

    #[derive(Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
    struct Id(u32);

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    struct Nothing;

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    struct Everything {
        choices: Vec<Choice>,
        tagged: (Tagged, Tagged),
        any: Any,
        letters: BTreeMap<char, bool>,
        numbers: BTreeMap<i16, u64>,
        truths: BTreeMap<bool, i128>,
        sides: BTreeMap<Side, u128>,
        #[serde(skip_serializing_if = "Option::is_none")]
        absent: Option<u8>,
        #[serde(flatten)]
        more: BTreeMap<String, Value>,
    }

    fn everything() -> Everything {
        Everything {
            choices: vec![
                Choice::Alone,
                Choice::One(Some(0.1)),
                Choice::One(None),
                Choice::Two(255, "é\0\"".into()),
                Choice::Named {
                    side: Side::Left,
                    last: (),
                },
            ],
            tagged: (
                Tagged::A { number: -0.5 },
                Tagged::B([("x".into(), i64::MIN)].into()),
            ),
            any: Any::Many(vec![
                Any::Whole(-1),
                Any::Real(1.5),
                Any::Text(String::new()),
            ]),
            letters: [('ü', true), ('a', false)].into(),
            numbers: [(-1, u64::MAX), (7, 0)].into(),
            truths: [(true, -7), (false, 1)].into(),
            sides: [(Side::Left, 1 << 40), (Side::Right, 2)].into(),
            absent: None,
            more: [("other".into(), serde_json::json!([null, {"a": 1.5}]))].into(),
        }
    }

    fn same_as_json<T: Serialize + DeserializeOwned + PartialEq + std::fmt::Debug>(value: &T) {
        let bytes = packed(value);
        assert_eq!(&read::<T>(&bytes).expect("fits"), value);
        // Without a type of its own a value has to look as it does in JSON.
        let json = serde_json::to_string(value).expect("JSON");
        if let Ok(json) = serde_json::from_str::<Value>(&json) {
            assert_eq!(read::<Value>(&bytes).expect("fits"), json);
        }
    }

    #[test]
    fn bytes_say_what_json_says() {
        same_as_json(&everything().choices);
        same_as_json(&everything().tagged);
        same_as_json(&everything().any);
        same_as_json(&everything().more);
        same_as_json(&everything());
        same_as_json(&(Id(u32::MAX), 'ü', Nothing));
        same_as_json(&BTreeMap::from([(Id(7), 1)]));
        same_as_json(&BTreeMap::from([(Some(7), 1)]));
        // More of them than values may lie inside each other.
        same_as_json(&vec![vec![1]; 1000]);
        for wide in [i128::MIN, 1 << 64] {
            let bytes = packed(&wide);
            assert_eq!(read::<i128>(&bytes).expect("fits"), wide);
            // JSON would round it to a fraction.
            assert!(read::<Value>(&bytes).is_err());
        }
        assert_eq!(read::<u128>(&packed(&u128::MAX)).expect("fits"), u128::MAX);
        assert_eq!(read::<Vec<u8>>(&packed(&c"ab")).expect("fits"), b"ab");
    }

    #[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
    struct Plain {
        small: i8,
        #[serde(rename = "other name")]
        natural: u32,
        large: u64,
        exact: f64,
        short: f32,
        truth: bool,
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    #[serde(untagged)]
    enum Shape {
        Circle { radius: f64 },
        Box { width: u8, height: u8 },
        Named { radius: String },
    }

    fn plain(small: i8) -> Plain {
        Plain {
            small,
            natural: u32::MAX,
            large: 1 << 60,
            exact: -0.1,
            short: 0.1,
            truth: small % 2 == 0,
        }
    }

    #[test]
    fn a_list_of_numbers_says_its_names_once() {
        let mut all: Vec<_> = (0..100).map(plain).collect();
        same_as_json(&all);
        // Four bytes for each small number, eight for each large one and one for the truth.
        assert!(packed(&all).len() < 100 * (3 * 8 + 2 * 4 + 1) + 200);
        same_as_json(&vec![plain(1)]);
        same_as_json(&(all.clone(), 7, all.clone()));
        same_as_json(&vec![all.clone(), vec![], all.clone()]);
        same_as_json(&BTreeMap::from([(1, all.clone()), (2, all.clone())]));
        // This number has no place in a row, so the rows end before it.
        all[50].large = u64::MAX;
        same_as_json(&all);
        let circle = |radius| Shape::Circle { radius };
        let mut shapes = vec![circle(1.0), circle(2.0)];
        same_as_json(&shapes);
        shapes.push(Shape::Box {
            width: 1,
            height: 2,
        });
        shapes.push(Shape::Named { radius: "x".into() });
        shapes.push(circle(3.0));
        same_as_json(&shapes);
    }

    #[test]
    fn raw_json_can_be_asked_for() {
        let value = serde_json::json!({"a": [1, -2.5, "\"", null, true, {}], "b": []});
        let bytes = packed(&(&value, u128::MAX));
        let (raw, digits): (Box<RawValue>, Box<RawValue>) = read(&bytes).expect("fits");
        assert_eq!(raw.get(), value.to_string());
        assert_eq!(digits.get(), u128::MAX.to_string());
        let rows = vec![plain(1), plain(2)];
        let raw: Box<RawValue> = read(&packed(&rows)).expect("fits");
        let again: Vec<Plain> = serde_json::from_str(raw.get()).expect("JSON");
        assert_eq!(again, rows);
    }

    #[test]
    fn raw_json_crosses_as_the_values_it_says() {
        let text = r#" { "a\n\"\u00e9\ud83d\ude00" : [1, -2.5e0 ,"\\", "é]}", null,true,false,{ },[ ]],"b":18446744073709551615} "#;
        let raw = RawValue::from_string(text.to_owned()).expect("JSON");
        let whole: Value = serde_json::from_str(text).expect("JSON");
        assert_eq!(
            read::<(Value, u8)>(&packed(&(raw, 7))).expect("fits"),
            (whole, 7)
        );
        // No `f64` of serde_json and no `str` can hold these.
        let raw = RawValue::from_string(r#"[1e999,"\ud800!"]"#.to_owned()).expect("JSON");
        let odd = read::<(f64, String)>(&packed(&raw)).expect("fits");
        assert_eq!(odd, (f64::INFINITY, "\u{fffd}!".to_owned()));
    }

    #[test]
    fn a_refusal_says_why() {
        struct Refuses;
        impl Serialize for Refuses {
            fn serialize<S: serde::Serializer>(&self, _: S) -> Result<S::Ok, S::Error> {
                Err(serde::ser::Error::custom("not today"))
            }
        }
        #[derive(PartialEq, Eq, PartialOrd, Ord, Serialize)]
        enum Holds {
            It(u8),
        }
        let refused =
            |value: &dyn Fn(&mut Reply<'_>) -> Result<(), serde_core::de::value::Error>| {
                value(&mut Reply::detached())
                    .expect_err("a refusal")
                    .to_string()
            };
        assert_eq!(refused(&|reply| write(reply, &[Refuses])), "not today");
        let keys = BTreeMap::from([(vec![1], 1)]);
        assert!(refused(&|reply| write(reply, &keys)).contains("key"));
        let keys = BTreeMap::from([(Holds::It(1), 1)]);
        assert!(refused(&|reply| write(reply, &keys)).contains("key"));
    }

    #[test]
    fn bytes_that_do_not_fit_are_refused() {
        let bytes = packed(&vec![plain(1); 3]);
        for end in 0..bytes.len() {
            assert!(read::<Vec<Plain>>(&bytes[..end]).is_err(), "cut at {end}");
        }
        for at in 0..bytes.len() {
            for other in 0..=255 {
                let mut changed = bytes.clone();
                changed[at] = other;
                drop(read::<Vec<Plain>>(&changed));
                drop(read::<Value>(&changed));
            }
        }
        let bytes = packed(&everything());
        for end in 0..bytes.len() {
            assert!(read::<Everything>(&bytes[..end]).is_err(), "cut at {end}");
        }
        for at in 0..bytes.len() {
            for other in [0, 4, 9, 14, 15, 127, 255] {
                let mut changed = bytes.clone();
                changed[at] = other;
                // Some of these are other values. None may panic.
                drop(read::<Everything>(&changed));
                drop(read::<Value>(&changed));
            }
        }
        let mut deep = Value::Null;
        for _ in 0..200 {
            deep = Value::Array(vec![deep]);
        }
        assert!(read::<Value>(&packed(&deep)).is_err());
        assert!(read::<u8>(&packed(&256)).is_err());
        assert!(read::<(u8,)>(&packed(&(1, 2))).is_err());
        let alone = |held: Option<u8>| packed(&BTreeMap::from([("Alone", held)]));
        assert_eq!(read::<Choice>(&alone(None)).expect("fits"), Choice::Alone);
        assert!(read::<Choice>(&alone(Some(1))).is_err());
    }
}
