//! Copy a finished reply into the buffers its caller sized for it.
//!
//! The producer checks who owns the reply and what a discard looks like before calling
//! [`copy_reply`], and decides afterwards whether a successful copy ends the claim.

use core::fmt;

/// One output of a reply: the bytes the producer holds and where the caller wants them.
#[derive(Clone, Copy, Debug)]
pub struct ReplyPart<'reply> {
    /// The complete output, which the copy never shortens.
    pub bytes: &'reply [u8],
    /// Start of the caller's buffer. Can be null only when `bytes` is empty.
    pub destination: *mut u8,
    /// The buffer size the caller passed. It must equal `bytes.len()`.
    pub destination_length: usize,
}

/// Why nothing was copied. Every buffer still holds what it held before, and so does the producer.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct ReplyRefused {
    /// Position of the first unusable part.
    pub part: usize,
    /// What was wrong with it.
    pub reason: ReplyRefusal,
}

/// What made a buffer unusable.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ReplyRefusal {
    /// The buffer is shorter or longer than the output. Spare space would leave the caller
    /// unable to tell a complete reply from an old one.
    WrongLength {
        /// Bytes the producer holds.
        held: usize,
        /// Bytes the caller offered.
        offered: usize,
    },
    /// The output has bytes but the buffer address is null.
    NullDestination,
}

impl fmt::Display for ReplyRefused {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let part = self.part;
        match self.reason {
            ReplyRefusal::WrongLength { held, offered } => write!(
                f,
                "reply part {part} holds {held} bytes but its buffer holds {offered}. Allocate the announced length and copy again"
            ),
            ReplyRefusal::NullDestination => {
                write!(
                    f,
                    "reply part {part} has bytes but a null buffer. Pass a writable buffer and copy again"
                )
            }
        }
    }
}

impl core::error::Error for ReplyRefused {}

/// Copy every part or none. All buffers are checked before the first byte is written, so a bad
/// cursor buffer cannot leave a payload behind that looks delivered.
///
/// # Errors
/// Returns the first unusable part. Nothing was written and the same reply can be copied again.
///
/// # Safety
/// Each non-null destination must be valid for writes of `destination_length` bytes for the whole
/// call. It must not overlap any `bytes` or any other destination. Its contents can be uninitialized.
#[allow(unsafe_code)]
pub unsafe fn copy_reply(parts: &[ReplyPart<'_>]) -> Result<(), ReplyRefused> {
    for (part, output) in parts.iter().enumerate() {
        let held = output.bytes.len();
        let offered = output.destination_length;
        let reason = if held != offered {
            ReplyRefusal::WrongLength { held, offered }
        } else if held != 0 && output.destination.is_null() {
            ReplyRefusal::NullDestination
        } else {
            continue;
        };
        return Err(ReplyRefused { part, reason });
    }
    // An empty part can carry a null address, which even a zero-byte copy must not receive.
    for output in parts.iter().filter(|output| !output.bytes.is_empty()) {
        // SAFETY: the length was checked above. The caller guarantees the rest.
        unsafe {
            output
                .destination
                .copy_from_nonoverlapping(output.bytes.as_ptr(), output.bytes.len());
        }
    }
    Ok(())
}

#[cfg(test)]
#[allow(unsafe_code)]
mod tests {
    use super::*;

    const OLD: u8 = 0xAA;

    fn copy(
        payload: &[u8],
        cursor: &[u8],
        lengths: [usize; 2],
    ) -> (Result<(), ReplyRefused>, [[u8; 4]; 2]) {
        let mut buffers = [[OLD; 4]; 2];
        let [first, second] = &mut buffers;
        let parts = [(payload, first, lengths[0]), (cursor, second, lengths[1])].map(
            |(bytes, buffer, destination_length)| ReplyPart {
                bytes,
                destination: buffer.as_mut_ptr(),
                destination_length,
            },
        );
        // SAFETY: both buffers are separate, live and longer than any length used here.
        let result = unsafe { copy_reply(&parts) };
        (result, buffers)
    }

    #[test]
    fn a_bad_buffer_anywhere_leaves_every_buffer_alone_and_the_reply_can_be_copied_again() {
        // Vary each length by one byte in both directions, and to zero, which some producers
        // read as a discard.
        for (part, lengths) in [
            (0, [1, 2]),
            (0, [3, 2]),
            (0, [0, 2]),
            (1, [2, 1]),
            (1, [2, 3]),
            (1, [2, 0]),
        ] {
            let (result, buffers) = copy(b"ab", b"cd", lengths);
            let reason = ReplyRefusal::WrongLength {
                held: 2,
                offered: lengths[part],
            };
            assert_eq!(result, Err(ReplyRefused { part, reason }));
            assert_eq!(
                buffers, [[OLD; 4]; 2],
                "{lengths:?} wrote before it was refused"
            );
        }
        let (result, buffers) = copy(b"ab", b"cd", [2, 2]);
        assert_eq!(result, Ok(()));
        assert_eq!(buffers, [[b'a', b'b', OLD, OLD], [b'c', b'd', OLD, OLD]]);
    }

    #[test]
    fn only_an_empty_part_can_have_no_buffer() {
        let null = |bytes| ReplyPart {
            bytes,
            destination: core::ptr::null_mut(),
            destination_length: bytes.len(),
        };
        // SAFETY: a null destination is either skipped or refused.
        assert_eq!(unsafe { copy_reply(&[null(b"")]) }, Ok(()));
        // SAFETY: as above.
        let refused = unsafe { copy_reply(&[null(b""), null(b"x")]) };
        assert_eq!(
            refused,
            Err(ReplyRefused {
                part: 1,
                reason: ReplyRefusal::NullDestination
            })
        );
    }
}
