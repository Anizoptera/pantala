//! C calls that no JavaScript host can make on its own. The Rust compiler knows how C passes them on
//! this target, so one small function gives every host the call.
#![allow(unsafe_code)] // Calling C is what this example shows.

use std::{
    ffi::{CString, c_char, c_int},
    io,
};

use native_boundary::calls;

#[repr(C)]
struct Division {
    quotient: c_int,
    remainder: c_int,
}

// The compiler of Microsoft keeps two of these functions outside its usual library. Named in a
// block of their own, or a build with `+crt-static` looks for all of them in a DLL.
#[cfg_attr(
    target_env = "msvc",
    link(name = "legacy_stdio_definitions"),
    link(name = "oldnames")
)]
unsafe extern "C" {}
unsafe extern "C" {
    fn snprintf(buffer: *mut c_char, size: usize, format: *const c_char, ...) -> c_int;
    fn div(number: c_int, by: c_int) -> Division;
    fn access(path: *const c_char, mode: c_int) -> c_int;
}

#[calls::export]
pub mod c_tools {
    use super::*;

    /// Floats after `...`. Ten of them, because C has eight registers for them and puts the rest
    /// on the stack.
    pub fn print_numbers(count: i32, first: f64) -> String {
        let mut text = [0_u8; 256];
        let n = |step: u8| first + f64::from(step);
        // SAFETY: the format names an int and ten doubles, and snprintf stays within the size.
        let length = unsafe {
            snprintf(
                text.as_mut_ptr().cast(),
                text.len(),
                c"%d: %.1f %.1f %.1f %.1f %.1f %.1f %.1f %.1f %.1f %.1f".as_ptr(),
                count,
                n(0),
                n(1),
                n(2),
                n(3),
                n(4),
                n(5),
                n(6),
                n(7),
                n(8),
                n(9),
            )
        };
        let length = usize::try_from(length).map_or(0, |length| length.min(text.len() - 1));
        String::from_utf8_lossy(&text[..length]).into_owned()
    }

    /// C returns both numbers in one struct by value. Nothing where C leaves the answer undefined.
    pub fn divide(number: i32, by: i32) -> Option<(i32, i32)> {
        number.checked_div(by)?;
        // SAFETY: the check above excludes the two inputs without an answer.
        let Division {
            quotient,
            remainder,
        } = unsafe { div(number, by) };
        Some((quotient, remainder))
    }

    /// Why C cannot reach the file, as `errno`, or zero. Nothing runs on this thread between the
    /// call and the read, so the number belongs to this call however many run at once.
    pub async fn access_error(path: String) -> Result<i32, String> {
        let path = CString::new(path).map_err(|error| error.to_string())?;
        // SAFETY: the path ends with a zero and outlives the call.
        if unsafe { access(path.as_ptr(), 0) } == 0 {
            return Ok(0);
        }
        let error = io::Error::last_os_error();
        Ok(error.raw_os_error().unwrap_or(-1))
    }
}
