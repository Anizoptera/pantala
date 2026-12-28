#![allow(dead_code)]

use native_boundary::types::{Config, TS};

#[derive(TS)]
#[ts(export, export_to = "union_rename/")]
#[ts(rename_all = "lowercase", rename = format!("Simple{}", "Enum"))]
enum RenamedEnum {
    #[ts(rename = "ASDF")]
    A,
    #[ts(rename = &"BB")]
    B,
    #[ts(rename = "C".repeat(2))]
    C,
}

#[test]
fn test_simple_enum() {
    let cfg = Config::from_env();
    assert_eq!(
        RenamedEnum::decl(&cfg),
        r#"type SimpleEnum = "ASDF" | "BB" | "CC";"#
    )
}
