#![allow(dead_code)]

use native_boundary::types::{Config, TS};
use serde::Serialize;

#[derive(TS, Serialize)]
#[ts(export, export_to = "enum_flattening/externally_tagged/")]
struct FooExternally {
    qux: i32,
    #[serde(flatten)]
    baz: BarExternally,
    biz: Option<String>,
}

#[derive(TS, Serialize)]
#[ts(export, export_to = "enum_flattening/externally_tagged/")]
enum BarExternally {
    Baz { a: i32, a2: String },
    Biz { b: bool },
    Buz { c: String, d: Option<i32> },
}

#[derive(TS, Serialize)]
#[ts(export, export_to = "enum_flattening/externally_tagged/")]
struct NestedExternally {
    #[serde(flatten)]
    a: FooExternally,
    u: u32,
}

#[test]
fn externally_tagged() {
    let cfg = Config::from_env();
    assert_eq!(
        FooExternally::inline(&cfg),
        r#"{ qux: number, biz: string | null, } & ({ "Baz": { a: number, a2: string, } } | { "Biz": { b: boolean, } } | { "Buz": { c: string, d: number | null, } })"#
    );
    assert_eq!(
        NestedExternally::inline(&cfg),
        r#"{ u: number, qux: number, biz: string | null, } & ({ "Baz": { a: number, a2: string, } } | { "Biz": { b: boolean, } } | { "Buz": { c: string, d: number | null, } })"#
    );
}

#[derive(TS)]
#[ts(export, export_to = "enum_flattening/adjacently_tagged/")]
#[derive(Serialize)]
struct FooAdjecently {
    one: i32,
    #[serde(flatten)]
    baz: BarAdjecently,
    qux: Option<String>,
}

#[derive(TS)]
#[ts(export, export_to = "enum_flattening/adjacently_tagged/")]
#[derive(Serialize)]
#[serde(tag = "type", content = "stuff")]
enum BarAdjecently {
    Baz {
        a: i32,
        a2: String,
    },
    Biz {
        b: bool,
    },

    #[serde(untagged)]
    Buz {
        c: String,
        d: Option<i32>,
    },
}

#[derive(TS, Serialize)]
struct NestedAdjecently {
    #[serde(flatten)]
    a: FooAdjecently,
    u: u32,
}

#[test]
fn adjacently_tagged() {
    let cfg = Config::from_env();
    assert_eq!(
        FooAdjecently::inline(&cfg),
        r#"{ one: number, qux: string | null, } & ({ "type": "Baz", "stuff": { a: number, a2: string, } } | { "type": "Biz", "stuff": { b: boolean, } } | { c: string, d: number | null, })"#
    );
    assert_eq!(
        NestedAdjecently::inline(&cfg),
        r#"{ u: number, one: number, qux: string | null, } & ({ "type": "Baz", "stuff": { a: number, a2: string, } } | { "type": "Biz", "stuff": { b: boolean, } } | { c: string, d: number | null, })"#
    );
}

#[derive(TS)]
#[ts(export, export_to = "enum_flattening/internally_tagged/")]
#[derive(Serialize)]
struct FooInternally {
    qux: Option<String>,

    #[serde(flatten)]
    baz: BarInternally,
}

#[derive(TS)]
#[ts(export, export_to = "enum_flattening/internally_tagged/")]
#[derive(Serialize)]
#[serde(tag = "type")]
enum BarInternally {
    Baz { a: i32, a2: String },
    Biz { b: bool },
    Buz { c: String, d: Option<i32> },
}

#[derive(TS, Serialize)]
struct NestedInternally {
    #[serde(flatten)]
    a: FooInternally,
    u: u32,
}

#[test]
fn internally_tagged() {
    let cfg = Config::from_env();
    assert_eq!(
        FooInternally::inline(&cfg),
        r#"{ qux: string | null, } & ({ "type": "Baz", a: number, a2: string, } | { "type": "Biz", b: boolean, } | { "type": "Buz", c: string, d: number | null, })"#
    );
    assert_eq!(
        NestedInternally::inline(&cfg),
        r#"{ u: number, qux: string | null, } & ({ "type": "Baz", a: number, a2: string, } | { "type": "Biz", b: boolean, } | { "type": "Buz", c: string, d: number | null, })"#
    );
}

#[derive(TS)]
#[ts(export, export_to = "enum_flattening/untagged/")]
#[derive(Serialize)]
struct FooUntagged {
    one: u32,
    #[serde(flatten)]
    baz: BarUntagged,
}

#[derive(TS, Serialize)]
struct NestedUntagged {
    #[serde(flatten)]
    a: FooUntagged,
    u: u32,
}

#[derive(TS)]
#[ts(export, export_to = "enum_flattening/untagged/")]
#[derive(Serialize)]
#[serde(untagged)]
enum BarUntagged {
    Baz { a: i32, a2: String },
    Biz { b: bool },
    Buz { c: String },
}

#[test]
fn untagged() {
    let cfg = Config::from_env();
    assert_eq!(
        FooUntagged::inline(&cfg),
        r#"{ one: number, } & ({ a: number, a2: string, } | { b: boolean, } | { c: string, })"#
    );
    assert_eq!(
        NestedUntagged::inline(&cfg),
        r#"{ u: number, one: number, } & ({ a: number, a2: string, } | { b: boolean, } | { c: string, })"#
    );
}
