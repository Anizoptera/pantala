//! The derive reads a type's own source. It cannot read the source of another crate, so somebody
//! typed what `ObjectId` or `Either` looks like in JSON. The test here writes a real value of each
//! beside its declaration, and `scripts/check-exports.ts` lets the TypeScript compiler compare them.
//!
//! The compiler accepts a declaration that is too wide. Where the exact text matters, the tests of
//! `native-boundary` compare it.
#![cfg(test)]

use std::{
    borrow::Cow,
    cell::{Cell, RefCell},
    cmp::Reverse,
    collections::{BTreeMap, BTreeSet, BinaryHeap, HashMap, HashSet, LinkedList, VecDeque},
    ffi::CString,
    marker::PhantomData,
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, SocketAddrV4, SocketAddrV6},
    num::{NonZeroI32, NonZeroU8, Saturating, Wrapping},
    ops::{Range, RangeFrom, RangeInclusive, RangeTo},
    path::PathBuf,
    rc::{self, Rc},
    sync::{
        Arc, Mutex, RwLock, Weak,
        atomic::{AtomicBool, AtomicI16, AtomicU64},
    },
    time::{Duration, SystemTime},
};

use native_boundary::types::{Config, TS};
use serde::Serialize;

/// Write `sent` beside its declaration as a constant of that type.
fn send<T: TS + Serialize + 'static>(sent: &T) {
    // JSON has no other number, whatever the declaration calls it.
    let cfg = Config::from_env().with_large_int("number");
    T::export_all(&cfg).unwrap();
    let name = T::name(&cfg);
    let json = serde_json::to_string_pretty(sent).unwrap();
    let file = cfg.out_dir().join(T::output_path().unwrap());
    std::fs::write(
        file.with_file_name(format!("{name}Sent.ts")),
        format!(
            "import type {{ {name} }} from \"./{name}\";\nexport const sent: {name} = {json};\n"
        ),
    )
    .unwrap();
}

#[derive(Serialize, TS)]
#[ts(export_to = "sent-values/")]
struct OtherCrates {
    array_text: arrayvec::ArrayString<4>,
    array_list: arrayvec::ArrayVec<arrayvec::ArrayVec<f32, 2>, 4>,
    astrolabe: (astrolabe::Date, astrolabe::Time, astrolabe::DateTime),
    decimal: bigdecimal::BigDecimal,
    bson_id: bson::oid::ObjectId,
    bson_uuid: bson::Uuid,
    bytes: (bytes::Bytes, bytes::BytesMut),
    chrono_date: chrono::NaiveDate,
    chrono_time: chrono::NaiveTime,
    chrono_moments: (
        chrono::NaiveDateTime,
        chrono::DateTime<chrono::Utc>,
        chrono::DateTime<chrono::Local>,
        chrono::DateTime<chrono::FixedOffset>,
    ),
    chrono_length: chrono::Duration,
    chrono_names: (chrono::Month, chrono::Weekday),
    either: [either::Either<u8, String>; 2],
    #[ts(inline)]
    either_inline: either::Either<u8, String>,
    heapless_text: heapless::String<4>,
    heapless_list: heapless::Vec<u8, 4>,
    index_set: indexmap::IndexSet<u8>,
    index_map: indexmap::IndexMap<String, u8>,
    jiff_date: jiff::civil::Date,
    jiff_time: jiff::civil::Time,
    jiff_moments: (jiff::civil::DateTime, jiff::Timestamp, jiff::ZonedDateTime),
    jiff_length: jiff::Span,
    non_empty: nonempty::NonEmpty<u8>,
    floats: (
        ordered_float::OrderedFloat<f32>,
        ordered_float::OrderedFloat<f64>,
    ),
    semver: semver::Version,
    json: serde_json::Value,
    json_number: serde_json::Number,
    json_map: serde_json::Map<String, serde_json::Value>,
    small_text: smol_str::SmolStr,
    url: url::Url,
    uuid: uuid::Uuid,
}

