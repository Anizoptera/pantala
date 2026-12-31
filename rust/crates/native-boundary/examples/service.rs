//! A service that uses every way a value can cross. `scripts/service-client.mts` calls it from each
//! host, natively and as WebAssembly.
#![allow(missing_docs)] // Names that explain themselves stay readable here.

use native_boundary::{calls, types::TS};
use serde::{Deserialize, Serialize};

#[path = "service/bridge_shapes.rs"]
pub mod bridge_shapes;

#[path = "service/forms.rs"]
pub mod forms;

#[path = "service/life_cycles.rs"]
pub mod life_cycles;

#[path = "service/other_json.rs"]
pub mod other_json;

#[path = "service/strange_names.rs"]
pub mod strange_names;

#[cfg(not(target_family = "wasm"))]
#[path = "service/c_tools.rs"]
pub mod c_tools;

#[cfg(all(feature = "java", not(target_family = "wasm")))]
#[path = "service/java_classes.rs"]
pub mod java_classes;

/// What to look for.
#[derive(Serialize, Deserialize, TS)]
// The service still puts it into its own two folders: it reads and writes different fields.
#[ts(export_to = "../../elsewhere/")]
pub struct Query {
    #[serde(rename(deserialize = "searchFor"))]
    text: String,
    limit: Option<u32>,
}

#[derive(Serialize, TS)]
pub struct Page {
    lines: Vec<String>,
    /// The query as Rust understood it.
    query: Query,
}

#[derive(Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SearchError {
    EmptyQuery,
    TooMany { limit: u32 },
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    id: u64,
    name: String,
    score: f64,
    is_new: bool,
    level: Level,
    parent: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<String>,
    /// Null in every row.
    nothing: Option<u8>,
    more: Option<Vec<u8>>,
    /// Only JSON can carry it.
    ratio: Option<f32>,
}

#[derive(Serialize, TS)]
pub struct Sheet {
    total: u32,
    rows: Vec<Row>,
}

#[derive(Serialize, TS)]
pub struct StoredSpot(#[ts(as = "Spot")] Box<serde_json::value::RawValue>);

#[derive(Serialize, TS)]
pub struct Group {
    title: String,
    /// The first group has none.
    members: Vec<Member>,
    corner: [f64; 2],
}

#[derive(Serialize, TS)]
pub struct Member {
    tags: Vec<String>,
    spot: Option<Spot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    best: Option<Spot>,
}

#[derive(Serialize, TS)]
pub struct Spot {
    x: f64,
    seen: bool,
}

impl Group {
    fn numbered(id: u32) -> Self {
        let spot = |seen| Spot {
            x: f64::from(id) / 4.0,
            seen,
        };
        Self {
            title: format!("gröup {id}"),
            members: (0..id % 4)
                .map(|n| Member {
                    tags: (0..n).map(|tag| format!("😀{tag}")).collect(),
                    spot: (n != 1).then(|| spot(true)),
                    best: (n == 2).then(|| spot(false)),
                })
                .collect(),
            corner: [f64::from(id), -0.0],
        }
    }
}

#[derive(Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Level {
    Low,
    VeryHigh,
}

/// What makes the last row different.
#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum RowChange {
    /// A field that is left out.
    NoNote,
    /// A number that JSON prints differently.
    Ratio,
    /// A list inside the record.
    Nested,
    NotFinite,
    /// More than a JavaScript number holds.
    TooLarge,
}

impl Row {
    fn numbered(id: u32) -> Self {
        Self {
            id: id.into(),
            name: format!("\u{feff}näme \"{id}\" 😀"),
            score: f64::from(id) / 3.0 - 1.0,
            is_new: id.is_multiple_of(2),
            level: if id.is_multiple_of(5) {
                Level::VeryHigh
            } else {
                Level::Low
            },
            parent: id.checked_sub(3).map(|id| -(id as i32)),
            note: Some(format!("nöte {id}")),
            nothing: None,
            more: None,
            ratio: None,
        }
    }

