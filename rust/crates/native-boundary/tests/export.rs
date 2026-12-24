//! What lands on disk when Rust types are exported.
#![allow(missing_docs, dead_code)]

use std::{fs, path::PathBuf};

use native_boundary::types::{Config, ExportError, TS, WireValues};
use serde::Serialize;

/// A fresh output folder per test, because the exporter remembers files by path.
fn output(test: &str) -> (Config, PathBuf) {
    let dir = Config::from_env().out_dir().join("export").join(test);
    let _ = fs::remove_dir_all(&dir);
    (Config::new().with_out_dir(&dir), dir)
}

mod left {
    #[derive(native_boundary::types::TS)]
    #[ts(export_to = "left.ts")]
    pub struct Status {
        pub left: bool,
    }
}

mod right {
    #[derive(native_boundary::types::TS)]
    #[ts(export_to = "right.ts")]
    pub struct Status {
        pub right: bool,
    }

    #[derive(native_boundary::types::TS)]
    #[ts(export_to = "right.ts", rename = "Status")]
    pub struct Impostor {
        pub impostor: bool,
    }
}

#[derive(TS)]
#[ts(export_to = "both.ts")]
struct Both {
    left: left::Status,
    right: Option<right::Status>,
}

#[test]
fn same_named_types_from_two_files_stay_distinct() {
    let (cfg, dir) = output("same_named");
    Both::export_all(&cfg).unwrap();
    let text = fs::read_to_string(dir.join("both.ts")).unwrap();
    assert!(
        text.contains("import type { Status } from \"./left\";"),
        "{text}"
    );
    assert!(
        text.contains("import type { Status as Status2 } from \"./right\";"),
        "{text}"
    );
    let fields = text.split_once("export type Both").unwrap().1;
    let (left, right) = (
        fields.find("left: Status").unwrap(),
        fields.find("right: Status2").unwrap(),
    );
    assert!(left < right, "{text}");
}

#[test]
fn a_name_claimed_twice_in_one_file_is_refused_and_the_file_survives() {
    let (cfg, dir) = output("claimed_twice");
    right::Status::export(&cfg).unwrap();
    let before = fs::read_to_string(dir.join("right.ts")).unwrap();
    let refused = right::Impostor::export(&cfg);
    assert!(
        matches!(&refused, Err(ExportError::NameTaken { name, .. }) if name == "Status"),
        "{refused:?}"
    );
    assert_eq!(fs::read_to_string(dir.join("right.ts")).unwrap(), before);
}

#[derive(TS)]
#[ts(export_to = "clash.ts")]
struct Clash {
    ours: left::Status,
    theirs: right::Status,
    impostor: right::Impostor,
}

#[test]
fn a_tree_that_cannot_be_exported_writes_nothing() {
    let (cfg, dir) = output("nothing_written");
    assert!(Clash::export_all(&cfg).is_err());
    assert!(
        !dir.exists(),
        "part of a refused tree reached {}",
        dir.display()
    );
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, TS, WireValues)]
#[serde(rename_all = "kebab-case")]
#[ts(export_to = "carrier.ts")]
enum Carrier {
    PlanMd,
    #[serde(rename = "a \"quoted\" name", alias = "old-name")]
    Quoted,
    TodoJson,
}

#[test]
fn a_value_list_carries_every_spelling_rust_writes_in_order() {
    assert_eq!(
        Carrier::ALL,
        [Carrier::PlanMd, Carrier::Quoted, Carrier::TodoJson]
    );
    let (cfg, dir) = output("values");
    Carrier::export(&cfg).unwrap();
    Carrier::export_values(&cfg).unwrap();
    let text = fs::read_to_string(dir.join("CarrierValues.ts")).unwrap();
    // The formatter picks the quotes that need no escape.
    let text = text.replace("'a \"quoted\" name'", "\"a \\\"quoted\\\" name\"");
    let mut rest = text.as_str();
    // An alias is read by Rust but never written, so it does not belong in the list.
    assert!(!text.contains("old-name"), "{text}");
    for spelling in ["\"plan-md\"", "\"a \\\"quoted\\\" name\"", "\"todo-json\""] {
        rest = rest
            .split_once(spelling)
            .unwrap_or_else(|| panic!("{spelling} missing or late: {text}"))
            .1;
    }
}

#[derive(WireValues)]
enum Written {
    First,
    Second,
}

impl Serialize for Written {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str("same")
    }
}

#[derive(WireValues)]
enum Numbered {
    One,
}

impl Serialize for Numbered {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u8(1)
    }
}

#[derive(Serialize, TS, WireValues)]
enum Disagrees {
    #[ts(rename = "typescript-says-this")]
    Variant,
}

#[test]
fn a_list_that_would_be_wrong_is_refused() {
    let twins = Written::wire_values().unwrap_err().to_string();
    assert!(
        twins.contains("Second and First both write \"same\""),
        "{twins}"
    );
    let number = Numbered::wire_values().unwrap_err().to_string();
    assert!(
        number.contains("Numbered::One writes a number, not a string"),
        "{number}"
    );
    let (cfg, dir) = output("disagrees");
    let disagrees = Disagrees::export_values(&cfg).unwrap_err().to_string();
    assert!(
        disagrees.contains("typescript-says-this") && disagrees.contains("Variant"),
        "{disagrees}"
    );
    assert!(!dir.exists());
}
