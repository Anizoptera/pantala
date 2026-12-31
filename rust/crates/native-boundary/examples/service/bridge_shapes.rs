//! The values and lifetimes that the examples of napi-rs, wasm-bindgen, UniFFI and Neon show and that the rest of this
//! service does not. `docs/other-bridges.md` tells which of them behave differently here.

use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
    sync::{Arc, Mutex, Weak},
};

use native_boundary::{
    calls::{self, BigInt, Held},
    types::TS,
};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, TS)]
pub struct Merge {
    merge: bool,
}

/// Integers a JavaScript number cannot hold.
#[derive(Clone, Serialize, Deserialize, TS)]
pub struct Account {
    id: BigInt<u64>,
    balances: Vec<BigInt<i128>>,
    parent: Option<BigInt<u64>>,
    logins: u64,
}

/// A struct without field names is a tuple.
#[derive(Serialize, Deserialize, TS)]
pub struct Labelled(String, u32, Option<Merge>);

/// One field without a name is that field.
#[derive(Serialize, Deserialize, TS)]
pub struct Mixed(Vec<TextOrNumber>);

#[derive(Serialize, Deserialize, TS)]
#[serde(untagged)]
pub enum TextOrNumber {
    Number(u32),
    Text(String),
    Truth(bool),
    Inside { v: Box<Self> },
}

/// JSON that Rust passes on without reading it.
#[derive(Serialize, TS)]
pub struct Ready(#[ts(as = "serde_json::Value")] Box<serde_json::value::RawValue>);

/// A value that contains one of its own kind. Rust frees it in a loop, so only writing it goes deep.
#[derive(Serialize, TS)]
pub struct Nested {
    a: Option<Box<Self>>,
}

impl Nested {
    fn new(depth: u32) -> Self {
        (0..depth).fold(Self { a: None }, |inside, _| Self {
            a: Some(Box::new(inside)),
        })
    }
}

impl Drop for Nested {
    fn drop(&mut self) {
        let mut next = self.a.take();
        while let Some(mut inside) = next {
            next = inside.a.take();
        }
    }
}

/// Told apart by their fields alone.
#[derive(Deserialize, TS)]
#[serde(untagged)]
pub enum ByField {
    First {
        #[allow(dead_code)]
        foo: u32,
    },
    Second {
        #[allow(dead_code)]
        bar: u32,
    },
}

#[derive(Serialize, Deserialize, TS)]
#[serde(tag = "type2", rename_all = "lowercase")]
pub enum Occasion {
    Hello,
    Greeting { name: String },
    Optional { name: Option<String> },
    Birthday { name: String, age: u8 },
}

/// A variant with unnamed fields needs a name for its content.
#[derive(Serialize, Deserialize, TS)]
#[serde(tag = "kind", content = "at")]
pub enum Place {
    Nowhere,
    Point(u32, u32),
}

/// Crosses as its number.
#[derive(Clone, Copy, TS)]
#[ts(type = "1 | 2 | 6")]
#[repr(u8)]
pub enum Step {
    One = 1,
    Two = 2,
    Six = 6,
}

impl Serialize for Step {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u8(*self as u8)
    }
}

impl<'de> Deserialize<'de> for Step {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match u8::deserialize(deserializer)? {
            1 => Ok(Self::One),
            2 => Ok(Self::Two),
            6 => Ok(Self::Six),
            other => Err(serde::de::Error::custom(format!("{other} is no step"))),
        }
    }
}

#[derive(Serialize, Deserialize, TS)]
pub struct OddNames {
    #[serde(rename = "vite:import-glob")]
    glob: bool,
    #[serde(rename = "\0virtual")]
    hidden: String,
    #[serde(default = "two")]
    r#where: u32,
}

fn two() -> u32 {
    2
}

/// An error keeps its cause and any other fact.
#[derive(Serialize, TS)]
pub struct Refusal {
    code: &'static str,
    message: String,
    cause: Option<Box<Self>>,
}

#[derive(Serialize, Deserialize, TS)]
pub struct Timed {
    at: chrono::DateTime<chrono::Utc>,
    #[serde(default)]
    until: Option<chrono::DateTime<chrono::FixedOffset>>,
    took: chrono::Duration,
}