    fn change(&mut self, change: RowChange) {
        match change {
            RowChange::NoNote => self.note = None,
            RowChange::Ratio => self.ratio = Some(0.1),
            RowChange::Nested => self.more = Some(vec![1, 2]),
            RowChange::NotFinite => self.score = f64::NAN,
            RowChange::TooLarge => self.id = u64::MAX,
        }
    }
}

/// A chain of records, each inside the one before.
#[derive(Serialize, TS)]
pub struct Link {
    next: Option<Box<Self>>,
}

/// Any value that serde can describe.
#[derive(TS)]
#[ts(type = "unknown")]
pub enum Anything {
    Null,
    /// Left out of its record.
    Absent,
    Number(f64),
    Integer(i64),
    Truth(bool),
    Text(String),
    List(Vec<Self>),
    Record(Vec<(&'static str, Self)>),
}

impl Serialize for Anything {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;

        match self {
            Self::Null | Self::Absent => serializer.serialize_none(),
            Self::Number(number) => number.serialize(serializer),
            Self::Integer(integer) => integer.serialize(serializer),
            Self::Truth(truth) => truth.serialize(serializer),
            Self::Text(text) => text.serialize(serializer),
            Self::List(list) => list.serialize(serializer),
            Self::Record(fields) => {
                let mut record = serializer.serialize_struct("Record", fields.len())?;
                for (name, value) in fields {
                    match value {
                        Self::Absent => record.skip_field(name)?,
                        value => record.serialize_field(name, value)?,
                    }
                }
                record.end()
            }
        }
    }
}

/// What the values of one list have in common, so that most lists have columns.
enum Kind {
    Number,
    Integer,
    Truth,
    Text,
    List(Box<Self>),
    Record(Vec<(&'static str, Self)>),
}

/// The same throws for the same seed.
struct Dice(u64);

impl Dice {
    fn below(&mut self, end: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0.wrapping_mul(0x2545_f491_4f6c_dd1d) >> 32) as usize % end
    }

    fn kind(&mut self, depth: usize) -> Kind {
        // Names that mean something to JavaScript, or change the order of the fields.
        const NAMES: [&str; 9] = [
            "id",
            "10",
            "2",
            "näme \"x\"",
            "constructor",
            "",
            "toJSON",
            "length",
            "__proto__",
        ];
        match self.below(if depth == 0 { 4 } else { 8 }) {
            0 => Kind::Number,
            1 => Kind::Integer,
            2 => Kind::Truth,
            3 => Kind::Text,
            4 => Kind::List(Box::new(self.kind(depth - 1))),
            _ => {
                let (first, count) = (self.below(5), self.below(5));
                let names = NAMES.iter().skip(first).take(count);
                Kind::Record(names.map(|name| (*name, self.kind(depth - 1))).collect())
            }
        }
    }

    fn value(&mut self, kind: &Kind) -> Anything {
        const TEXTS: [&str; 8] = ["", "a", "\u{feff}", "😀", "\0", "\"\\", "é", "\u{2028}\r\n"];
        match (self.below(400), kind) {
            // One that fits no column.
            (0, _) => {
                let other = self.kind(1);
                self.value(&other)
            }
            (1..40, _) => Anything::Null,
            (_, Kind::Number) => Anything::Number(match self.below(6) {
                0 => -0.0,
                1 => f64::NAN,
                2 => 5e-324,
                // Nearly any number there is.
                _ => f64::from_bits(self.0),
            }),
            (_, Kind::Integer) => {
                let most = (1_i64 << 53) - 1;
                Anything::Integer(most - self.below(3) as i64 * most)
            }
            (_, Kind::Truth) => Anything::Truth(self.below(2) == 0),
            (_, Kind::Text) => {
                let parts = self.below(4);
                Anything::Text((0..parts).map(|_| TEXTS[self.below(8)]).collect())
            }
            (_, Kind::List(kind)) => {
                let length = self.below(4);
                Anything::List((0..length).map(|_| self.value(kind)).collect())
            }
            (_, Kind::Record(fields)) => Anything::Record(
                fields
                    .iter()
                    .map(|(name, kind)| match self.below(50) {
                        0 => (*name, Anything::Absent),
                        _ => (*name, self.value(kind)),
                    })
                    .collect(),
            ),
        }
    }
}

/// Runs on an executor the crate already has.
#[cfg(not(target_family = "wasm"))]
#[calls::export(spawn = super::on_tokio)]
pub mod tokio_tools {
    /// Panics on any thread that is not Tokio's.
    pub async fn double(number: u32) -> u32 {
        let work = tokio::task::spawn_blocking(move || number * 2);
        work.await.expect("the task panicked")
    }

