#![allow(dead_code)]

use native_boundary::types::{Config, TS};
use serde::Deserialize;

#[derive(TS, Deserialize)]
#[serde(untagged)]
#[ts(export, export_to = "union_named_serde/")]
enum TestUntagged {
    A,   // serde_json -> `null`
    B(), // serde_json -> `[]`
    C {
        #[serde(skip)]
        val: i32,
    }, // serde_json -> `{}`
}

#[derive(TS, Deserialize)]
#[ts(export, export_to = "union_named_serde/")]
enum TestExternally {
    A,   // serde_json -> `"A"`
    B(), // serde_json -> `{"B":[]}`
    C {
        #[serde(skip)]
        val: i32,
    }, // serde_json -> `{"C":{}}`
}

#[derive(TS, Deserialize)]
#[serde(tag = "type", content = "content")]
#[ts(export, export_to = "union_named_serde/")]
enum TestAdjacently {
    A,   // serde_json -> `{"type":"A"}`
    B(), // serde_json -> `{"type":"B","content":[]}`
    C {
        #[serde(skip)]
        val: i32,
    }, // serde_json -> `{"type":"C","content":{}}`
}

#[derive(TS, Deserialize)]
#[serde(tag = "type")]
#[ts(export, export_to = "union_named_serde/")]
enum TestInternally {
    A, // serde_json -> `{"type":"A"}`
    B, // serde_json -> `{"type":"B"}`
    C {
        #[serde(skip)]
        val: i32,
    }, // serde_json -> `{"type":"C"}`
}

#[test]
fn test() {
    let cfg = Config::from_env();
    assert_eq!(
        TestUntagged::decl(&cfg),
        r#"type TestUntagged = null | never[] | {  };"#
    );

    assert_eq!(
        TestExternally::decl(&cfg),
        r#"type TestExternally = "A" | { "B": never[] } | { "C": {  } };"#
    );

    assert_eq!(
        TestAdjacently::decl(&cfg),
        r#"type TestAdjacently = { "type": "A" } | { "type": "B", "content": never[] } | { "type": "C", "content": {  } };"#
    );

    assert_eq!(
        TestInternally::decl(&cfg),
        r#"type TestInternally = { "type": "A" } | { "type": "B" } | { "type": "C", };"#
    );
}
