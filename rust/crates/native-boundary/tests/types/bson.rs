#![cfg(feature = "bson-uuid-impl")]

use bson::{Uuid, oid::ObjectId};
use native_boundary::types::{Config, TS};

#[derive(TS)]
#[ts(export, export_to = "bson/")]
struct User {
    _id: ObjectId,
    _uuid: Uuid,
}

#[test]
fn bson() {
    let cfg = Config::from_env();
    assert_eq!(
        User::decl(&cfg),
        "type User = { _id: string, _uuid: string, };"
    )
}
