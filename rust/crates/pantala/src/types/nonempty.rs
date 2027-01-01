use crate::types::{TS, impl_shadow};

impl_shadow!(as Vec<T>: impl <T: TS> TS for ::nonempty::NonEmpty<T>);
