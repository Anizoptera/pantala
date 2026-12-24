#![allow(dead_code, unused_imports)]

use std::error::Error;

use native_boundary::types::{Config, TS};
use serde::Serialize;

struct Unsupported;

#[derive(TS)]
#[ts(export, export_to = "skip/")]
struct Skip {
    a: i32,
    b: i32,
    #[ts(skip)]
    c: String,
    #[ts(skip)]
    d: Box<dyn Error>,
}

#[test]
fn simple() {
    let cfg = Config::from_env();
    assert_eq!(Skip::inline(&cfg), "{ a: number, b: number, }");
}

#[derive(TS, Serialize)]
#[ts(export, export_to = "skip/")]
enum Externally {
    A(#[serde(skip)] Unsupported),
    B(#[serde(skip)] Unsupported, i32),
    C {
        #[serde(skip)]
        x: Unsupported,
    },
    D {
        #[serde(skip)]
        x: Unsupported,
        y: i32,
    },
}

#[test]
fn externally_tagged() {
    // TODO: variant C should probably not generate `{}`
    let cfg = Config::from_env();
    assert_eq!(
        Externally::decl(&cfg),
        r#"type Externally = "A" | { "B": [number] } | { "C": {  } } | { "D": { y: number, } };"#
    );
}

#[derive(TS, Serialize)]
#[serde(tag = "t")]
#[ts(export, export_to = "skip/")]
enum Internally {
    A(#[serde(skip)] Unsupported),
    B {
        #[serde(skip)]
        x: Unsupported,
    },
    C {
        #[serde(skip)]
        x: Unsupported,
        y: i32,
    },
}

#[test]
fn internally_tagged() {
    let cfg = Config::from_env();
    assert_eq!(
        Internally::decl(&cfg),
        r#"type Internally = { "t": "A" } | { "t": "B", } | { "t": "C", y: number, };"#
    );
}

#[derive(TS, Serialize)]
#[serde(tag = "t", content = "c")]
#[ts(export, export_to = "skip/")]
enum Adjacently {
    A(#[serde(skip)] Unsupported),
    B(#[serde(skip)] Unsupported, i32),
    C {
        #[serde(skip)]
        x: Unsupported,
    },
    D {
        #[serde(skip)]
        x: Unsupported,
        y: i32,
    },
}

#[test]
fn adjacently_tagged() {
    // TODO: variant C should probably not generate `{ .., "c": { } }`
    let cfg = Config::from_env();
    assert_eq!(
        Adjacently::decl(&cfg),
        r#"type Adjacently = { "t": "A" } | { "t": "B", "c": [number] } | { "t": "C", "c": {  } } | { "t": "D", "c": { y: number, } };"#
    );
}
