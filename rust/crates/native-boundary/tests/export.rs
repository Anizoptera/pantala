//! What lands on disk when Rust types are exported.
#![allow(missing_docs, dead_code)]

use std::{fs, path::PathBuf};

use native_boundary::types::{Config, Direction, ExportError, TS, WireValues};
use serde::{Deserialize, Deserializer, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};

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

#[test]
fn a_file_that_cannot_be_replaced_leaves_every_file_as_it_was() {
    let (cfg, dir) = output("unwritable");
    // The last file of the tree cannot be staged.
    fs::create_dir_all(dir.join("right.ts")).unwrap();
    fs::write(dir.join("both.ts"), "old").unwrap();
    assert!(Both::export_all(&cfg).is_err());
    assert_eq!(fs::read_to_string(dir.join("both.ts")).unwrap(), "old");
    let mut left: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    left.sort();
    assert_eq!(left, ["both.ts", "right.ts"]);
    // The check that compiles this folder expects only files.
    fs::remove_dir_all(dir).unwrap();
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

fn null_as_zero<'de, D: Deserializer<'de>>(reader: D) -> Result<u32, D::Error> {
    Ok(Option::deserialize(reader)?.unwrap_or_default())
}

#[derive(Clone, Serialize, Deserialize, TS)]
#[ts(export_to = "command.ts")]
struct Range {
    start: u32,
    end: Option<u32>,
}

/// Each field crosses differently in at least one direction.
#[derive(Clone, Serialize, Deserialize, TS)]
#[serde(rename_all(serialize = "snake_case", deserialize = "camelCase"))]
#[ts(export_to = "command.ts")]
struct Command {
    #[serde(rename(serialize = "id", deserialize = "commandId"))]
    command: u32,
    max_rows: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    note_text: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    ranges: Vec<Range>,
    #[serde(default)]
    dry_run: bool,
    plain: u32,
    #[serde(deserialize_with = "null_as_zero")]
    #[ts(type(serialize = "number", deserialize = "number | null"))]
    lenient: u32,
    #[serde(default, skip_serializing)]
    secret: u32,
    #[serde(skip_deserializing)]
    elapsed: u32,
}

#[derive(Clone, Default, Serialize, Deserialize, TS)]
#[serde(default)]
#[ts(export_to = "settings.ts")]
struct Settings {
    width: u32,
    height: u32,
}

#[derive(Clone, Serialize, Deserialize, TS)]
#[serde(transparent)]
#[ts(export_to = "settings.ts")]
struct Wrapped {
    inner: Settings,
}

#[derive(Clone, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all(serialize = "lowercase", deserialize = "UPPERCASE")
)]
#[ts(export_to = "event.ts", rename = "SessionEvent")]
enum Event {
    Moved {
        #[serde(skip_serializing_if = "Option::is_none")]
        from: Option<u32>,
        to: u32,
    },
    #[serde(skip_deserializing)]
    Closed,
    #[serde(skip_serializing)]
    Reopen(Settings),
}

#[derive(Clone, Serialize, Deserialize, TS)]
#[serde(tag = "kind")]
#[ts(export_to = "event.ts", rename = "TaggedForTypeScript")]
struct Tagged {
    at: (u32, Option<u32>),
}

/// Export `T` both ways, then let the TypeScript compiler compare the declarations with what serde
/// did to real values. `check-exports.ts` compiles every file written here.
fn compare_with_serde<T: TS + Clone + Serialize + DeserializeOwned + 'static>(
    dir: &std::path::Path,
    written: &[T],
    offered: &[Value],
) {
    let name = T::ident(&Config::new());
    let file = T::output_path().unwrap();
    let file = file.file_stem().unwrap().to_str().unwrap();
    for (folder, direction) in [("into", Direction::IntoRust), ("from", Direction::FromRust)] {
        T::export_all(
            &Config::new()
                .with_out_dir(dir.join(folder))
                .with_direction(direction),
        )
        .unwrap();
    }
    let mut from = format!(
        "import type {{ {name} }} from \"./from/{file}\";\nexport const written: {name}[] = [];\n"
    );
    for value in written {
        from += &format!("written.push({});\n", serde_json::to_string(value).unwrap());
    }
    let mut into = format!(
        "import type {{ {name} }} from \"./into/{file}\";\nexport const read: {name}[] = [];\n"
    );
    let mut accepted = 0;
    for value in offered {
        if serde_json::from_value::<T>(value.clone()).is_ok() {
            accepted += 1;
        } else {
            into += "// @ts-expect-error Rust rejects this value.\n";
        }
        into += &format!("read.push({value});\n");
    }
    // Both outcomes must occur, or one side of the comparison is empty.
    assert!(
        accepted > 0 && accepted < offered.len(),
        "{name}: {accepted}"
    );
    fs::write(dir.join(format!("{name}.from.ts")), from).unwrap();
    fs::write(dir.join(format!("{name}.into.ts")), into).unwrap();
}

