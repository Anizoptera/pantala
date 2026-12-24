//! What one function usually answers.

use std::sync::atomic::{AtomicU8, Ordering};

use super::columns::NoColumns;

/// Picks the encoding of the next answer from the last ones. The size of a value is unknown before
/// it was written, and writing it twice to compare would cost more than it saves. Both encodings
/// give the same values, so a wrong guess only costs time.
#[doc(hidden)]
pub struct Habit {
    /// Where small answers lead back to.
    rest: u8,
    now: AtomicU8,
}

/// Try columns. Any number between this and `UNTIL_LARGE` counts the calls until the next try.
const COLUMNS: u8 = 0;
/// JSON until an answer is large.
const UNTIL_LARGE: u8 = u8::MAX;
/// Answers without columns can change. One try in this many calls hardly costs anything.
const PAUSE: u8 = 64;
/// Bytes from which columns usually win.
const LARGE: usize = 2048;

impl Habit {
    /// A list knows its length before it is written.
    pub const fn of_lists() -> Self {
        Self::new(COLUMNS)
    }

    /// Most other answers are small.
    pub const fn of_values() -> Self {
        Self::new(UNTIL_LARGE)
    }

    const fn new(rest: u8) -> Self {
        Self {
            rest,
            now: AtomicU8::new(rest),
        }
    }

    pub(super) fn tries_columns(&self) -> bool {
        self.now.load(Ordering::Relaxed) == COLUMNS
    }

    pub(super) fn sent_columns(&self, bytes: usize) {
        if bytes < LARGE {
            self.expect(self.rest);
        }
    }

    /// `no` tells why columns were impossible, if they were tried.
    pub(super) fn sent_json(&self, bytes: usize, no: Option<NoColumns>) {
        let next = match (self.now.load(Ordering::Relaxed), no) {
            _ if bytes < LARGE => self.rest,
            (_, Some(NoColumns::ForValue)) => PAUSE,
            (_, Some(NoColumns::ForShortList)) | (UNTIL_LARGE, None) => COLUMNS,
            (left, None) => left.saturating_sub(1),
        };
        self.expect(next);
    }

    /// Threads that call the same function share this, so write only what changes.
    fn expect(&self, next: u8) {
        if self.now.load(Ordering::Relaxed) != next {
            self.now.store(next, Ordering::Relaxed);
        }
    }
}