#[derive(Deserialize, TS)]
pub struct Line {
    from: (f32, f32),
    to: (f32, f32),
}

#[derive(Serialize, Deserialize, TS)]
pub struct Nothing {}

/// An expression inside an expression.
#[derive(Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Sum {
    Value(i64),
    Add(Vec<Self>),
}

#[derive(Serialize, TS)]
pub struct Aviary {
    bird: Held<shapes::Bird>,
    spare: Option<Held<shapes::Bird>>,
}

#[derive(Deserialize, TS)]
pub struct Visit {
    bird: Held<shapes::Bird>,
    #[serde(default)]
    others: Vec<Held<shapes::Bird>>,
}

/// Numbers that JSON has no word for, in every place a field can be.
#[derive(Clone, Serialize, TS)]
pub struct Reading {
    exact: f64,
    short: f32,
    maybe: Option<f64>,
    pair: (f64, u8),
}

/// Nothing but numbers and truths. A list of these says its names once.
#[derive(Clone, Serialize, Deserialize, TS)]
pub struct Sample {
    id: i64,
    small: i8,
    natural: u32,
    exact: f64,
    short: f32,
    held: bool,
}

/// Told apart by their fields alone. Some lists of these hold one kind and others both.
#[derive(Clone, Serialize, Deserialize, TS)]
#[serde(untagged)]
pub enum Area {
    Round { radius: f64 },
    Flat { width: u8, height: u8 },
}

/// Many crates name their error once, and then no signature shows it.
mod refusing {
    pub type Result<T> = std::result::Result<T, super::Refusal>;
}
mod shelving {
    pub type Result<T> = std::result::Result<T, super::ShelfError>;
}

/// Why a shelf did not do as asked.
#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum ShelfError {
    Full {
        limit: u32,
    },
    /// The code around the shelf failed.
    Broken(String),
}

impl From<calls::CallbackFailed> for ShelfError {
    fn from(failed: calls::CallbackFailed) -> Self {
        Self::Broken(failed.to_string())
    }
}

#[derive(Serialize, Deserialize, TS)]
pub struct Title {
    text: String,
    cover: Option<calls::Bytes>,
}

/// Where a catalogue keeps its titles. Whoever opens one writes it, with whatever storage it has.
#[calls::implemented_by_caller]
#[async_trait::async_trait]
pub trait Shelf: Send + Sync {
    /// Nothing for an unknown number.
    async fn load(&self, id: BigInt<u64>) -> Result<Option<Title>, ShelfError>;
    async fn store(&self, id: BigInt<u64>, title: &Title) -> shelving::Result<()>;
    /// Told in passing.
    async fn opened(&self, by: Held<shapes::Bird>) -> Result<(), calls::CallbackFailed>;
    fn label(&self) -> Result<String, calls::CallbackFailed>;
    /// Rust has this one itself.
    fn shelf_marks(&self) -> u32 {
        3
    }
}

/// Hears whatever happens, for years if need be.
#[calls::implemented_by_caller]
#[async_trait::async_trait]
pub trait Listener: Send + Sync {
    async fn heard(&self, number: u32) -> Result<bool, calls::CallbackFailed>;
}

#[calls::export]
pub mod shapes {
    use std::sync::atomic::{AtomicI64, Ordering};

    use native_boundary::calls::{BigInt, Bytes, Callback, Stream};

    use super::*;

    pub fn add_tuple(value: (u32, String, u8)) -> u32 {
        value.0 + u32::from(value.2)
    }

    pub fn merge_labelled(first: Labelled, second: Labelled) -> Labelled {
        if second.2.as_ref().is_some_and(|merge| merge.merge) {
            return Labelled(first.0 + &second.0, first.1 + second.1, second.2);
        }
        first
    }

    pub fn gradient(line: &Line) -> Option<f32> {
        let run = line.to.0 - line.from.0;
        (run != 0.0).then_some((line.to.1 - line.from.1) / run)
    }

    pub fn join(parts: &[String], separator: &str) -> String {
        parts.join(separator)
    }

