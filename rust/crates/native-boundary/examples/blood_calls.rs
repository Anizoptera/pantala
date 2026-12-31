//! What a program written in Blood calls, in both designs of `docs/other-languages.md`: a generated
//! service behind one entry, and a C function per job. `scripts/check-blood.ts` links it into
//! `scripts/blood-program`.
#![allow(missing_docs)] // Names that explain themselves stay readable here.
#![allow(unsafe_code)] // C functions need it on both sides, and that is what this shows.
#![allow(clippy::missing_safety_doc)] // Blood declares and keeps what each address needs.

use std::{ffi::c_char, slice, sync::Mutex, thread};

use native_boundary::{calls, types::TS};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, TS)]
pub struct Wanted {
    words: Vec<String>,
    limit: Option<u32>,
}

#[derive(Serialize, TS)]
pub struct Found {
    text: String,
    count: u32,
}

#[derive(Serialize, TS)]
#[serde(tag = "kind")]
pub enum Problem {
    Nothing,
    TooMany { limit: u32 },
}

#[calls::export]
pub mod jobs {
    use native_boundary::calls::{Callback, Cancellation, Stream};

    use super::{Found, Problem, Wanted};

    pub fn shout(text: &str) -> String {
        assert!(text != "stop", "stopped on purpose");
        text.to_uppercase()
    }

    pub fn find(wanted: Wanted) -> Result<Found, Problem> {
        let count = wanted.words.len() as u32;
        match wanted.limit {
            _ if count == 0 => Err(Problem::Nothing),
            Some(limit) if count > limit => Err(Problem::TooMany { limit }),
            _ => Ok(Found {
                text: wanted.words.join(" "),
                count,
            }),
        }
    }

    pub struct Note(String);

    pub fn open_note(text: &str) -> Note {
        Note(text.to_owned())
    }

    impl Note {
        pub fn length(&self) -> usize {
            self.0.len()
        }
    }

    pub fn count_up(end: u32) -> Stream<u32> {
        Stream::from_iterator(0..end)
    }

    /// Asks about each number and adds up the answers.
    pub async fn add_up(numbers: Vec<u8>, ask: Callback<(u8,), u32>) -> Result<u32, String> {
        let mut sum = 0;
        for number in numbers {
            let answer = ask.request((number,)).await;
            sum += answer.map_err(|error| error.to_string())?;
        }
        Ok(sum)
    }

    static GIVEN_UP: tokio::sync::Notify = tokio::sync::Notify::const_new();

    pub fn give_up() {
        GIVEN_UP.notify_one();
    }

    /// Whether it was answered before somebody gave up. Then it ends while its question is open.
    pub async fn ask_until_given_up(ask: Callback<(), ()>) -> bool {
        let mut given_up = std::pin::pin!(GIVEN_UP.notified());
        let mut asked = std::pin::pin!(ask.request(()));
        std::future::poll_fn(|context| {
            if given_up.as_mut().poll(context).is_ready() {
                return std::task::Poll::Ready(false);
            }
            asked.as_mut().poll(context).map(|answer| answer.is_ok())
        })
        .await
    }

    /// Says that it started, because one cancelled before that gives no answer.
    pub async fn wait(started: Callback<(), ()>, stopped: Cancellation) -> bool {
        let heard = started.request(()).await.is_ok();
        stopped.requested().await;
        heard
    }
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Pair {
    x: f64,
    y: i32,
}

#[repr(C, u32)]
pub enum Verdict {
    Fine(u32),
    Bad(i64),
}

pub struct Thing {
    text: String,
}

/// An object inside a record.
#[repr(C)]
pub struct Labelled {
    thing: *mut Thing,
    weight: u32,
}

/// An object of the caller with several functions.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Shelf {
    context: u64,
    add: extern "C" fn(u64, u32) -> u32,
    length: extern "C" fn(u64) -> u32,
    free: extern "C" fn(u64),
}

static KEPT: Mutex<Option<Shelf>> = Mutex::new(None);

#[unsafe(no_mangle)]
pub unsafe extern "C" fn pl_sum(data: *const u8, length: usize) -> u64 {
    // SAFETY: Blood lends the list for the length of the call.
    let data = unsafe { slice::from_raw_parts(data, length) };
    data.iter().copied().map(u64::from).sum()
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn pl_text_length(text: *const c_char) -> u64 {
    // SAFETY: `CStr` of Blood ends in a zero byte.
    unsafe { std::ffi::CStr::from_ptr(text) }.count_bytes() as u64
}

#[unsafe(no_mangle)]
pub extern "C" fn pl_swap(pair: Pair) -> Pair {
    Pair {
        x: f64::from(pair.y),
        y: pair.x as i32,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn pl_verdict(bad: bool) -> Verdict {
    if bad {
        Verdict::Bad(-7)
    } else {
        Verdict::Fine(7)
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn pl_twice(value: u32, run: extern "C" fn(u32) -> u32) -> u32 {
    run(run(value))
}

#[unsafe(no_mangle)]
pub extern "C" fn pl_from_thread(value: u32, run: extern "C" fn(u32) -> u32) -> u32 {
    let thread = thread::spawn(move || run(value));
    thread.join().unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pl_panic() {
    panic!("stopped on purpose");
}

#[unsafe(no_mangle)]
pub extern "C" fn pl_open(length: u32) -> *mut Thing {
    let text = "x".repeat(length as usize);
    Box::into_raw(Box::new(Thing { text }))
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn pl_close(thing: *mut Thing) {
    // SAFETY: a linear struct of Blood holds the address from `pl_open` and gives it up here.
    drop(unsafe { Box::from_raw(thing) });
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn pl_total(things: *const *const Thing, count: usize) -> u64 {
    // SAFETY: Blood lends a list of open objects.
    let things = unsafe { slice::from_raw_parts(things, count) };
    things
        .iter()
        // SAFETY: as above.
        .map(|thing| unsafe { &**thing }.text.len() as u64)
        .sum()
}

#[unsafe(no_mangle)]
pub extern "C" fn pl_label(length: u32) -> Labelled {
    Labelled {
        thing: pl_open(length),
        weight: 3,
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn pl_weigh(labelled: *const Labelled) -> u64 {
    // SAFETY: Blood lends the record, and the object in it is open.
    let (labelled, thing) = unsafe { (&*labelled, &*(*labelled).thing) };
    thing.text.len() as u64 * u64::from(labelled.weight)
}

/// Borrows from the object.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn pl_text(thing: *const Thing) -> *const u8 {
    // SAFETY: the object is open.
    unsafe { &*thing }.text.as_ptr()
}

fn kept() -> std::sync::MutexGuard<'static, Option<Shelf>> {
    KEPT.lock().expect("no panic holds it")
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn pl_keep(shelf: *const Shelf) {
    // SAFETY: Blood lends the record. Its functions stay until `free` ran.
    *kept() = Some(unsafe { *shelf });
}

/// Uses what it kept, on a thread of its own.
#[unsafe(no_mangle)]
pub extern "C" fn pl_use_kept(value: u32) -> u32 {
    let shelf = kept().expect("nothing is kept");
    let used = move || (shelf.add)(shelf.context, value) + (shelf.length)(shelf.context);
    thread::spawn(used).join().unwrap_or(0)
}

#[unsafe(no_mangle)]
pub extern "C" fn pl_drop_kept() {
    let shelf = kept().take().expect("nothing is kept");
    (shelf.free)(shelf.context);
}
