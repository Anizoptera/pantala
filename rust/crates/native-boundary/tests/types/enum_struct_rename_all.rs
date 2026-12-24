use native_boundary::types::{Config, TS};
use serde::Serialize;

#[derive(TS)]
#[ts(export, export_to = "enum_struct_rename_all/")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TaskStatus {
    #[serde(rename_all = "camelCase")]
    Running { started_time: String },

    #[serde(rename_all = "camelCase")]
    Terminated {
        status: i32,
        stdout: String,
        stderr: String,
    },
}

#[test]
pub fn enum_struct_rename_all() {
    let cfg = Config::from_env();
    assert_eq!(
        TaskStatus::inline(&cfg),
        r#"{ "running": { startedTime: string, } } | { "terminated": { status: number, stdout: string, stderr: string, } }"#
    )
}

#[derive(TS, Clone)]
#[ts(export, export_to = "enum_struct_rename_all/")]
#[derive(Serialize)]
#[serde(rename_all_fields = "kebab-case")]
pub enum TaskStatus2 {
    Running {
        started_time: String,
    },

    Terminated {
        status: i32,
        stdout: String,
        stderr: String,
    },

    A(i32),
    B(i32, i32),
    C,
}

#[test]
pub fn enum_struct_rename_all_fields() {
    let cfg = Config::from_env();
    assert_eq!(
        TaskStatus2::inline(&cfg),
        r#"{ "Running": { "started-time": string, } } | { "Terminated": { status: number, stdout: string, stderr: string, } } | { "A": number } | { "B": [number, number] } | "C""#
    )
}