    pub fn same_nothing(nothing: Nothing) -> Nothing {
        nothing
    }

    pub fn half_empty(values: Option<Vec<Option<f64>>>) -> usize {
        values.map_or(0, |values| values.iter().flatten().count())
    }

    /// Without the number it adds one.
    pub fn add_or_one(number: i32, other: Option<i32>) -> i32 {
        number + other.unwrap_or(1)
    }

    pub fn nested_numbers() -> [[[u32; 1]; 1]; 2] {
        [[[1]], [[1]]]
    }

    pub fn same_map(map: BTreeMap<String, u32>) -> BTreeMap<String, u32> {
        map
    }

    pub fn number_keys(map: BTreeMap<i32, bool>) -> BTreeMap<i32, bool> {
        map
    }

    pub fn same_set(set: BTreeSet<String>) -> BTreeSet<String> {
        set
    }

    pub fn same_mixed(mixed: Mixed) -> Mixed {
        mixed
    }

    pub fn which(value: ByField) -> char {
        match value {
            ByField::First { .. } => 'A',
            ByField::Second { .. } => 'B',
        }
    }

    pub fn same_occasion(occasion: Occasion) -> Occasion {
        occasion
    }

    pub fn same_places(places: Vec<Place>) -> Vec<Place> {
        places
    }

    pub fn samples(count: u32) -> Vec<Sample> {
        let sample = |id: u32| Sample {
            id: i64::from(id) << 20,
            small: -1,
            natural: u32::MAX - id,
            exact: f64::from(id) / 3.0,
            short: 0.1,
            held: id.is_multiple_of(2),
        };
        (0..count).map(sample).collect()
    }

    pub fn same_samples(samples: Vec<Sample>) -> Vec<Sample> {
        samples
    }

    pub fn same_areas(areas: Vec<Area>) -> Vec<Area> {
        areas
    }

    pub fn next_step(step: Step) -> Step {
        match step {
            Step::One => Step::Two,
            Step::Two | Step::Six => Step::Six,
        }
    }

    pub fn same_odd_names(names: OddNames) -> OddNames {
        names
    }

    pub fn same_json(value: serde_json::Value) -> serde_json::Value {
        value
    }

    /// The same, where JavaScript also looks for bytes.
    pub fn same_beside(value: serde_json::Value, bytes: Bytes) -> serde_json::Value {
        drop(bytes);
        value
    }

    /// The same, after a turn in a queue.
    pub async fn same_later(value: serde_json::Value) -> serde_json::Value {
        value
    }

    pub fn ask_json(ask: Callback<(), serde_json::Value>) -> Result<serde_json::Value, String> {
        ask.call(()).map_err(|error| error.to_string())
    }

    pub async fn ask_json_later(
        ask: Callback<(), serde_json::Value>,
    ) -> Result<serde_json::Value, String> {
        ask.request(()).await.map_err(|error| error.to_string())
    }

    /// NaN, both infinities, -0 and 0.1 in turn.
    pub fn odd_number(which: usize) -> f64 {
        [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, -0.0, 0.1][which % 5]
    }

    // Nothing but numbers and booleans, so each crosses as its own eight bytes.
    pub fn same_number(value: f64) -> f64 {
        value
    }

    pub fn same_signed(value: i64) -> i64 {
        value
    }

    pub fn same_natural(value: u64) -> u64 {
        value
    }

    pub fn same_byte(value: u8) -> u8 {
        value
    }

    pub fn same_truth(value: bool) -> bool {
        value
    }

    /// `f32` crosses as text, so its shortest digits arrive.
    pub fn same_short(value: f32) -> f32 {
        value
    }

    pub struct Tally(AtomicI64);

    pub fn tally(start: i32) -> Tally {
        Tally(i64::from(start).into())
    }

    impl Tally {
        pub fn total(&self) -> i64 {
            self.0.load(Ordering::Relaxed)
        }

        pub fn subtract(&self, amount: u32, from_zero: bool) -> Result<i64, String> {
            if amount == 0 {
                return Err("nothing to subtract".to_owned());
            }
            let left = if from_zero { 0 } else { self.total() } - i64::from(amount);
            self.0.store(left, Ordering::Relaxed);
            Ok(left)
        }

