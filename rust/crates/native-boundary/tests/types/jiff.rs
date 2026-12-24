#![cfg(feature = "jiff-impl")]
use jiff::{
    Span, Timestamp, ZonedDateTime,
    civil::{Date, DateTime, Time},
};
use native_boundary::types::{Config, TS};

#[derive(TS)]
#[ts(export, export_to = "jiff/")]
struct Jiff {
    date: Date,
    time: Time,
    date_time: DateTime,
    timestamp: Timestamp,
    span: Span,
}

#[test]
fn jiff() {
    let cfg = Config::from_env();
    assert_eq!(
        Jiff::decl(&cfg),
        "type Jiff = { date: string, time: string, date_time: string, timestamp: string, span: string, };"
    )
}
