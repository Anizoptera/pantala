#![allow(dead_code)]
#![cfg(feature = "semver-impl")]

use native_boundary::types::{Config, TS};
use semver::Version;

#[derive(TS)]
#[ts(export, export_to = "semver/")]
struct Semver {
    version: Version,
}

#[test]
fn semver() {
    let cfg = Config::from_env();
    assert_eq!(Semver::decl(&cfg), "type Semver = { version: string, };")
}