        pub async fn is_above(&self, limit: f64) -> bool {
            self.total() as f64 > limit
        }
    }

    /// A long list crosses as columns and a short one as JSON.
    pub fn readings(count: usize) -> Vec<Reading> {
        let reading = |which| {
            let exact = odd_number(which);
            Reading {
                exact,
                short: exact as f32,
                maybe: (which % 2 == 0).then_some(exact),
                pair: (exact, 1),
            }
        };
        (0..count).map(reading).collect()
    }

    pub fn deep_json(depth: u32) -> serde_json::Value {
        (0..depth).fold(
            serde_json::Value::Null,
            |inside, _| serde_json::json!({ "a": inside }),
        )
    }

    pub fn nested(depth: u32) -> Nested {
        Nested::new(depth)
    }

    /// Threads of a pool have less stack.
    pub async fn nested_later(depth: u32) -> Nested {
        Nested::new(depth)
    }

    /// Rust passes the text on without reading it, however deep it goes.
    pub async fn send_json(text: String) -> Ready {
        Ready(serde_json::value::RawValue::from_string(text).expect("JSON"))
    }

    pub fn later(times: Timed) -> Timed {
        Timed {
            at: times.at + times.took,
            ..times
        }
    }

    pub fn join_path(path: PathBuf, segment: &str) -> PathBuf {
        path.join(segment)
    }

    pub fn upper(letter: char) -> char {
        letter.to_ascii_uppercase()
    }

    /// Fails where the sum leaves its type.
    pub fn add_exactly(a: u64, b: u64) -> Result<u64, String> {
        a.checked_add(b).ok_or_else(|| format!("{a} + {b}"))
    }

    pub fn same_id(id: BigInt<u64>) -> BigInt<u64> {
        id
    }

    /// Fails with the balance where the sum leaves its type.
    pub fn pay(account: Account, amount: BigInt<i128>) -> Result<Account, BigInt<i128>> {
        let mut paid = account.clone();
        for balance in &mut paid.balances {
            balance.0 = (balance.0.checked_add(amount.0)).ok_or(*balance)?;
        }
        Ok(paid)
    }

    pub fn ask_id(ask: Callback<(BigInt<u64>,), BigInt<i64>>) -> Result<BigInt<i64>, String> {
        (ask.call((BigInt(u64::MAX),))).map_err(|error| error.to_string())
    }

    pub fn total(sum: Sum) -> i64 {
        match sum {
            Sum::Value(value) => value,
            Sum::Add(parts) => parts.into_iter().map(total).sum(),
        }
    }

    pub fn small_numbers(signed: Vec<i8>, by: &[u16]) -> Vec<i16> {
        let by = by.iter().map(|by| i16::try_from(*by).unwrap_or(0));
        signed.into_iter().map(i16::from).chain(by).collect()
    }

    pub fn large_numbers(values: Vec<i64>) -> Vec<i64> {
        values
    }

    pub fn refuse() -> refusing::Result<()> {
        let cause = Refusal {
            code: "inner",
            message: "Inner\0Error".to_owned(),
            cause: None,
        };
        Err(Refusal {
            code: "outer",
            message: "Manual Error".to_owned(),
            cause: Some(Box::new(cause)),
        })
    }

    /// What Rust learns when the callback throws, and what it returns otherwise.
    pub fn catch(callback: Callback<(Option<String>, String), Option<u32>>) -> String {
        match callback.call((None, "World".to_owned())) {
            Ok(value) => format!("{value:?}"),
            Err(error) => error.to_string(),
        }
    }

    /// What a foreign object would implement, one function each.
    pub fn introduce(name: Callback<(), String>, greet: Callback<(String,), String>) -> String {
        name.call(())
            .and_then(|name| greet.call((name,)))
            .unwrap_or_default()
    }

    /// The caller's functions may wait.
    pub async fn introduce_later(
        name: Callback<(), String>,
        greet: Callback<(String,), String>,
    ) -> Result<String, String> {
        let failed = |error: calls::CallbackFailed| error.to_string();
        let name = name.request(()).await.map_err(failed)?;
        greet.request((name,)).await.map_err(failed)
    }