    pub async fn wait_forever() {
        std::future::pending::<()>().await;
    }

    pub async fn finish_first(
        text: String,
        cancellation: native_boundary::calls::Cancellation,
    ) -> String {
        cancellation.requested().await;
        tokio::task::yield_now().await;
        text + " finished"
    }
}

/// Work that cannot stop halfway, two at a time.
#[cfg(not(target_family = "wasm"))]
#[calls::export(limit = 2)]
pub mod few_places {
    use std::sync::{Condvar, Mutex};

    static INSIDE: Mutex<(u32, bool)> = Mutex::new((0, false));
    static OPENED: Condvar = Condvar::new();

    /// Blocks its thread until `let_go(true)`.
    pub async fn block() {
        let mut state = INSIDE.lock().expect("no panic holds it");
        state.0 += 1;
        let blocked = OPENED.wait_while(state, |state| !state.1);
        blocked.expect("no panic holds it").0 -= 1;
    }

    pub fn let_go(open: bool) {
        INSIDE.lock().expect("no panic holds it").1 = open;
        OPENED.notify_all();
    }

    /// How many calls block now.
    pub fn inside() -> u32 {
        INSIDE.lock().expect("no panic holds it").0
    }

    /// The same, but it needs a place first.
    pub async fn inside_later() -> u32 {
        inside()
    }
}

/// A thread of its own makes numbers, whoever reads them.
#[cfg(not(target_family = "wasm"))]
#[calls::export]
pub mod eager_source {
    use std::{
        pin::Pin,
        sync::atomic::{AtomicU32, Ordering::SeqCst},
        task::{Context, Poll},
    };

    use native_boundary::calls::Stream;
    use tokio::sync::mpsc;

    static MADE: AtomicU32 = AtomicU32::new(0);
    static RUNNING: AtomicU32 = AtomicU32::new(0);

    struct Unread(mpsc::Receiver<u32>);

    impl futures_core::Stream for Unread {
        type Item = u32;
        fn poll_next(mut self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<Option<u32>> {
            self.0.poll_recv(context)
        }
    }

    /// The numbers below `end`. The thread waits while `room` of them are unread.
    pub fn make_numbers(end: u32, room: usize) -> Stream<u32> {
        let (numbers, unread) = mpsc::channel(room);
        RUNNING.fetch_add(1, SeqCst);
        std::thread::spawn(move || {
            for number in 0..end {
                // Fails once nobody can read it any more.
                if numbers.blocking_send(number).is_err() {
                    break;
                }
                MADE.fetch_add(1, SeqCst);
            }
            RUNNING.fetch_sub(1, SeqCst);
        });
        Stream::new(Unread(unread))
    }

