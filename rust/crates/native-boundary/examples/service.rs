//! A service that uses every way a value can cross. `scripts/service-client.mts` calls it from each
//! host, natively and as WebAssembly.
#![allow(missing_docs)] // Names that explain themselves stay readable here.

use native_boundary::{calls, types::TS};
use serde::{Deserialize, Serialize};

/// What to look for.
#[derive(Serialize, Deserialize, TS)]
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

/// Text search over one document.
#[calls::export]
pub mod text_search {
    use std::cell::Cell;

    use super::{Page, Query, SearchError};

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
        1 << exponent
    }

    pub fn last_word(words: &[String], fallback: Option<String>) -> Option<String> {
        words.last().cloned().or(fallback)
    }
}