    /// Asks from several threads at once.
    pub async fn ask_from_threads(threads: u32, ask: Callback<(u32,), u32>) -> Result<u32, String> {
        let ask = Arc::new(ask);
        let (send, answers) = std::sync::mpsc::channel();
        for number in 0..threads {
            let (ask, send) = (Arc::clone(&ask), send.clone());
            let work = async move {
                let _ = send.send(ask.request((number,)).await);
            };
            super::on_a_thread(work);
        }
        drop(send);
        super::off_this_thread(move || {
            answers
                .into_iter()
                .map(|answer| answer.unwrap_or(1000))
                .sum()
        })
        .await
    }

    /// An object that JavaScript holds. Its field is private, so each fact has a method.
    pub struct Bird {
        name: Mutex<String>,
    }

    pub fn hatch(name: &str) -> Bird {
        Bird {
            name: Mutex::new(name.to_owned()),
        }
    }

    pub fn hatch_maybe(name: Option<String>) -> Option<Held<Bird>> {
        name.map(|name| Held::new(hatch(&name)))
    }

    impl Bird {
        pub fn name(&self) -> String {
            self.name.lock().expect("no panic holds it").clone()
        }

        pub fn rename(&self, name: &str) {
            name.clone_into(&mut self.name.lock().expect("no panic holds it"));
        }

        /// Another object from this one.
        pub fn child(&self) -> Held<Self> {
            Held::new(hatch(&format!("{} junior", self.name())))
        }

        pub async fn name_later(&self) -> String {
            self.name()
        }
    }

    /// A constructor that can fail, with an error that is itself an object.
    pub fn hatch_named(name: &str) -> Result<Held<Bird>, Held<Bird>> {
        let bird = Held::new(hatch(name));
        if name.is_empty() { Err(bird) } else { Ok(bird) }
    }

    /// A constructor that waits.
    pub async fn hatch_later(name: String) -> Held<Bird> {
        Held::new(hatch(&name))
    }

    /// Rust compares objects. JavaScript sees only their handles.
    pub fn same_bird(a: Held<Bird>, b: Held<Bird>) -> bool {
        std::ptr::eq(&raw const *a, &raw const *b)
    }

    /// Rust keeps an object of the caller for the whole process.
    static FAVOURITE: Mutex<Option<Held<Bird>>> = Mutex::new(None);

    pub fn set_favourite(bird: Option<Held<Bird>>) {
        *FAVOURITE.lock().expect("no panic holds it") = bird;
    }

    pub fn favourite() -> Option<Held<Bird>> {
        FAVOURITE.lock().expect("no panic holds it").clone()
    }

    /// The same bird each time.
    pub fn national_bird() -> Held<Bird> {
        static BIRD: std::sync::LazyLock<Held<Bird>> =
            std::sync::LazyLock::new(|| Held::new(hatch("robin")));
        BIRD.clone()
    }

    pub fn build_aviary() -> Aviary {
        Aviary {
            bird: Held::new(hatch("Carolyn")),
            spare: None,
        }
    }

    pub fn visit(visit: Visit) -> Held<Bird> {
        visit.others.into_iter().next().unwrap_or(visit.bird)
    }

    /// Lends itself to the remotes it returns.
    pub struct Repository {
        directory: String,
        remotes: Mutex<Vec<Weak<str>>>,
    }

    /// Keeps the repository alive, also after JavaScript let it go.
    pub struct Remote {
        repository: Held<Repository>,
        name: Arc<str>,
    }

    pub fn open_repository(directory: &str) -> Repository {
        Repository {
            directory: directory.to_owned(),
            remotes: Mutex::default(),
        }
    }

    pub fn open_remote(repository: Held<Repository>, name: &str) -> Remote {
        let name: Arc<str> = name.into();
        let mut remotes = repository.remotes.lock().expect("no panic holds it");
        remotes.push(Arc::downgrade(&name));
        drop(remotes);
        Remote { repository, name }
    }

