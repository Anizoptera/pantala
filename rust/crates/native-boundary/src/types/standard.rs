//! Types of the standard library that Serde writes as records, lists or bare values. `sent-values` holds each against
//! what Serde really sends.
//!
//! `Bound` and `OsString` are missing. Serde writes the second one differently per platform, so its owner has to say
//! what it is.

use std::{
    cell::{Cell, RefCell},
    cmp::Reverse,
    collections::{BinaryHeap, LinkedList, VecDeque},
    ffi::{CStr, CString},
    num::{Saturating, Wrapping},
    ops::{Range, RangeFrom, RangeInclusive, RangeTo},
    rc::{self, Rc},
    sync::{
        Arc, Mutex, RwLock, Weak,
        atomic::{
            AtomicBool, AtomicI8, AtomicI16, AtomicI32, AtomicIsize, AtomicU8, AtomicU16,
            AtomicU32, AtomicUsize,
        },
    },
    time::{Duration, SystemTime},
};

#[cfg(target_has_atomic = "64")]
use std::sync::atomic::{AtomicI64, AtomicU64};

#[cfg(feature = "described")]
use super::tree;
use super::{Config, Dummy, TS, TypeVisitor, impl_shadow, impl_wrapper, shape_of};

/// A record that stands where it is used, because a file of its own could take the name of a type of the author.
macro_rules! impl_record {
    ($name:ident $(<$filled:ident>)? { $($field:ident: $ty:ty),* }) => {
        impl $(<$filled: TS>)? TS for $name $(<$filled>)? {
            type WithoutGenerics = $name $(<impl_record!(dummy $filled)>)?;
            type OptionInnerType = Self;
            const SHAPE: u64 = shape_of(stringify!($name));

            fn ident(_: &Config) -> String {
                stringify!($name).to_owned()
            }

            fn name(cfg: &Config) -> String {
                let mut name = "{ ".to_owned();
                $(
                    name.push_str(concat!(stringify!($field), ": "));
                    name.push_str(&<$ty as TS>::name(cfg));
                    name.push_str(", ");
                )*
                name + "}"
            }

            fn inline(cfg: &Config) -> String {
                Self::name(cfg)
            }

            $(
                fn visit_dependencies(v: &mut impl TypeVisitor)
                where
                    Self: 'static,
                {
                    $filled::visit_dependencies(v);
                }

                fn visit_generics(v: &mut impl TypeVisitor)
                where
                    Self: 'static,
                {
                    $filled::visit_generics(v);
                    v.visit::<$filled>();
                }
            )?

            #[cfg(feature = "described")]
            fn describe(d: &mut tree::Describer) -> tree::Form
            where
                Self: 'static,
            {
                d.define::<Self>(
                    String::new(),
                    |_d| vec![$($filled::describe(_d))?],
                    |d| tree::Body::Record {
                        tag: None,
                        fields: vec![$(tree::Field {
                            name: stringify!($field).to_owned(),
                            docs: String::new(),
                            form: <$ty as TS>::describe(d),
                            optional: false,
                            flat: false,
                        }),*],
                    },
                )
            }
        }
    };
    (dummy $filled:ident) => { Dummy };
}

impl_record!(Range<I> { start: I, end: I });
impl_shadow!(as Range<I>: impl<I: TS> TS for RangeInclusive<I>);
impl_record!(RangeFrom<I> { start: I });
impl_record!(RangeTo<I> { end: I });
impl_record!(Duration {
    secs: u64,
    nanos: u32
});
// Serde refuses to write one before 1970.
impl_record!(SystemTime {
    secs_since_epoch: u64,
    nanos_since_epoch: u32
});

impl_shadow!(as Vec<T>: impl<T: TS> TS for VecDeque<T>);
impl_shadow!(as Vec<T>: impl<T: TS> TS for LinkedList<T>);
impl_shadow!(as Vec<T>: impl<T: TS> TS for BinaryHeap<T>);
impl_shadow!(as Vec<u8>: impl TS for CStr);
impl_shadow!(as Vec<u8>: impl TS for CString);

impl_wrapper!(impl<T: TS + ?Sized> TS for Arc<T>);
impl_wrapper!(impl<T: TS + ?Sized> TS for Rc<T>);
impl_wrapper!(impl<'a, T: TS + ToOwned + ?Sized> TS for std::borrow::Cow<'a, T>);
impl_wrapper!(impl<T: TS> TS for Cell<T>);
impl_wrapper!(impl<T: TS> TS for RefCell<T>);
impl_wrapper!(impl<T: TS> TS for Mutex<T>);
impl_wrapper!(impl<T: TS> TS for RwLock<T>);
impl_wrapper!(impl<T: TS> TS for Wrapping<T>);
impl_wrapper!(impl<T: TS> TS for Saturating<T>);
impl_wrapper!(impl<T: TS> TS for Reverse<T>);
// Once the value is gone, Serde writes null.
impl_shadow!(as Option<Arc<T>>: impl<T: TS + ?Sized> TS for Weak<T>);
impl_shadow!(as Option<Rc<T>>: impl<T: TS + ?Sized> TS for rc::Weak<T>);
impl_shadow!(as (): impl<T: ?Sized> TS for std::marker::PhantomData<T>);

macro_rules! impl_atomics {
    ($($atomic:ty as $plain:ty),*) => { $(impl_shadow!(as $plain: impl TS for $atomic);)* };
}
impl_atomics!(
    AtomicBool as bool,
    AtomicU8 as u8,
    AtomicI8 as i8,
    AtomicU16 as u16,
    AtomicI16 as i16,
    AtomicU32 as u32,
    AtomicI32 as i32,
    AtomicUsize as usize,
    AtomicIsize as isize
);
#[cfg(target_has_atomic = "64")]
impl_atomics!(AtomicU64 as u64, AtomicI64 as i64);
