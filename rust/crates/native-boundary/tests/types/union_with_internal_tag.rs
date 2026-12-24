#![allow(dead_code, clippy::disallowed_names)]

use native_boundary::types::{Config, TS};
use serde::Serialize;

#[derive(TS, Serialize)]
#[serde(tag = "type")]
#[ts(export, export_to = "union_with_internal_tag/")]
enum EnumWithInternalTag {
    A { foo: String },
    B { bar: i32 },
}

#[derive(TS, Serialize)]
#[ts(export, export_to = "union_with_internal_tag/")]
struct InnerA {
    foo: String,
}

#[derive(TS, Serialize)]
#[ts(export, export_to = "union_with_internal_tag/")]
struct InnerB {
    bar: i32,
}

#[derive(TS, Serialize)]
#[serde(tag = "type")]
#[ts(export, export_to = "union_with_internal_tag/")]
enum EnumWithInternalTag2 {
    A(InnerA),
    B(InnerB),
}

#[test]
fn test_enums_with_internal_tags() {
    let cfg = Config::from_env();
    assert_eq!(
        EnumWithInternalTag::decl(&cfg),
        r#"type EnumWithInternalTag = { "type": "A", foo: string, } | { "type": "B", bar: number, };"#
    );

    assert_eq!(
        EnumWithInternalTag2::decl(&cfg),
        r#"type EnumWithInternalTag2 = { "type": "A" } & InnerA | { "type": "B" } & InnerB;"#
    );
}