    impl Repository {
        /// Only those somebody still holds.
        pub fn remotes(&self) -> Vec<String> {
            let remotes = self.remotes.lock().expect("no panic holds it");
            let alive = remotes.iter().filter_map(Weak::upgrade);
            alive.map(|name| name.as_ref().to_owned()).collect()
        }
    }

    impl Remote {
        pub fn address(&self) -> String {
            format!("{}/{}", self.repository.directory, self.name)
        }
    }

    /// A generator that JavaScript can steer.
    pub struct Fibonacci(Mutex<(u32, u32)>);

    pub fn fibonacci() -> Fibonacci {
        Fibonacci(Mutex::new((0, 1)))
    }

    impl Fibonacci {
        pub fn next(&self, from: Option<u32>) -> u32 {
            let mut state = self.0.lock().expect("no panic holds it");
            *state = match from {
                Some(from) => (from, from + 1),
                // A stream produces ahead of its reader, so this can go past what anyone asked for.
                None => (state.1, state.0.wrapping_add(state.1)),
            };
            state.0
        }
    }

    /// Numbers without an end.
    pub fn all_fibonacci() -> Stream<u32> {
        let numbers = fibonacci();
        Stream::from_iterator(std::iter::from_fn(move || Some(numbers.next(None))))
    }

    /// Fails after the first chunk.
    pub fn failing_chunks() -> Stream<Result<Bytes, String>> {
        Stream::from_iterator([Ok(Bytes(b"partial".to_vec())), Err("boom".to_owned())].into_iter())
    }

    /// An object that works through functions of its caller, as a client does with its network and
    /// its storage.
    pub struct Catalogue {
        load: Callback<(String,), Option<String>>,
        store: Callback<(String, String), ()>,
    }

    /// Lends the catalogue to `run` for as long as `run` takes. The functions belong to this call,
    /// so nobody has to say when Rust lets go of them.
    pub async fn with_catalogue(
        load: Callback<(String,), Option<String>>,
        store: Callback<(String, String), ()>,
        run: Callback<(Held<Catalogue>,), ()>,
    ) -> Result<(), String> {
        let catalogue = Held::new(Catalogue { load, store });
        let done = run.request((catalogue,)).await;
        done.map_err(|error| error.to_string())
    }

    impl Catalogue {
        pub async fn rename(&self, id: String, title: String) -> Result<Option<String>, String> {
            let old = self.load.request((id.clone(),)).await;
            let old = old.map_err(|error| error.to_string())?;
            let stored = self.store.request((id, title)).await;
            stored.map_err(|error| error.to_string())?;
            Ok(old)
        }
    }

    /// A client that works through an object of its caller for as long as it lives.
    pub struct Library {
        shelf: Arc<dyn Shelf>,
    }

    pub fn open_library(shelf: Arc<dyn Shelf>) -> Result<Library, String> {
        if shelf.shelf_marks() != 3 {
            return Err("the shelf lost its marks".to_owned());
        }
        Ok(Library { shelf })
    }

    /// Fails although it got the shelf.
    pub fn open_nothing(shelf: Arc<dyn Shelf>, count: u8) -> Result<Library, String> {
        drop(shelf);
        Err(format!("no library among {count}"))
    }

    pub fn has_shelf(shelf: Option<Box<dyn Shelf>>) -> bool {
        shelf.is_some()
    }

    impl Library {
        pub async fn rename(
            &self,
            id: BigInt<u64>,
            text: String,
        ) -> Result<Option<Title>, ShelfError> {
            let old = self.shelf.load(id).await?;
            let cover = Some(calls::Bytes(vec![1, 2, 3]));
            self.shelf.store(id, &Title { text, cover }).await?;
            Ok(old)
        }

        pub async fn welcome(&self, name: String) -> Result<(), String> {
            let opened = self.shelf.opened(Held::new(hatch(&name))).await;
            opened.map_err(|failed| failed.to_string())
        }

        pub fn label(&self) -> Result<String, String> {
            self.shelf.label().map_err(|failed| failed.to_string())
        }

        /// Takes and returns numbers alone, and still asks the caller.
        pub fn label_length(&self) -> usize {
            self.shelf.label().map_or(0, |label| label.len())
        }

