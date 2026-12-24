//! Functions JavaScript can call. [`export`] turns a module into one C symbol and one typed
//! TypeScript service.
//!
//! Every service shares one native signature: request bytes in, reply bytes out. Hosts need no table
//! per function, so Bun, Node.js, Deno and WebAssembly run the same code. The symbol carries a
//! fingerprint of all signatures. A library built from other source lacks it and is refused while
//! opening, before anything ran.
#![allow(unsafe_code)] // The only module that touches the caller's buffers.

use std::{
    any::Any,
    cell::RefCell,
    fmt::Display,
    io,
    mem::MaybeUninit,
    panic::{AssertUnwindSafe, catch_unwind},
    slice,
};

use serde_core::{Deserialize, Serialize};
use serde_json::ser::{CompactFormatter, Formatter};

pub use native_boundary_derive::export;

#[doc(hidden)]
pub use crate::types::service::{Method, Service, Shape};

/// Asks for the reply that did not fit. No function has this number.
const COLLECT: u32 = u32::MAX;
/// Asks a WebAssembly module for room in its own memory. The request length names the size and the
/// capacity picks the buffer: 0 for requests, 1 for replies.
#[cfg(target_family = "wasm")]
const RESERVE: u32 = u32::MAX - 1;

/// What the reply bytes are. Two low bits of the returned number, below the length.
#[derive(Clone, Copy)]
#[doc(hidden)]
pub enum Outcome {
    /// The function's value.
    Value = 0,
    /// The `Err` the function returned.
    Error = 1,
    /// A message. The function never started.
    Refused = 2,
    /// A message. The function started, but its answer is lost.
    Lost = 3,
}

/// Why there is no answer.
#[doc(hidden)]
pub struct Failure {
    outcome: Outcome,
    reason: String,
}

fn refused(reason: impl Display) -> Failure {
    Failure {
        outcome: Outcome::Refused,
        reason: reason.to_string(),
    }
}

/// Writes into the caller's buffer and moves to the heap only when that is full, so an ordinary
/// reply is neither allocated nor copied.
#[doc(hidden)]
pub struct Reply<'caller> {
    buffer: &'caller mut [MaybeUninit<u8>],
    length: usize,
    /// The whole reply once it outgrew the buffer.
    spilled: Vec<u8>,
}

impl Reply<'_> {
    pub fn bytes(&mut self, bytes: &[u8]) {
        let end = self.length + bytes.len();
        if self.spilled.is_empty() {
            if let Some(room) = self.buffer.get_mut(self.length..end) {
                room.write_copy_of_slice(bytes);
                self.length = end;
                return;
            }
            // SAFETY: every byte below `length` was written above.
            let written = unsafe { self.buffer[..self.length].assume_init_ref() };
            self.spilled.reserve(end.max(2 * self.length));
            self.spilled.extend_from_slice(written);
        }
        self.spilled.extend_from_slice(bytes);
        self.length = end;
    }

    pub fn json(&mut self, value: &impl Serialize) -> Result<(), Failure> {
        value
            .serialize(&mut serde_json::Serializer::with_formatter(
                self,
                SafeIntegers,
            ))
            .map_err(|error| Failure {
                outcome: Outcome::Lost,
                reason: error.to_string(),
            })
    }

    fn restart(&mut self) {
        self.length = 0;
        self.spilled.clear();
    }
}

impl io::Write for Reply<'_> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.bytes(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// JavaScript would silently round a larger integer, so refuse to write one.
struct SafeIntegers;

const MAX_SAFE: u128 = (1 << 53) - 1;

fn exact(magnitude: u128) -> io::Result<()> {
    if magnitude <= MAX_SAFE {
        return Ok(());
    }
    Err(io::Error::other(format!(
        "the integer {magnitude} is too large for a JavaScript number. Return it as a String"
    )))
}

macro_rules! check_integers {
    ($($method:ident: $ty:ty, $magnitude:expr;)*) => {
        $(fn $method<W: ?Sized + io::Write>(&mut self, writer: &mut W, value: $ty) -> io::Result<()> {
            exact($magnitude(value))?;
            CompactFormatter.$method(writer, value)
        })*
    };
}

