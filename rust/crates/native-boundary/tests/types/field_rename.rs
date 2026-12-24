#![allow(dead_code)]

use native_boundary::types::{Config, TS};

#[derive(TS, serde::Serialize, serde::Deserialize)]
struct Rename {
    #[serde(rename = "c", skip_serializing_if = "String::is_empty")]
    a: String,
    #[ts(rename = "bb")]
    b: i32,
}

#[test]
fn test() {
    let cfg = Config::from_env();
    assert_eq!(Rename::inline(&cfg), "{ c: string, bb: number, }");
}

#[test]
fn empty_field_name() {
    #[derive(TS, serde::Serialize)]
    struct EmptyKey {
        #[serde(rename = "")]
        value: i32,
    }

    assert_eq!(
        serde_json::to_string(&EmptyKey { value: 42 }).unwrap(),
        r#"{"":42}"#
    );
    assert_eq!(
        EmptyKey::decl(&Config::from_env()),
        r#"type EmptyKey = { "": number, };"#
    );
}