#[test]
fn each_direction_declares_what_serde_does() {
    let (_, dir) = output("directions");
    let command = Command {
        command: 1,
        max_rows: None,
        note_text: None,
        ranges: vec![],
        dry_run: false,
        plain: 2,
        lenient: 3,
        secret: 4,
        elapsed: 5,
    };
    let full = Command {
        max_rows: Some(6),
        note_text: Some("n".into()),
        ranges: vec![Range {
            start: 1,
            end: None,
        }],
        ..command.clone()
    };
    let least = json!({ "commandId": 1, "plain": 2, "lenient": null });
    let with = |key: &str, value: Value| {
        let mut object = least.clone();
        object[key] = value;
        object
    };
    let without = |key: &str| {
        let mut object = least.clone();
        object.as_object_mut().unwrap().remove(key);
        object
    };
    compare_with_serde(
        &dir,
        &[command, full],
        &[
            least.clone(),
            without("commandId"),
            without("plain"),
            without("lenient"),
            with("plain", Value::Null),
            with("lenient", json!(1)),
            with("maxRows", Value::Null),
            with("maxRows", json!(1)),
            with("maxRows", json!("1")),
            with("noteText", Value::Null),
            with("ranges", json!([{ "start": 1 }])),
            with("ranges", json!([{ "end": 1 }])),
            with("ranges", Value::Null),
            with("dryRun", json!(true)),
            with("dryRun", Value::Null),
            with("secret", json!(1)),
        ],
    );
    let settings = Settings {
        width: 1,
        height: 2,
    };
    let offered = [json!({}), json!({ "width": 1 }), json!({ "width": null })];
    compare_with_serde(&dir, std::slice::from_ref(&settings), &offered);
    compare_with_serde(
        &dir,
        &[Wrapped { inner: settings }],
        &[json!({ "height": 1 }), json!({ "height": null })],
    );
    compare_with_serde(
        &dir,
        &[
            Event::Moved { from: None, to: 1 },
            Event::Moved {
                from: Some(1),
                to: 1,
            },
            Event::Closed,
        ],
        &[
            json!({ "kind": "MOVED", "to": 1 }),
            json!({ "kind": "MOVED", "to": 1, "from": null }),
            json!({ "kind": "moved", "to": 1 }),
            json!({ "kind": "MOVED" }),
            json!({ "kind": "CLOSED" }),
            json!({ "kind": "REOPEN", "width": 1 }),
        ],
    );
    compare_with_serde(
        &dir,
        &[Tagged { at: (1, None) }],
        &[
            json!({ "kind": "Tagged", "at": [1, null] }),
            json!({ "kind": "Tagged", "at": [1] }),
        ],
    );
}

#[derive(Serialize, Deserialize, TS)]
#[ts(export_to = "hidden.ts")]
struct Hidden {
    #[serde(rename = "row-limit", deserialize_with = "null_as_zero")]
    row_limit: u32,
}

#[derive(TS)]
#[ts(export_to = "outer.ts")]
struct HoldsHidden {
    hidden: Vec<Hidden>,
}

#[test]
fn a_shape_the_derive_cannot_see_is_refused_only_where_it_is_hidden() {
    let (cfg, dir) = output("hidden");
    let refused = HoldsHidden::export_all(&cfg.clone().with_direction(Direction::IntoRust))
        .unwrap_err()
        .to_string();
    for part in [
        "Hidden",
        "`row_limit`",
        "deserialize_with",
        "type(deserialize",
    ] {
        assert!(refused.contains(part), "{part} missing: {refused}");
    }
    assert!(!dir.exists());
    HoldsHidden::export_all(&cfg.with_direction(Direction::FromRust)).unwrap();
    // An attribute the legacy declaration cannot use must not hide the rename beside it.
    assert_eq!(Hidden::inline(&Config::new()), "{ \"row-limit\": number, }");
}

#[derive(TS)]
#[ts(rename = "yield")]
struct Reserved {
    left: bool,
}

#[derive(TS)]
#[ts(export_to = "outdated.ts")]
#[allow(deprecated)]
struct Outdated {
    #[deprecated(since = "2.0.0", note = "use `right`")]
    left: bool,
}

#[test]
fn editors_learn_what_is_deprecated() {
    let (cfg, dir) = output("deprecated");
    Outdated::export(&cfg).unwrap();
    let text = fs::read_to_string(dir.join("outdated.ts")).unwrap();
    assert!(text.contains("@deprecated use `right`"), "{text}");
}

#[test]
fn a_word_of_the_language_names_no_type() {
    let (cfg, dir) = output("keyword");
    let refused = Reserved::export(&cfg).unwrap_err().to_string();
    assert!(refused.contains("`yield`"), "{refused}");
    assert!(!dir.exists());
}

#[cfg(feature = "calls")]
#[test]
fn a_module_and_its_object_cannot_share_a_type() {
    let (cfg, dir) = output("twice");
    let refused = native_boundary::calls::Service {
        name: "reader",
        type_name: "Reader",
        docs: &[],
        symbol: "nb_reader_0",
        java: "s0",
        types: 0.0,
        stateless: false,
        limit: None,
        classes: vec!["Reader"],
        methods: vec![],
        reads: vec![],
    }
    .export(&cfg);
    assert!(refused.unwrap_err().to_string().contains("`Reader`"));
    assert!(!dir.exists());
}
