#![allow(dead_code)]

use std::time::Instant;

use native_boundary::types::{Config, TS};
use serde::Serialize;

struct Unsupported<T>(T);
struct Unsupported2;

#[derive(TS)]
#[ts(export, export_to = "type_override/")]
struct Override {
    a: i32,
    #[ts(type = "0 | 1 | 2")]
    b: i32,
    #[ts(type = "string")]
    x: Instant,
    #[ts(type = "string")]
    y: Unsupported<Unsupported<Unsupported2>>,
    #[ts(type = "string | null")]
    z: Option<Unsupported2>,
}

#[test]
fn simple() {
    let cfg = Config::from_env();
    assert_eq!(
        Override::inline(&cfg),
        "{ a: number, b: 0 | 1 | 2, x: string, y: string, z: string | null, }"
    )
}

#[derive(TS)]
#[ts(export, export_to = "type_override/")]
struct New1(#[ts(type = "string")] Unsupported2);

#[derive(TS)]
#[ts(export, export_to = "type_override/")]
struct New2(#[ts(type = "string | null")] Unsupported<Unsupported2>);

#[test]
fn newtype() {
    let cfg = Config::from_env();
    assert_eq!(New1::inline(&cfg), r#"string"#);
    assert_eq!(New2::inline(&cfg), r#"string | null"#);
}

#[derive(Serialize)]
struct S;

#[derive(TS, Serialize)]
#[serde(tag = "t")]
#[ts(export, export_to = "type_override/")]
enum Internal {
    Newtype(#[ts(type = "unknown")] S),
}

#[derive(TS, Serialize)]
#[serde(tag = "t", content = "c")]
#[ts(export, export_to = "type_override/")]
enum Adjacent {
    Newtype(#[ts(type = "unknown")] S),
}

#[test]
fn enum_newtype_representations() {
    // regression test for https://github.com/Aleph-Alpha/ts-rs/issues/126
    let cfg = Config::from_env();
    assert_eq!(Internal::inline(&cfg), r#"{ "t": "Newtype" } & unknown"#);
    assert_eq!(
        Adjacent::inline(&cfg),
        r#"{ "t": "Newtype", "c": unknown }"#
    );
}
