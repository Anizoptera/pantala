//! Numbers that cross as memory instead of as text: typed arrays, and single numbers and booleans.

use std::{borrow::Cow, slice};

use super::{Failure, exact, refused};

mod sealed {
    pub trait Sealed {}
}

/// A number JavaScript has a typed array for.
///
/// # Safety
/// Every bit pattern must be a value, and there must be no padding.
pub unsafe trait Number: sealed::Sealed + Copy {}

macro_rules! numbers {
    ($($ty:ty),*) => {
        $(
            impl sealed::Sealed for $ty {}
            // SAFETY: a primitive number has no padding and no invalid bits.
            unsafe impl Number for $ty {}
        )*
    };
}

// 64-bit integers are missing on purpose. Their arrays hold `bigint`, and callers expect `number`.
numbers!(u8, i8, u16, i16, u32, i32, f32, f64);

/// Read an array in place. Copy it only when it starts at an address the numbers cannot have.
pub fn numbers<T: Number>(bytes: &[u8]) -> Result<Cow<'_, [T]>, Failure> {
    // SAFETY: every bit pattern is a value of `T`.
    let (before, whole, after) = unsafe { bytes.align_to::<T>() };
    if before.is_empty() && after.is_empty() {
        return Ok(Cow::Borrowed(whole));
    }
    let (values, rest) = (bytes.len() / size_of::<T>(), bytes.len() % size_of::<T>());
    if rest != 0 {
        return Err(refused("an array ends in the middle of a number"));
    }
    let mut copy = Vec::<T>::with_capacity(values);
    // SAFETY: the new allocation has room for these bytes, and they fill every element.
    unsafe {
        copy.as_mut_ptr()
            .cast::<u8>()
            .copy_from_nonoverlapping(bytes.as_ptr(), bytes.len());
        copy.set_len(values);
    }
    Ok(Cow::Owned(copy))
}

/// The memory of an array.
pub fn memory<T: Number>(values: &[T]) -> &[u8] {
    // SAFETY: a number has no padding, so all of its bytes are initialized.
    unsafe { slice::from_raw_parts(values.as_ptr().cast(), size_of_val(values)) }
}

/// A number or boolean that crosses as the eight bytes JavaScript keeps it in. `f32` is missing on
/// purpose: its 0.1 would arrive as 0.10000000149011612, while JSON gives JavaScript 0.1.
pub trait Single: Sized {
    /// `None` where the value would change.
    fn from_double(double: f64) -> Option<Self>;
    /// Fails for an integer JavaScript would round.
    fn into_double(self) -> Result<f64, String>;
}

macro_rules! whole_singles {
    ($($ty:ty),*) => {
        $(impl Single for $ty {
            #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss, clippy::cast_precision_loss)]
            fn from_double(double: f64) -> Option<Self> {
                let whole = double as Self;
                // The cast stops at the largest integer, and for 64 bits that rounds up to the
                // first number that does not fit.
                (whole as f64 == double && double < Self::MAX as f64 + 1.0).then_some(whole)
            }

            #[allow(clippy::cast_lossless, clippy::cast_precision_loss)]
            fn into_double(self) -> Result<f64, String> {
                exact((self as i128).unsigned_abs()).map_err(|error| error.to_string())?;
                Ok(self as f64)
            }
        })*
    };
}
whole_singles!(u8, i8, u16, i16, u32, i32, u64, i64, usize, isize);

impl Single for f64 {
    fn from_double(double: f64) -> Option<Self> {
        Some(double)
    }

    fn into_double(self) -> Result<f64, String> {
        Ok(self)
    }
}

impl Single for bool {
    fn from_double(double: f64) -> Option<Self> {
        Some(double != 0.0)
    }

    fn into_double(self) -> Result<f64, String> {
        Ok(self.into())
    }
}

/// The arguments of a function that takes nothing but [`Single`] values.
pub fn singles<const COUNT: usize>(request: &[u8]) -> Result<[f64; COUNT], Failure> {
    match request.as_chunks::<8>() {
        (chunks, []) if chunks.len() == COUNT => {
            Ok(std::array::from_fn(|at| f64::from_le_bytes(chunks[at])))
        }
        _ => Err(refused("the request has another length")),
    }
}

/// One of them, or a refusal before the function runs.
pub fn single<T: Single>(double: f64) -> Result<T, Failure> {
    T::from_double(double).ok_or_else(|| {
        let wanted = std::any::type_name::<T>();
        refused(format!("invalid value: {double}, expected {wanted}"))
    })
}

#[cfg(test)]
mod tests {
    use super::{Cow, Single, memory, numbers};

    #[test]
    fn an_integer_arrives_exactly_or_not_at_all() {
        let (two_63, two_64) = ((1_u128 << 63) as f64, (1_u128 << 64) as f64);
        assert_eq!(u64::from_double(two_64), None);
        assert_eq!(u64::from_double(two_63), Some(1 << 63));
        assert_eq!(i64::from_double(two_63), None);
        assert_eq!(i64::from_double(-two_63), Some(i64::MIN));
        assert_eq!(u8::from_double(255.0), Some(255));
        for wrong in [256.0, -1.0, 0.5, f64::NAN, f64::INFINITY] {
            assert_eq!(u8::from_double(wrong), None, "{wrong}");
        }
        assert!((1_u64 << 53).into_double().is_err());
        assert!(((1_u64 << 53) - 1).into_double().is_ok());
        assert!(i64::MIN.into_double().is_err());
    }

    #[test]
    fn numbers_survive_any_address() {
        let values = [f64::NAN, -0.0, f64::INFINITY, 1.5];
        let mut shifted = vec![0; 1];
        shifted.extend_from_slice(memory(&values));
        let bits = |list: &[f64]| list.iter().map(|value| value.to_bits()).collect::<Vec<_>>();
        for start in 0..8 {
            let mut room = vec![0; start];
            room.extend_from_slice(memory(&values));
            let Ok(read) = numbers::<f64>(&room[start..]) else {
                panic!("refused at {start}");
            };
            assert_eq!(bits(&read), bits(&values));
        }
        assert!(matches!(
            numbers::<f64>(memory(&values)),
            Ok(Cow::Borrowed(_))
        ));
        assert!(numbers::<f64>(&shifted).is_err());
        assert!(numbers::<u32>(&[]).is_ok_and(|none| none.is_empty()));
    }
}