    /// How many numbers all threads made, and how many threads still run.
    pub fn made() -> [u32; 2] {
        [&MADE, &RUNNING].map(|count| count.load(SeqCst))
    }
}

#[cfg(not(target_family = "wasm"))]
fn on_tokio(work: std::pin::Pin<Box<dyn Future<Output = ()> + Send>>) {
    static RUNTIME: std::sync::LazyLock<tokio::runtime::Handle> = std::sync::LazyLock::new(|| {
        let runtime = tokio::runtime::Builder::new_current_thread().build();
        let runtime = runtime.expect("no runtime");
        let handle = runtime.handle().clone();
        std::thread::spawn(move || runtime.block_on(std::future::pending::<()>()));
        handle
    });
    RUNTIME.spawn(work);
}

/// What a library needs that another crate makes an addon.
#[cfg(all(not(target_family = "wasm"), not(feature = "node-addon")))]
#[napi_derive::napi]
pub fn call_text_search(
    service: f64,
    call: u32,
    request: &[u8],
    length: u32,
    mut reply: napi::bindgen_prelude::BufferSlice<'_>,
) -> f64 {
    let serve = |module: fn(f64, u32, &[u8], u32, &mut [u8]) -> f64| {
        let answer = module(service, call, request, length, &mut reply);
        (!answer.is_nan()).then_some(answer)
    };
    [
        text_search::serve_call,
        document_tools::serve_call,
        secret_tools::serve_call,
        word_tools::serve_call,
        eager_source::serve_call,
        few_places::serve_call,
        tokio_tools::serve_call,
        c_tools::c_tools::serve_call,
        bridge_shapes::shapes::serve_call,
        forms::every_form::serve_call,
        life_cycles::life_cycles::serve_call,
        life_cycles::labels::serve_call,
        other_json::other_json::serve_call,
        strange_names::strange_names::serve_call,
    ]
    .into_iter()
    .find_map(serve)
    .unwrap_or(f64::NAN)
}

/// Says no more than it has to.
#[calls::export(withhold)]
pub mod secret_tools {
    pub fn half(number: u32) -> Result<u32, String> {
        assert!(number != 1, "the secret formula");
        if number == 3 {
            return Err("three".to_owned());
        }
        Ok(number / 2)
    }

    pub async fn half_later(number: u32) -> u32 {
        assert!(number != 1, "the secret formula");
        number / 2
    }
}

/// Any copy of this code can answer.
#[calls::export(stateless)]
pub mod word_tools {
    pub fn count_words(text: &str) -> usize {
        assert!(text != "stop", "stopped on purpose");
        text.split_whitespace().count()
    }

    pub async fn longest_word(text: String) -> Option<String> {
        let words = text.split_whitespace();
        words.max_by_key(|word| word.len()).map(str::to_owned)
    }

    /// What Rust alone learns of the machine: the time in milliseconds, a random number, the pause
    /// a clock measured, and why there is no file. Nothing where Rust has no system to ask.
    pub fn machine() -> Option<(u64, String, bool, String)> {
        if cfg!(all(target_family = "wasm", target_os = "unknown")) {
            return None;
        }
        use std::{hash, time};
        let begun = time::Instant::now();
        let since = time::SystemTime::now().duration_since(time::UNIX_EPOCH);
        let random = hash::BuildHasher::hash_one(&hash::RandomState::new(), 0);
        let missing = std::fs::read("/nowhere/at all").expect_err("nobody made it");
        #[cfg(target_family = "wasm")]
        {
            eprint!("half ü ");
            eprintln!("line\nand another");
            println!("said");
        }
        Some((
            since.expect("after 1970").as_millis() as u64,
            random.to_string(),
            begun.elapsed() < time::Duration::from_secs(60),
            missing.kind().to_string(),
        ))
    }

    /// Which build answered.
    pub fn build() -> &'static str {
        std::env::consts::FAMILY
    }
}

#[derive(Serialize, Deserialize, TS)]
pub struct File {
    name: String,
    data: calls::Bytes,
    more: Option<Vec<calls::Bytes>>,
    #[serde(default)]
    left: Option<calls::Held<text_search::Document>>,
}

/// Where a caller has a name as text or as bytes.
#[derive(Serialize, Deserialize, TS)]
#[serde(untagged)]
pub enum Name {
    Text(String),
    Bytes(calls::Bytes),
}

#[derive(Serialize, TS)]
pub struct Cut {
    parts: Vec<calls::Held<text_search::Document>>,
    ticket: calls::Held<document_tools::Ticket>,
    count: u64,
    /// Looks like bytes to a careless reader.
    #[ts(type = "Array<number>")]
    note: Box<serde_json::value::RawValue>,
}

/// Works on the documents of another module.
#[calls::export]
pub mod document_tools {
    use native_boundary::calls::{Bytes, Callback, Held, Stream};

