use crate::types::{TS, impl_primitives, impl_shadow};

/// BSON writes an id as an object, so that JSON can tell it from a text.
#[derive(TS)]
#[ts(crate = "crate::types", rename = "ObjectId", export_to = "bson/")]
pub struct ToObjectId {
    /// 24 hexadecimal digits.
    #[ts(rename = "$oid")]
    pub oid: String,
}
impl_shadow!(as ToObjectId: impl TS for ::bson::oid::ObjectId);
impl_primitives!(::bson::Uuid => "string");
