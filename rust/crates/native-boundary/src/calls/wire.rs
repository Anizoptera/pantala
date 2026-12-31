//! Every number that means something on the other side. The clients get theirs from this list: a test
//! writes `src/calls-numbers.ts` and `java/src/nativeboundary/Numbers.java`.

macro_rules! numbers {
    ($(
        $(#[doc = $doc:literal])*
        $(#[cfg_attr($($condition:tt)*)])?
        $name:ident: $type:ty = $value:literal;
    )*) => {
        $(
            $(#[doc = $doc])*
            $(#[cfg_attr($($condition)*)])?
            pub(super) const $name: $type = $value;
        )*

        /// The comment, the name, the number as written and its value.
        #[cfg(test)]
        const NUMBERS_SAID: &[(&[&str], &str, &str, u32)] =
            &[$((&[$($doc),*], stringify!($name), stringify!($value), $value)),*];
    };
}

numbers! {
    /// Raise this when the meaning of the bytes or of a generated table changes. Fingerprints alone
    /// cannot protect a caller here: Rust writes both the library and the table, so they agree even
    /// beside an older npm package or jar. The library therefore says its number when it is opened,
    /// and the runtime expects its own.
    PROTOCOL: u32 = 19;

    /// The low bits of the first argument name a function or one of the requests below. The rest name
    /// the port, or zero for a call that needs none.
    CALL_BITS: u32 = 12;
    /// Request: the reply that did not fit.
    COLLECT: u32 = 0xfff;
    /// Request: room in a WebAssembly module's own memory. The request length names the size and the
    /// capacity picks the buffer.
    #[cfg_attr(not(target_family = "wasm"), allow(dead_code))]
    RESERVE: u32 = 0xffe;
    /// Request: a port for objects, later answers and questions.
    OPEN_PORT: u32 = 0xffd;
    /// Request: drop everything the port keeps.
    CLOSE_PORT: u32 = 0xffc;
    /// Request: the next event. A first byte of one waits until there is one and leaves it in the queue.
    /// A byte of one behind it looks up after a moment, and a two after as many milliseconds as the next
    /// four bytes say. Then the reply is one byte.
    NEXT_EVENT: u32 = 0xffb;
    /// Request: stop a later answer. Replies with whether its function had started.
    CANCEL: u32 = 0xffa;
    /// Request: drop one object.
    RELEASE_OBJECT: u32 = 0xff9;
    /// Request: what a function of the caller answered. The question's number or zero for the
    /// innermost direct call, one byte of status, then JSON or the message it threw.
    ANSWER: u32 = 0xff8;
    /// Request: take the address that runs a function of the caller on this thread. Sent before the
    /// first direct call can happen, because a host can demand more permission for creating it.
    CONNECT: u32 = 0xff7;
    /// Request: which types this library was compiled with, plus the protocol it speaks. Returns the
    /// number itself, not a reply.
    TYPES: u32 = 0xff6;
    /// Request: why a call whose arguments came in registers returned `NaN`. An empty value means that
    /// `NaN` was its answer.
    WHY_NAN: u32 = 0xff5;
    /// Request: how many bytes of the stack of this thread are left. Returns the number itself, or
    /// `NaN` where the system does not say.
    #[cfg_attr(target_family = "wasm", allow(dead_code))]
    STACK: u32 = 0xff4;
    /// Request: run a function that is not `async` on a thread of its own, for a caller that no
    /// function pointer can reach. Its number in four bytes and then its request. The answer and every
    /// question it asks meanwhile come as events.
    #[cfg_attr(target_family = "wasm", allow(dead_code))]
    ASIDE: u32 = 0xff3;
    /// Request to a library that is its own Node-API addon: run the function that came with it, on this
    /// thread, whenever events wait. Asked again without one, a length of one keeps the program alive
    /// for that and zero no longer does. Every number from here up is a request.
    LISTEN: u32 = 0xff2;

    /// Outcome, in the two low bits of the returned number: the `Err` the function returned. Zero is
    /// its value.
    ERROR: u8 = 1;
    /// Outcome: a message, and nothing ran. Above it, the answer was lost after the function ran.
    REFUSED: u8 = 2;

    /// First byte of an event: a later answer.
    DONE: u8 = 1;
    /// First byte of an event: a question to a function of the caller.
    ASKED: u8 = 2;
    /// First byte of an event: cancelled work has ended.
    STOPPED: u8 = 3;
    /// First byte of an event: Rust dropped an object of the caller. Names its first function.
    FORGOTTEN: u8 = 4;
    /// First byte of an event: nobody waits for the answer to a question any more.
    WITHDRAWN: u8 = 5;

    /// Status of an answer: the function returned. Without it, it threw.
    ANSWERED: u8 = 1;
    /// Beside the status of an answer: reply with the next event, and wait a moment for it.
    STAY: u8 = 2;
    /// Beside the status of an answer: how many objects it names and their numbers follow.
    NAMES: u8 = 4;

    /// First byte of columns. No JSON starts with it.
    COLUMNS: u8 = 1;
    /// First byte of JSON with objects and bytes beside it. No JSON and no columns start with it.
    BESIDE: u8 = 2;
    /// First byte of a value in bytes. No JSON starts with it.
    PACKED: u8 = 3;
    /// Kind of a packed value: null.
    PACKED_NONE: u8 = 1;
    /// Kind of a packed value.
    PACKED_FALSE: u8 = 2;
    /// Kind of a packed value.
    PACKED_TRUE: u8 = 3;
    /// Kind of a packed value: a whole number in four bytes.
    PACKED_INT: u8 = 4;
    /// Kind of a packed value: a whole number in eight bytes.
    PACKED_WHOLE: u8 = 5;
    /// Kind of a packed value: a fraction in eight bytes.
    PACKED_REAL: u8 = 6;
    /// Kind of a packed value: a fraction in four bytes.
    PACKED_SHORT: u8 = 7;
    /// Kind of a packed value: a length in four bytes and as much UTF-8.
    PACKED_TEXT: u8 = 8;
    /// Kind of a packed value: the digits of a whole number above 2^63, written like a text.
    PACKED_DIGITS: u8 = 9;
    /// Kind of a packed value: a `calls::BigInt`, written like a text.
    PACKED_BIG: u8 = 10;
    /// Kind of a packed value: a length in four bytes and as many bytes.
    PACKED_BYTES: u8 = 11;
    /// Kind of a packed value: the number of an object and its class, written like a text.
    PACKED_OBJECT: u8 = 12;
    /// Kind of a packed value: the values up to `PACKED_END`.
    PACKED_LIST: u8 = 13;
    /// Kind of a packed value: keys of two bytes, each before its value, up to `KEY_END`.
    PACKED_RECORD: u8 = 14;
    /// Ends a packed list.
    PACKED_END: u8 = 15;
    /// Inside a packed list: several records of numbers and truths. A key and a kind for each field up
    /// to `KEY_END`, their count in four bytes, and then every record as nothing but its values. A
    /// truth is the byte of its kind.
    PACKED_ROWS: u8 = 16;
    /// Ends a packed record. A smaller key is the number of a name.
    KEY_END: u16 = 0xffff;
    /// Before a key: a count in two bytes and as many names, which get the next numbers.
    KEY_NAMES: u16 = 0xfffe;
    /// A key that follows like a text.
    KEY_TEXT: u16 = 0xfffd;
    /// Kind of a column: no row has a value.
    NOTHING: u8 = 0;
    /// Kind of a column.
    NUMBERS: u8 = 1;
    /// Kind of a column.
    TRUTHS: u8 = 2;
    /// Kind of a column.
    TEXTS: u8 = 3;
    /// Kind of a column.
    RECORDS: u8 = 4;
    /// Kind of a column.
    LISTS: u8 = 5;
    /// Why a row has no value.
    NULL: u8 = 1;
    /// Why a row has no value: `skip_serializing_if` left the field out.
    ABSENT: u8 = 2;
}

#[cfg(test)]
mod tests {
    use std::{fs, path::Path};

    use super::{
        super::{Reply, columns, packed},
        NUMBERS_SAID, PROTOCOL,
    };

    /// A client with a wrong number can lose answers, or only speed, without an error.
    #[test]
    fn clients_have_these_numbers() {
        let list = |indent: &str, declare: &str| {
            let mut all = String::new();
            for (comment, name, number, _) in NUMBERS_SAID {
                all += &match comment {
                    [line] => format!("{indent}/**{line} */\n"),
                    lines => format!(
                        "{indent}/**\n{}{indent} */\n",
                        lines
                            .iter()
                            .map(|line| format!("{indent} *{line}\n"))
                            .collect::<String>()
                    ),
                };
                all += &format!("{indent}{declare} {name} = {number};\n");
            }
            all
        };
        let from = "// Written by `cargo test` from calls/wire.rs. Change the numbers there.\n";
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
        let mut changed = Vec::new();
        for (file, text) in [
            (
                "src/calls-numbers.ts",
                format!("{from}\n{}", list("", "export const")),
            ),
            (
                "java/src/nativeboundary/Numbers.java",
                format!(
                    "{from}package nativeboundary;\n\nfinal class Numbers {{\n{}\n  private Numbers() {{}}\n}}\n",
                    list("  ", "static final int")
                ),
            ),
            (
                "rust/crates/native-boundary/blood/native_boundary/numbers.blood",
                format!("{from}namespace native_boundary\n\n{}", {
                    let mut all = String::new();
                    for (comment, name, number, _) in NUMBERS_SAID {
                        for line in *comment {
                            all += &format!("///{line}\n");
                        }
                        all += &format!("priv const {name}: u32 = {number}\n");
                    }
                    all
                }),
            ),
        ] {
            let path = root.join(file);
            if fs::read_to_string(&path).ok().as_ref() != Some(&text) {
                fs::write(&path, text).unwrap();
                changed.push(file);
            }
        }
        assert!(
            changed.is_empty(),
            "{changed:?} had other numbers and are written anew. Build the clients again and commit both files"
        );
    }

    #[derive(serde::Serialize)]
    struct Everything {
        number: f64,
        truth: bool,
        text: Option<&'static str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        list: Option<Vec<u8>>,
    }

    /// Whoever changes these bytes in every language at once passes every other test, and an older
    /// runtime then misreads them. JSON with bytes beside it holds a random number and is not here.
    #[test]
    fn other_bytes_need_another_protocol() {
        let mut said = Vec::new();
        for (_, name, _, number) in NUMBERS_SAID {
            if *name != "PROTOCOL" {
                said.extend(number.to_le_bytes());
            }
        }
        let rows: Vec<_> = (0..8_u8)
            .map(|row| Everything {
                number: f64::from(row) / 2.0,
                truth: row % 2 == 0,
                text: (row != 3).then_some("é"),
                list: (row != 5).then(|| vec![row; 2]),
            })
            .collect();
        said.extend(columns::write(&rows).expect("rows have columns"));
        let mut reply = Reply::detached();
        packed::write(&mut reply, &(&rows, 0.1_f32, i64::MAX, u64::MAX)).expect("bytes");
        said.extend(reply.written());
        let sum = said.iter().fold(0xcbf2_9ce4_8422_2325_u64, |sum, byte| {
            (sum ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3)
        });
        assert_eq!(
            (PROTOCOL, sum),
            (19, 8_165_543_288_166_783_515),
            "The bytes on the wire changed. Raise PROTOCOL, then record both numbers here"
        );
    }
}