#[test]
fn other_crates() {
    let now = chrono::Utc::now();
    let json = serde_json::json!({ "a": [1.5, "b", null, true] });
    send(&OtherCrates {
        array_text: arrayvec::ArrayString::from("ab").unwrap(),
        array_list: [[1.5].into_iter().collect()].into_iter().collect(),
        astrolabe: (
            astrolabe::Date::now(),
            astrolabe::Time::now(),
            astrolabe::DateTime::now(),
        ),
        decimal: "1.5".parse().unwrap(),
        bson_id: bson::oid::ObjectId::new(),
        bson_uuid: bson::Uuid::new(),
        bytes: (b"ab"[..].into(), b"ab"[..].into()),
        chrono_date: now.date_naive(),
        chrono_time: now.time(),
        chrono_moments: (now.naive_utc(), now, now.into(), now.into()),
        chrono_length: chrono::Duration::seconds(5),
        chrono_names: (chrono::Month::May, chrono::Weekday::Mon),
        either: [either::Left(1), either::Right("b".into())],
        either_inline: either::Left(1),
        heapless_text: "ab".try_into().unwrap(),
        heapless_list: [1, 2].into_iter().collect(),
        index_set: [1].into(),
        index_map: [("a".into(), 1)].into(),
        jiff_date: jiff::civil::date(2026, 1, 2),
        jiff_time: jiff::civil::time(1, 2, 3, 0),
        jiff_moments: (
            jiff::civil::datetime(2026, 1, 2, 3, 4, 5, 0),
            jiff::Timestamp::now(),
            jiff::ZonedDateTime::now(),
        ),
        jiff_length: jiff::Span::new().hours(2),
        non_empty: nonempty::NonEmpty::new(1),
        floats: (1.5.into(), 1.5.into()),
        semver: semver::Version::new(1, 2, 3),
        json_map: json.as_object().unwrap().clone(),
        json,
        json_number: 1.into(),
        small_text: "ab".into(),
        url: "http://a/".parse().unwrap(),
        uuid: uuid::Uuid::max(),
    });
}

#[derive(Serialize, TS)]
#[ts(export_to = "sent-values/")]
struct Standard {
    texts: (char, String, PathBuf, Cow<'static, str>, Box<str>),
    numbers: (NonZeroU8, NonZeroI32, f32, usize),
    addresses: (IpAddr, Ipv4Addr, Ipv6Addr),
    sockets: (SocketAddr, SocketAddrV4, SocketAddrV6),
    nothing: (),
    options: [Option<u8>; 2],
    results: [Result<u8, String>; 2],
    ranges: (Range<u8>, RangeInclusive<u8>, RangeFrom<u8>, RangeTo<u8>),
    lists: (Vec<u8>, [u8; 2], Box<[u8]>, CString),
    queues: (VecDeque<u8>, LinkedList<u8>, BinaryHeap<u8>),
    times: (Duration, SystemTime),
    around: (Wrapping<u8>, Saturating<u8>, Reverse<u8>),
    atomics: (AtomicBool, AtomicI16, AtomicU64),
    sets: (HashSet<u8>, BTreeSet<u8>),
    maps: (HashMap<u8, bool>, BTreeMap<String, Vec<u8>>),
    shared: (Rc<u8>, Arc<str>),
    cells: (Cell<u8>, RefCell<u8>, Mutex<u8>, RwLock<u8>),
    phantom: PhantomData<u8>,
    weak: (Weak<u8>, rc::Weak<u8>),
}

#[test]
fn standard() {
    let v4 = SocketAddrV4::new(Ipv4Addr::LOCALHOST, 1);
    let v6 = SocketAddrV6::new(Ipv6Addr::LOCALHOST, 1, 0, 0);
    send(&Standard {
        texts: ('a', "b".into(), "c".into(), "d".into(), "e".into()),
        numbers: (NonZeroU8::MIN, NonZeroI32::MIN, 1.5, 1),
        addresses: (v4.ip().to_owned().into(), *v4.ip(), *v6.ip()),
        sockets: (v4.into(), v4, v6),
        nothing: (),
        options: [Some(1), None],
        results: [Ok(1), Err("no".into())],
        ranges: (0..3, 0..=3, 1.., ..2),
        lists: (vec![1], [1, 2], [1].into(), c"a".into()),
        queues: ([1].into(), [1].into(), [1].into()),
        times: (Duration::from_millis(1500), SystemTime::now()),
        around: (Wrapping(1), Saturating(1), Reverse(1)),
        atomics: (true.into(), 1.into(), 1.into()),
        sets: ([1].into(), [1].into()),
        maps: ([(1, true)].into(), [("a".into(), vec![1])].into()),
        shared: (1.into(), "a".into()),
        cells: (1.into(), 1.into(), 1.into(), 1.into()),
        phantom: PhantomData,
        weak: (Weak::new(), rc::Weak::new()),
    });
}
