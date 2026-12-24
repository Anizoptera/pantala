//! Numbers that cross as the memory of a typed array instead of as text.

use std::{borrow::Cow, slice};

use super::{Failure, refused};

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

#[cfg(test)]
mod tests {
    use super::{Cow, memory, numbers};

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