    use super::{
        Cut, File, Name,
        text_search::{Document, open_document},
    };

    /// Only proves that its holder cut a document.
    pub struct Ticket(usize);

    impl Ticket {}

    fn document(text: &str) -> Held<Document> {
        Held::new(open_document(text).unwrap_or_else(|_| panic!("no text")))
    }

    /// Fails to answer when a part cannot be counted.
    pub fn cut_document(document: Held<Document>, counts: bool) -> Cut {
        let parts: Vec<_> = document.text().lines().map(self::document).collect();
        Cut {
            ticket: Held::new(Ticket(parts.len())),
            count: if counts { parts.len() as u64 } else { u64::MAX },
            parts,
            note: serde_json::value::RawValue::from_string("[1e999,0,1]".into()).expect("JSON"),
        }
    }

    pub async fn join_documents(
        parts: Vec<Held<Document>>,
        last: Option<Held<Document>>,
        ticket: Held<Ticket>,
    ) -> Result<Held<Document>, Vec<Bytes>> {
        if ticket.0 != parts.len() {
            let texts = parts.iter().map(|part| part.text().into_bytes().into());
            return Err(texts.collect());
        }
        let all = parts.iter().chain(&last).map(|part| part.text());
        Ok(document(&all.collect::<Vec<_>>().join("\n")))
    }

    pub fn read_ticket(ticket: &Ticket) -> usize {
        ticket.0
    }

    /// Every byte plus one.
    pub fn change_files(files: Vec<File>, by: &[u8]) -> Vec<File> {
        let change =
            |bytes: Bytes| Bytes(bytes.iter().map(|byte| byte.wrapping_add(by[0])).collect());
        files
            .into_iter()
            .map(|file| File {
                data: change(file.data),
                more: file.more.map(|more| more.into_iter().map(change).collect()),
                ..file
            })
            .collect()
    }

    pub fn same_names(names: Vec<Name>) -> Vec<Name> {
        names
    }

    pub fn first_bytes(all: Vec<Bytes>) -> Option<Bytes> {
        all.into_iter().next()
    }

    pub fn stream_files(count: u8) -> Stream<File> {
        Stream::from_iterator((0..count).map(|n| File {
            name: n.to_string(),
            data: Bytes(vec![n; usize::from(n)]),
            more: None,
            left: Some(document("streamed")),
        }))
    }

    /// Gives a file to JavaScript and takes one back.
    pub async fn trade(
        file: File,
        with: Callback<(File, Held<Document>), File>,
    ) -> Result<File, String> {
        let gift = document("gift");
        with.request((file, gift))
            .await
            .map_err(|error| error.to_string())
    }

    /// Another serializer cannot carry them, and must not lose them without a word.
    pub fn print_bytes() -> String {
        serde_json::to_value(Bytes(vec![1]))
            .map_or_else(|error| error.to_string(), |v| v.to_string())
    }

    /// The same inside an answer that carries bytes.
    pub fn copied_bytes() -> Vec<Copied> {
        vec![Copied]
    }

    #[derive(native_boundary::types::TS)]
    #[ts(type = "unknown")]
    pub struct Copied;

    impl serde::Serialize for Copied {
        fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
            serde_json::to_value(Bytes(vec![1]))
                .map_err(serde::ser::Error::custom)?
                .serialize(serializer)
        }
    }
}

/// Text search over one document.
#[calls::export(limit = 8)]
pub mod text_search {
    use std::{
        cell::Cell,
        sync::atomic::{AtomicU32, Ordering},
    };