impl Formatter for SafeIntegers {
    check_integers! {
        write_u64: u64, u128::from;
        write_i64: i64, |value: i64| value.unsigned_abs().into();
        write_u128: u128, u128::from;
        write_i128: i128, i128::unsigned_abs;
    }
}

/// Read JSON arguments as a tuple.
#[doc(hidden)]
pub fn arguments<'de, T: Deserialize<'de>>(request: &'de [u8]) -> Result<T, Failure> {
    serde_json::from_slice(request).map_err(refused)
}

/// Separate JSON arguments from the raw bytes behind them. Four bytes in front hold the JSON length.
#[doc(hidden)]
pub fn split_bytes(request: &[u8]) -> Result<(&[u8], &[u8]), Failure> {
    request
        .split_first_chunk::<4>()
        .and_then(|(length, rest)| rest.split_at_checked(u32::from_le_bytes(*length) as usize))
        .ok_or_else(|| refused("the request is shorter than it says"))
}

#[doc(hidden)]
pub fn text(request: &[u8]) -> Result<&str, Failure> {
    std::str::from_utf8(request).map_err(refused)
}

#[doc(hidden)]
pub fn unknown_call<T>(call: u32) -> Result<T, Failure> {
    Err(refused(format!("there is no function {call}")))
}

/// Run one call and return the reply length times four plus its [`Outcome`]. A length above
/// `capacity` means the reply is held for this thread until its next call, so collecting it never
/// runs the function again. `f64` holds the sum exactly and reaches every host as a plain number.
///
/// # Safety
/// `request` must be readable for `request_length` bytes and `reply` writable for `capacity`. They
/// must not overlap and must stay valid until this returns. Neither can be null.
#[doc(hidden)]
pub unsafe fn answer(
    call: u32,
    request: *const u8,
    request_length: u32,
    reply: *mut u8,
    capacity: u32,
    dispatch: fn(u32, &[u8], &mut Reply<'_>) -> Result<Outcome, Failure>,
) -> f64 {
    thread_local!(static HELD: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) });
    #[cfg(target_family = "wasm")]
    if call == RESERVE {
        return reserve(request_length as usize, capacity as usize);
    }
    // SAFETY: the caller promised both spans. Uninitialized bytes are allowed in the reply.
    let (request, buffer) = unsafe {
        (
            slice::from_raw_parts(request, request_length as usize),
            slice::from_raw_parts_mut(reply.cast::<MaybeUninit<u8>>(), capacity as usize),
        )
    };
    let mut reply = Reply {
        buffer,
        length: 0,
        spilled: Vec::new(),
    };
    // Taking it also drops a reply nobody collected.
    let held = HELD.take();
    if call == COLLECT {
        reply.bytes(&held);
        return held.len() as f64;
    }
    // A panic must not unwind into the host. State it left behind belongs to the producer.
    let result = catch_unwind(AssertUnwindSafe(|| dispatch(call, request, &mut reply)))
        .unwrap_or_else(|panic| {
            Err(Failure {
                outcome: Outcome::Lost,
                reason: panic_message(&*panic).to_owned(),
            })
        });
    let outcome = result.unwrap_or_else(|failure| {
        reply.restart();
        reply.bytes(failure.reason.as_bytes());
        failure.outcome
    });
    let length = reply.length;
    HELD.set(reply.spilled);
    length as f64 * 4.0 + f64::from(outcome as u8)
}

fn panic_message(panic: &(dyn Any + Send)) -> &str {
    panic
        .downcast_ref::<String>()
        .map(String::as_str)
        .or_else(|| panic.downcast_ref::<&str>().copied())
        .unwrap_or("panic")
}

/// WebAssembly code can only read its own memory, so requests and replies live there.
#[cfg(target_family = "wasm")]
fn reserve(size: usize, which: usize) -> f64 {
    thread_local!(static ROOM: RefCell<[Vec<u8>; 2]> = const { RefCell::new([Vec::new(), Vec::new()]) });
    ROOM.with_borrow_mut(|rooms| {
        rooms.get_mut(which).map_or(0.0, |room| {
            room.clear();
            room.reserve_exact(size);
            room.as_mut_ptr() as usize as f64
        })
    })
}
