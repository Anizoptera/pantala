#![allow(deprecated, dead_code)]
#![cfg(feature = "chrono-impl")]

use chrono::{Date, FixedOffset, Local, Utc};
use native_boundary::types::{Config, TS};

// Chrono has no Serde for its old `Date`, so the crate `sent-values` cannot send one.
#[derive(TS)]
#[ts(export, export_to = "chrono/")]
struct Chrono {
    date: (Date<Utc>, Date<Local>, Date<FixedOffset>),
}

#[test]
fn chrono() {
    let cfg = Config::from_env();
    assert_eq!(
        Chrono::decl(&cfg),
        "type Chrono = { date: [string, string, string], };"
    );
}