    use native_boundary::calls::{Callback, Cancellation, Held, Stream};
    use tokio::sync::Notify;

    use super::{
        Anything, Dice, Group, Link, Page, Query, Row, RowChange, SearchError, Sheet, StoredSpot,
    };

    thread_local!(static RUNS: Cell<u32> = const { Cell::new(0) });

    /// Lines that contain the text.
    pub fn find_lines(query: Query, document: &str) -> Result<Page, SearchError> {
        if query.text.is_empty() {
            return Err(SearchError::EmptyQuery);
        }
        if let Some(limit @ 1000..) = query.limit {
            return Err(SearchError::TooMany { limit });
        }
        let lines = document
            .lines()
            .filter(|line| line.contains(&query.text))
            .take(query.limit.unwrap_or(10) as usize)
            .map(str::to_owned)
            .collect();
        Ok(Page { lines, query })
    }

    pub fn reverse(text: &str) -> String {
        text.chars().rev().collect()
    }

    /// Each byte xor the key.
    pub fn mask(key: u8, bytes: &[u8]) -> Vec<u8> {
        bytes.iter().map(|byte| byte ^ key).collect()
    }

    pub fn scale(values: &[f64], by: f64) -> Vec<f64> {
        values.iter().map(|value| value * by).collect()
    }

    pub fn dot(left: &[f64], right: Vec<f64>) -> f64 {
        left.iter().zip(right).map(|(a, b)| a * b).sum()
    }

    /// One plain argument between two arrays of different numbers.
    pub fn shift(low: Vec<i16>, by: i32, high: &[u32]) -> Vec<i32> {
        let high = high.iter().map(|value| i32::try_from(*value).unwrap_or(-1));
        low.into_iter()
            .map(i32::from)
            .chain(high)
            .map(|v| v + by)
            .collect()
    }

    pub async fn running_total(values: Vec<f32>) -> Vec<f32> {
        let mut total = 0.0;
        values
            .into_iter()
            .map(|value| {
                total += value;
                total
            })
            .collect()
    }

    /// Counts how often it ran on this thread, and pads the answer to `length` bytes.
    pub fn count_runs(length: usize) -> String {
        RUNS.set(RUNS.get() + 1);
        let runs = RUNS.get().to_string();
        "0".repeat(length.saturating_sub(runs.len())) + &runs
    }

    pub fn reset_runs() {
        RUNS.set(0);
    }

    pub fn checksum(bytes: &[u8]) -> u32 {
        bytes.iter().map(|byte| u32::from(*byte)).sum()
    }

    pub fn power_of_two(exponent: u32) -> u64 {
        // The client needs a real panic at 64 even when overflow checks are off.
        1_u64.checked_shl(exponent).expect("exponent exceeds u64")
    }

    /// A document that stays in Rust.
    pub struct Document {
        lines: Vec<String>,
        position: AtomicU32,
    }

    static OPEN: AtomicU32 = AtomicU32::new(0);

    impl Drop for Document {
        fn drop(&mut self) {
            OPEN.fetch_sub(1, Ordering::SeqCst);
        }
    }

    pub fn open_document(text: &str) -> Result<Document, SearchError> {
        if text.is_empty() {
            return Err(SearchError::EmptyQuery);
        }
        OPEN.fetch_add(1, Ordering::SeqCst);
        Ok(Document {
            lines: text.lines().map(str::to_owned).collect(),
            position: AtomicU32::new(0),
        })
    }

    pub fn open_documents() -> u32 {
        OPEN.load(Ordering::SeqCst)
    }

    pub fn line_count(document: &Document, other: Option<&Document>) -> usize {
        document.lines.len() + other.map_or(0, |other| other.lines.len())
    }

    impl Document {
        pub(super) fn text(&self) -> String {
            self.lines.join("\n")
        }

        /// The next line, or null after the last one.
        pub async fn next_line(&self) -> Option<String> {
            let position = self.position.fetch_add(1, Ordering::SeqCst);
            self.lines.get(position as usize).cloned()
        }

