#![allow(dead_code)]

use native_boundary::types::{Config, TS};
use serde::Serialize;

#[derive(TS, Serialize)]
#[serde(tag = "type")]
struct TaggedType {
    a: i32,
    b: i32,
}

#[derive(TS, Serialize)]
#[serde(tag = "type")]
struct EmptyTaggedType {}

#[test]
fn test() {
    let cfg = Config::from_env();
    assert_eq!(
        TaggedType::inline(&cfg),
        "{ \"type\": \"TaggedType\", a: number, b: number, }"
    );

    assert_eq!(
        EmptyTaggedType::inline(&cfg),
        r#"{ "type": "EmptyTaggedType", }"#
    );
}