        /// Nobody waits for the second answer.
        pub async fn first_of_two(&self) -> Result<Option<Title>, ShelfError> {
            let (mut one, mut two) = (self.shelf.load(BigInt(1)), self.shelf.load(BigInt(2)));
            std::future::poll_fn(|context| match one.as_mut().poll(context) {
                std::task::Poll::Pending => two.as_mut().poll(context),
                ready => ready,
            })
            .await
        }
    }

    /// Sends from a thread of its own, whether or not a call is running.
    pub struct Radio {
        on: Arc<std::sync::atomic::AtomicBool>,
    }

    pub fn tune(listener: Arc<dyn Listener>, every: u32) -> Radio {
        let on = Arc::new(std::sync::atomic::AtomicBool::new(true));
        super::send_events(listener, every, on.clone());
        Radio { on }
    }

    impl Radio {
        pub fn is_on(&self) -> bool {
            self.on.load(Ordering::Relaxed)
        }
    }

    impl Drop for Radio {
        fn drop(&mut self) {
            self.on.store(false, Ordering::Relaxed);
        }
    }

    /// Push events and obey each answer. The call is the subscription: it owns the function, and
    /// cancelling it withdraws the function.
    pub async fn watch(events: u32, keep_going: Callback<(u32,), bool>) -> Result<u32, String> {
        for event in 0..events {
            let wanted = keep_going.request((event,)).await;
            if !wanted.map_err(|error| error.to_string())? {
                return Ok(event + 1);
            }
        }
        Ok(events)
    }

    /// Pull chunks from JavaScript until `wanted` bytes arrived. Asking for one at a time keeps a
    /// fast source from piling up here.
    pub async fn take_bytes(
        wanted: usize,
        next: Callback<(), Option<Bytes>>,
    ) -> Result<usize, String> {
        let mut taken = 0;
        while taken < wanted {
            let chunk = next.request(()).await.map_err(|error| error.to_string())?;
            let Some(chunk) = chunk else { break };
            taken += chunk.0.len();
        }
        Ok(taken)
    }

    /// Reads the chunks that JavaScript hands over one at a time.
    #[derive(Default)]
    pub struct Collector(Mutex<Vec<u8>>);

    pub fn collect_chunks() -> Collector {
        Collector::default()
    }

    impl Collector {
        pub async fn write(&self, chunk: Vec<u8>) {
            self.0.lock().expect("no panic holds it").extend(chunk);
        }

        pub fn finish(&self) -> Vec<u8> {
            std::mem::take(&mut *self.0.lock().expect("no panic holds it"))
        }
    }
}

#[cfg(not(target_family = "wasm"))]
fn on_a_thread(work: impl Future<Output = ()> + Send + 'static) {
    std::thread::spawn(move || {
        let runtime = tokio::runtime::Builder::new_current_thread().build();
        runtime.expect("no runtime").block_on(work);
    });
}

#[cfg(not(target_family = "wasm"))]
async fn off_this_thread<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let (send, answer) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || drop(send.send(work())));
    answer.await.map_err(|error| error.to_string())
}

#[cfg(not(target_family = "wasm"))]
fn send_events(listener: Arc<dyn Listener>, every: u32, on: Arc<std::sync::atomic::AtomicBool>) {
    use std::sync::atomic::Ordering::Relaxed;
    on_a_thread(async move {
        for number in 0.. {
            std::thread::sleep(std::time::Duration::from_millis(every.into()));
            if !on.load(Relaxed) {
                break;
            }
            if !listener.heard(number).await.unwrap_or(false) {
                on.store(false, Relaxed);
            }
        }
    });
}

#[cfg(target_family = "wasm")]
fn send_events(_: Arc<dyn Listener>, _: u32, _: Arc<std::sync::atomic::AtomicBool>) {}

#[cfg(target_family = "wasm")]
fn on_a_thread(_: impl Future<Output = ()>) {}

#[cfg(target_family = "wasm")]
async fn off_this_thread<T>(_: impl FnOnce() -> T) -> Result<T, String> {
    Err("This Wasm build has no worker threads".to_owned())
}