        pub fn keep_lines(&self, wanted: Callback<(String, u32), bool>) -> Vec<String> {
            let lines = self.lines.iter().zip(0..);
            lines
                .filter(|(line, index)| wanted.call(((*line).clone(), *index)).unwrap_or(false))
                .map(|(line, _)| line.clone())
                .collect()
        }

        pub fn append(&self, bytes: &[u8]) -> usize {
            bytes.len() + self.lines.len()
        }
    }

    /// Flat records with every kind of field.
    pub fn list_rows(count: u32, change: Option<RowChange>) -> Vec<Row> {
        let mut rows: Vec<_> = (0..count).map(Row::numbered).collect();
        if let (Some(change), Some(last)) = (change, rows.last_mut()) {
            last.change(change);
        }
        rows
    }

    /// The same rows as JSON text.
    pub fn list_rows_json(count: u32, change: Option<RowChange>) -> String {
        serde_json::to_string(&list_rows(count, change)).expect("rows are JSON")
    }

    /// Records in lists in records.
    pub fn list_groups(count: u32) -> Vec<Group> {
        (0..count).map(Group::numbered).collect()
    }

    pub fn list_groups_json(count: u32) -> String {
        serde_json::to_string(&list_groups(count)).expect("groups are JSON")
    }

    /// Values nobody picked by hand, the same for the same seed.
    // TypeScript refuses a parameter with the first name and drops one with the second.
    pub fn list_anything(arguments: u32, this: usize) -> Vec<Anything> {
        let mut dice = Dice(u64::from(arguments) + 0x9e37_79b9_7f4a_7c15);
        let kind = dice.kind(3);
        (0..this).map(|_| dice.value(&kind)).collect()
    }

    pub fn list_anything_json(seed: u32, count: usize) -> String {
        serde_json::to_string(&list_anything(seed, count)).expect("anything is JSON")
    }

    /// Every name the generated code uses for itself, for a function and for its arguments.
    pub fn request(
        request: &[u8],
        reply: &str,
        port: u32,
        owner: Option<u32>,
        id: Vec<u32>,
        value: f64,
        answer: bool,
    ) -> String {
        format!("{request:?} {reply} {port} {owner:?} {id:?} {value} {answer}")
    }

    pub async fn reply(
        request: &[u8],
        reply: &str,
        port: u32,
        result: Option<u32>,
        values: Vec<f64>,
        stream: Vec<u32>,
        cancellation: native_boundary::calls::Cancellation,
    ) -> String {
        let stopped = cancellation.is_requested();
        format!("{request:?} {reply} {port} {result:?} {values:?} {stream:?} {stopped}")
    }

    pub fn chain(length: usize) -> Option<Link> {
        (0..length).fold(None, |next, _| {
            Some(Link {
                next: next.map(Box::new),
            })
        })
    }

    /// One record with a list, large or small, or nothing.
    pub fn read_page(count: u32) -> Option<Sheet> {
        (count > 0).then(|| Sheet {
            total: count,
            rows: list_rows(count, None),
        })
    }

