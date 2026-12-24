#![allow(dead_code)]

use native_boundary::types::{Config, TS};
use serde::{Deserialize, Serialize};

#[derive(TS, Deserialize)]
#[serde(tag = "kind", content = "d")]
#[ts(export, export_to = "union_serde/")]
enum SimpleEnum {
    A,
    B,
}

#[derive(TS, Deserialize)]
#[serde(tag = "kind", content = "data")]
#[ts(export, export_to = "union_serde/")]
enum ComplexEnum {
    A,
    B { foo: String, bar: f64 },
    W(SimpleEnum),
    F { nested: SimpleEnum },
    T(i32, SimpleEnum),
}

#[derive(TS, Deserialize)]
#[serde(untagged)]
#[ts(export, export_to = "union_serde/")]
enum Untagged {
    Foo(String),
    Bar(i32),
    None,
}

#[test]
fn test_serde_enum() {
    let cfg = Config::from_env();
    assert_eq!(
        SimpleEnum::decl(&cfg),
        r#"type SimpleEnum = { "kind": "A" } | { "kind": "B" };"#
    );
    assert_eq!(
        ComplexEnum::decl(&cfg),
        r#"type ComplexEnum = { "kind": "A" } | { "kind": "B", "data": { foo: string, bar: number, } } | { "kind": "W", "data": SimpleEnum } | { "kind": "F", "data": { nested: SimpleEnum, } } | { "kind": "T", "data": [number, SimpleEnum] };"#
    );

    assert_eq!(
        Untagged::decl(&cfg),
        r#"type Untagged = string | number | null;"#
    )
}

#[derive(TS, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
enum Enum {
    FirstOption,
    SecondOption,
}

#[test]
fn test_rename_all() {
    let cfg = Config::from_env();
    assert_eq!(Enum::inline(&cfg), r#""firstOption" | "secondOption""#);
}
