use jiff::{
    Span, Timestamp, ZonedDateTime,
    civil::{Date, DateTime, Time},
};

use super::{TS, impl_primitives};

impl_primitives!(Date, DateTime, Span, Time, Timestamp, ZonedDateTime => "string");