    /// JSON text Rust already has goes out as it is.
    pub fn stored_spots(count: usize) -> Vec<StoredSpot> {
        let text =
            || serde_json::value::RawValue::from_string(r#"{"x":1.50,"seen":true}"#.to_owned());
        (0..count)
            .map(|_| StoredSpot(text().expect("this is JSON")))
            .collect()
    }

    pub async fn list_rows_later(count: u32) -> Vec<Row> {
        list_rows(count, None)
    }

    pub fn list_words(count: u32) -> Result<Vec<Option<String>>, String> {
        let word = |index| (index % 3 != 0).then(|| format!("wörd😀{index}"));
        Ok((0..count).map(word).collect())
    }

    static MADE: AtomicU32 = AtomicU32::new(0);
    static STREAMS: AtomicU32 = AtomicU32::new(0);

    struct OpenStream;

    impl Drop for OpenStream {
        fn drop(&mut self) {
            STREAMS.fetch_sub(1, Ordering::SeqCst);
        }
    }

    /// The numbers below `end`. Panics at 1000.
    pub fn count_up(end: u32) -> Result<Stream<u32>, String> {
        if end == 0 {
            return Err("nothing to count".to_owned());
        }
        MADE.store(0, Ordering::SeqCst);
        STREAMS.fetch_add(1, Ordering::SeqCst);
        let open = OpenStream;
        Ok(Stream::from_iterator((0..end).inspect(move |number| {
            let _ = &open;
            MADE.fetch_add(1, Ordering::SeqCst);
            assert!(*number != 1000, "stopped on purpose");
        })))
    }

    /// The powers of two. JavaScript cannot hold the last ones.
    pub fn powers_of_two() -> Stream<u64> {
        Stream::from_iterator((0..64).map(|exponent| 1 << exponent))
    }

    /// How many numbers the last `count_up` made, and how many streams are open.
    pub fn counted() -> [u32; 2] {
        [&MADE, &STREAMS].map(|count| count.load(Ordering::SeqCst))
    }

    pub async fn stream_rows(count: u32) -> Stream<Row> {
        Stream::from_iterator((0..count).map(Row::numbered))
    }

    /// The third chunk is empty.
    pub fn read_chunks(count: u8) -> Stream<Vec<u8>> {
        Stream::from_iterator((0..count).map(|n| vec![n; if n == 2 { 0 } else { 20_000 }]))
    }

    // Each signal survives an early notification without waking a different reader.
    pub struct SilentRead {
        polled: Notify,
        released: Notify,
    }

    pub fn observe_read() -> SilentRead {
        SilentRead {
            polled: Notify::new(),
            released: Notify::new(),
        }
    }

    impl SilentRead {
        pub async fn polled(&self) {
            self.polled.notified().await;
        }

        pub async fn released(&self) {
            self.released.notified().await;
        }
    }

    pub fn stay_silent(read: Held<SilentRead>) -> Stream<u32> {
        struct Silent(Held<SilentRead>);
        impl Drop for Silent {
            fn drop(&mut self) {
                STREAMS.fetch_sub(1, Ordering::SeqCst);
                self.0.released.notify_one();
            }
        }
        impl futures_core::Stream for Silent {
            type Item = u32;
            fn poll_next(
                self: std::pin::Pin<&mut Self>,
                _: &mut std::task::Context<'_>,
            ) -> std::task::Poll<Option<u32>> {
                self.0.polled.notify_one();
                std::task::Poll::Pending
            }
        }
        STREAMS.fetch_add(1, Ordering::SeqCst);
        Stream::new(Silent(read))
    }

    /// Asks JavaScript about each number and adds up the answers.
    pub async fn sum_answers(numbers: Vec<u32>, ask: Callback<(u32,), u32>) -> Result<u32, String> {
        let mut sum = 0;
        for number in numbers {
            sum += ask
                .request((number,))
                .await
                .map_err(|error| error.to_string())?;
        }
        Ok(sum)
    }

    /// Cleans up when it is cancelled and hands over what it has.
    pub async fn read_until_stopped(
        text: String,
        cancellation: Cancellation,
        started: Callback<(u32,), ()>,
    ) -> Result<Document, String> {
        let document = open_document(&text).map_err(|_| "empty")?;
        let stop = cancellation.flag();
        started
            .request((1,))
            .await
            .map_err(|error| error.to_string())?;
        cancellation.requested().await;
        assert!(cancellation.is_requested());
        assert!(stop.load(std::sync::atomic::Ordering::Acquire));
        Ok(document)
    }

    pub async fn stop_after_start() -> u32 {
        panic!("stopped on purpose")
    }

    pub fn last_word(words: &[String], fallback: Option<String>) -> Option<String> {
        words.last().cloned().or(fallback)
    }
}
