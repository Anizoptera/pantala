//! Functions JavaScript can call. [`export`] turns a module into one C symbol and one typed
//! TypeScript service.
//!
//! Every service shares one native signature: request bytes in, reply bytes out. Hosts need no table
//! per function, so Bun, Node.js, Deno and WebAssembly run the same code. The symbol carries a
//! fingerprint of all signatures, and the library answers one of all types in them. A library built
//! from other source is refused while opening, before anything ran.
//!
//! A `pub fn` runs on the calling thread. A `pub async fn` returns a promise. Native services
//! normally use worker threads. This Wasm build polls when JavaScript drains the port.
//! A type with public `&self` methods becomes an object JavaScript closes. A [`Callback`] argument is
//! a JavaScript function.
//!
//! A `pub async fn` that needs its own executor, such as Tokio's, names a function that starts a
//! future there: `#[export(spawn = crate::on_runtime)]`. It is called from any thread. WebAssembly
//! ignores it.
//!
//! Cancelling drops a `pub async fn` at its next `.await`. One that has to clean up first takes a
//! [`Cancellation`] and runs to its own end.
//!
//! A function that returns a [`Stream`] gives JavaScript an async iterator.
//!
//! `#[export(limit = 64)]` limits how many async functions of an opened module run at once. One that
//! was cancelled keeps its place until its work ended. JavaScript queues copies of further
//! arguments. Without a limit JavaScript submits immediately. Either way it bounds the bytes that
//! unfinished calls hold.
//!
//! Every exported module also gets `serve_call`, for a host that loads the library as a Node-API addon
//! instead of through FFI. Forward one addon function to it and name that function to `addonCalls`.
//!
//! `#[export(withhold)]` keeps the reasons of refused and lost calls, such as panic messages and type
//! names, from JavaScript, and the name of the module out of the C symbol. Errors that a function
//! returns still arrive. Paths and other text the compiler puts into a library are the business of
//! your build profile.
//!
//! `#[export(stateless)]` promises that no call depends on an earlier one, so JavaScript can choose
//! where each one runs.
#![allow(unsafe_code)] // The only module that touches the caller's buffers and callbacks.

use std::{
    any::{Any, TypeId},
    cell::RefCell,
    collections::HashSet,
    fmt::Display,
    io,
    mem::MaybeUninit,
    panic::{AssertUnwindSafe, catch_unwind},
    slice,
    sync::Arc,
};

use serde_core::{Deserialize, Serialize};
use serde_json::ser::{CompactFormatter, Formatter};

pub use native_boundary_derive::export;

use crate::types::{Direction, TS, TypeVisitor};

#[doc(hidden)]
pub use crate::types::service::{Method, Service, Shape};
pub use callback::{Callback, CallbackFailed};
pub use cancellation::Cancellation;
#[doc(hidden)]
pub use habit::Habit;
use held::Given;
#[doc(hidden)]
pub use held::Object;
pub use held::{BigInt, Bytes, Held};
#[doc(hidden)]
pub use numbers::{Single, memory, numbers, single, singles};
use odd_numbers::WithOddNumbers;
#[doc(hidden)]
pub use port::Port;
pub use stream::Stream;

mod callback;
mod cancellation;
mod columns;
mod habit;
mod held;
mod loaded;
mod numbers;
mod odd_numbers;
mod pool;
mod port;
#[cfg(windows)]
mod stack;
mod stream;

#[cfg(feature = "java")]
pub mod java;
#[cfg(any(target_family = "wasm", test))]
#[doc(hidden)]
pub mod list;

/// The native methods of the Java class that stands for one service, and all of them as `JAVA`. They exist only with the
/// feature, which the code around the macro cannot see.
#[cfg(feature = "java")]
#[doc(hidden)]
#[macro_export]
macro_rules! __java_methods {
    ($served:ident, $class:literal) => {
        /// This service for a Rust program that starts Java itself.
        pub const JAVA: &$crate::calls::java::Natives = {
            use $crate::calls::java::{JNIEnv, jclass, jdouble, jint, jlong, jobject};

            #[allow(unsafe_code)]
            #[unsafe(export_name = concat!($class, "_call"))]
            unsafe extern "system" fn call(
                _: *mut JNIEnv,
                _: jobject,
                call: jint,
                request: jlong,
                request_length: jint,
                reply: jlong,
                capacity: jint,
            ) -> jdouble {
                // SAFETY: only the Java runtime calls this, with buffers it owns.
                unsafe {
                    $crate::calls::answer(
                        call.cast_unsigned(),
                        request as *const _,
                        request_length.cast_unsigned(),
                        reply as *mut _,
                        capacity.cast_unsigned(),
                        &$served,
                    )
                }
            }

            #[allow(unsafe_code)]
            #[unsafe(export_name = concat!($class, "_address"))]
            unsafe extern "system" fn address(
                env: *mut JNIEnv,
                _: jobject,
                buffer: jobject,
            ) -> jlong {
                // SAFETY: the machine passes what it promises.
                unsafe { $crate::calls::java::address(env, buffer) }
            }

            #[allow(unsafe_code)]
            #[unsafe(export_name = concat!($class, "_invoker"))]
            unsafe extern "system" fn invoker(
                env: *mut JNIEnv,
                _: jobject,
                class: jclass,
            ) -> jlong {
                // SAFETY: the machine passes what it promises.
                unsafe { $crate::calls::java::invoker(env, class) }
            }

            &$crate::calls::java::Natives {
                class: $class,
                call,
                address,
                invoker,
            }
        };
    };
}

/// Nothing without the feature.
#[cfg(not(feature = "java"))]
#[doc(hidden)]
#[macro_export]
macro_rules! __java_methods {
    ($($ignored:tt)*) => {};
}

/// Raise this when the meaning of the bytes or of a generated table changes, together with the same
/// number in `calls-wire.ts` and `Library.java`. Fingerprints alone cannot protect a caller here: Rust
/// writes both the library and the table, so they agree even beside an older npm package or jar. The
/// library therefore says its number when it is opened, and the runtime expects its own.
const PROTOCOL: u32 = 11;

/// The low bits of the first argument name a function or one of the requests below. The rest name
/// the port, or zero for a call that needs none.
const CALL_BITS: u32 = 32 - port::PORT_BITS;
/// The reply that did not fit.
const COLLECT: u32 = 0xfff;
/// Room in a WebAssembly module's own memory. The request length names the size and the capacity
/// picks the buffer.
#[cfg(target_family = "wasm")]
const RESERVE: u32 = 0xffe;
const OPEN_PORT: u32 = 0xffd;
const CLOSE_PORT: u32 = 0xffc;
/// The next event. A request byte of one waits until there is one and leaves it in the queue.
const NEXT_EVENT: u32 = 0xffb;
/// Stop a later answer. Replies with whether its function had started.
const CANCEL: u32 = 0xffa;
const RELEASE_OBJECT: u32 = 0xff9;
/// What a JavaScript function answered: the question's number or zero for the innermost direct call,
/// one byte for success, then JSON or the message it threw.
const ANSWER: u32 = 0xff8;
/// The address that runs a JavaScript function on this thread. Sent before the first direct call
/// can happen, because a host can demand more permission for creating it.
const CONNECT: u32 = 0xff7;
/// Which types this library was compiled with, plus the protocol it speaks. Returns the number itself,
/// not a reply.
const TYPES: u32 = 0xff6;
/// Every number from here up is a request.
const FIRST_REQUEST: u32 = TYPES;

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

impl Failure {
    /// Only what a caller needs to decide what to do next.
    fn withheld(self) -> Self {
        let reason = match self.outcome {
            Outcome::Refused => "the arguments do not fit",
            _ => "the function failed",
        };
        Self {
            reason: reason.to_owned(),
            ..self
        }
    }
}

fn refused(reason: impl Display) -> Failure {
    Failure {
        outcome: Outcome::Refused,
        reason: reason.to_string(),
    }
}

fn lost(panic: &(dyn Any + Send)) -> Failure {
    Failure {
        outcome: Outcome::Lost,
        reason: panic_message(panic).to_owned(),
    }
}

/// Writes into the caller's buffer and moves to the heap only when that is full, so an ordinary
/// reply is neither allocated nor copied.
#[doc(hidden)]
pub struct Reply<'caller> {
    buffer: &'caller mut [MaybeUninit<u8>],
    length: usize,
    /// Only queued events can have a separate header.
    prefix: [u8; 12],
    spilled: Vec<u8>,
    /// Released with the reply unless JavaScript got it.
    given: Given,
}

/// A finished answer on its way to JavaScript.
struct Settled {
    outcome: Outcome,
    bytes: Vec<u8>,
    given: Given,
}

/// The first byte of JSON with objects and bytes beside it. No JSON and no columns start with it.
const BESIDE: u8 = 2;

impl Reply<'static> {
    /// A reply that waits for JavaScript to fetch it.
    pub fn detached() -> Self {
        Self {
            buffer: &mut [],
            prefix: [0; 12],
            length: 0,
            spilled: Vec::new(),
            given: Given::default(),
        }
    }
}

impl Reply<'_> {
    // Only the bytes that outgrew the borrowed room survive this call.
    fn hold(self) {
        HELD.set(Some(Reply {
            buffer: &mut [],
            ..self
        }));
    }

    fn collect(mut self, target: &mut Reply<'_>) {
        // The wire length includes the header. Ordinary payloads have none.
        let used = self.length - self.spilled.len();
        if used != 0 {
            target.bytes(&self.prefix[..used]);
        }
        target.bytes(&self.spilled);
        self.given.arrived();
    }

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

    /// Write JSON. Objects in it go to the port.
    pub fn json(
        &mut self,
        port: Option<&Arc<Port>>,
        value: &(impl Serialize + ?Sized),
    ) -> Result<(), Failure> {
        let rounds = port.is_none_or(|port| port.rounds());
        let (written, beside) = held::writing(port, || {
            value.serialize(WithOddNumbers(&mut serde_json::Serializer::with_formatter(
                &mut *self,
                SafeIntegers { rounds },
            )))
        });
        written.map_err(|error| Failure {
            outcome: Outcome::Lost,
            reason: error.to_string(),
        })?;
        if let Some(beside) = beside {
            let json = self.written().to_vec();
            self.restart();
            self.bytes(&[BESIDE, 0, 0, 0]);
            self.bytes(&(json.len() as u32).to_le_bytes());
            self.bytes(&(held::secret() as f64).to_le_bytes());
            self.bytes(&json);
            self.bytes(&beside.bytes);
            self.given = beside.given;
        }
        Ok(())
    }

    /// Give an object to JavaScript and return its number.
    pub fn keep(
        &mut self,
        port: Option<&Arc<Port>>,
        object: impl Any + Send + Sync,
    ) -> Result<u32, Failure> {
        Ok(self.given.keep(self::port(port)?, Arc::new(object)))
    }

    /// Write a single number or boolean.
    pub fn single(&mut self, value: impl Single) -> Result<(), Failure> {
        let double = value.into_double().map_err(|reason| Failure {
            outcome: Outcome::Lost,
            reason,
        })?;
        self.bytes(&double.to_le_bytes());
        Ok(())
    }

    fn written(&self) -> &[u8] {
        if self.spilled.is_empty() {
            // SAFETY: every byte below `length` was written by `bytes`.
            unsafe { self.buffer[..self.length].assume_init_ref() }
        } else {
            &self.spilled
        }
    }

    /// Write a value as columns or as JSON, whichever suits what this function usually answers.
    pub fn value(
        &mut self,
        port: Option<&Arc<Port>>,
        value: &(impl Serialize + ?Sized),
        habit: &Habit,
    ) -> Result<(), Failure> {
        let columns = habit.tries_columns().then(|| columns::write(value));
        self.finish_value(port, value, habit, columns)
    }

    // A failed attempt must fall back exactly once, including when only
    // the last item cannot cross as a column.
    fn finish_value(
        &mut self,
        port: Option<&Arc<Port>>,
        value: &(impl Serialize + ?Sized),
        habit: &Habit,
        columns: Option<Result<Vec<u8>, columns::NoColumns>>,
    ) -> Result<(), Failure> {
        let no = match columns {
            Some(Ok(columns)) => {
                habit.sent_columns(columns.len());
                if self.length == 0 && columns.len() > self.buffer.len() {
                    self.length = columns.len();
                    self.spilled = columns;
                } else {
                    self.bytes(&columns);
                }
                return Ok(());
            }
            Some(Err(no)) => Some(no),
            None => None,
        };
        self.json(port, value)?;
        habit.sent_json(self.length, no);
        Ok(())
    }

    fn restart(&mut self) {
        self.given = Given::default();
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

/// JavaScript would silently round a larger integer, so refuse to write one for it.
struct SafeIntegers {
    rounds: bool,
}

const MAX_SAFE: u128 = (1 << 53) - 1;

fn exact(magnitude: u128) -> io::Result<()> {
    if magnitude <= MAX_SAFE {
        return Ok(());
    }
    Err(io::Error::other(format!(
        "the integer {magnitude} is too large for a number, which is exact up to 2^53. Return it as a calls::BigInt"
    )))
}

macro_rules! check_integers {
    ($($method:ident: $ty:ty, $magnitude:expr;)*) => {
        $(fn $method<W: ?Sized + io::Write>(&mut self, writer: &mut W, value: $ty) -> io::Result<()> {
            let magnitude = $magnitude(value);
            // Objects and bytes ask for this number. Looking for one costs time, so only here.
            if magnitude == u128::from(u64::MAX)
                && let Some(marker) = held::take_marker()
            {
                return writer.write_all(marker.as_bytes());
            }
            if self.rounds {
                exact(magnitude)?;
            }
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

/// Turn a failure into its message and return the finished reply.
fn settle(result: Result<Outcome, Failure>, mut reply: Reply<'static>, withhold: bool) -> Settled {
    let result = result.map_err(|failure| {
        if withhold {
            failure.withheld()
        } else {
            failure
        }
    });
    let outcome = conclude(result, &mut reply);
    Settled {
        outcome,
        bytes: reply.spilled,
        given: reply.given,
    }
}

fn conclude(result: Result<Outcome, Failure>, reply: &mut Reply<'_>) -> Outcome {
    result.unwrap_or_else(|failure| {
        reply.restart();
        reply.bytes(failure.reason.as_bytes());
        failure.outcome
    })
}

/// Read JSON arguments as a tuple.
#[doc(hidden)]
pub fn arguments<'de, T: Deserialize<'de>>(
    port: Option<&Arc<Port>>,
    request: &'de [u8],
) -> Result<T, Failure> {
    read_json(port, &[], request)
}

/// Read JSON. An object is looked for among `named` first, then among all of the service.
fn read_json<'de, T: Deserialize<'de>>(
    port: Option<&Arc<Port>>,
    named: &[port::NamedObject],
    request: &'de [u8],
) -> Result<T, Failure> {
    let (json, bytes) = held::split_beside(request)?;
    held::reading(port, named, bytes, || serde_json::from_slice(json)).map_err(refused)
}

/// The port of a call that needs one.
#[doc(hidden)]
pub fn port(port: Option<&Arc<Port>>) -> Result<&Arc<Port>, Failure> {
    port.ok_or_else(|| refused("the service is closed"))
}

/// Everything JavaScript asks for besides running a function.
fn serve(call: u32, id: u32, request: &[u8], reply: &mut Reply<'_>) -> Result<Outcome, Failure> {
    let number = || {
        request
            .split_first_chunk::<4>()
            .map(|(number, rest)| (u32::from_le_bytes(*number), rest))
            .ok_or_else(|| refused("the request is incomplete"))
    };
    let port = port::find(id);
    match call {
        OPEN_PORT => reply.json(None, &port::open(request)?)?,
        CLOSE_PORT => port::close(id),
        CONNECT => self::port(port.as_ref())?.connect(request)?,
        NEXT_EVENT => {
            let port = self::port(port.as_ref())?;
            if request.first() == Some(&1) {
                // Asked for by a thread that its host may end. It must come back to notice that.
                if !port.wait(request.get(1) == Some(&1))? {
                    reply.bytes(b"0");
                }
            } else {
                #[cfg(target_family = "wasm")]
                let more = pool::run_one();
                if port.next(reply) {
                    return Ok(Outcome::Value);
                }
                // One byte asks JavaScript to poll again.
                #[cfg(target_family = "wasm")]
                if more {
                    reply.bytes(&[0]);
                }
            }
        }
        CANCEL => {
            let (call, rest) = number()?;
            let stopped = self::port(port.as_ref())?.cancel(call, rest.first() == Some(&1));
            reply.bytes(&[stopped.started.into(), stopped.runs_on.into()]);
        }
        // Closing twice, or after the service, changes nothing.
        RELEASE_OBJECT => {
            if let Some(port) = port {
                port.release(number()?.0);
            }
        }
        ANSWER => {
            let (question, rest) = number()?;
            let (status, bytes) = rest
                .split_first()
                .ok_or_else(|| refused("the answer is incomplete"))?;
            let answer = if status & 1 == 1 {
                let (names, json) = if status & port::NAMES == 0 {
                    (&[][..], bytes)
                } else {
                    bytes
                        .split_first_chunk::<4>()
                        .and_then(|(count, rest)| {
                            rest.split_at_checked(4 * u32::from_le_bytes(*count) as usize)
                        })
                        .ok_or_else(|| refused("the answer is incomplete"))?
                };
                Ok(port::Returned {
                    json: json.to_vec(),
                    objects: port
                        .as_ref()
                        .map_or_else(Vec::new, |port| port.named(names)),
                })
            } else {
                Err(String::from_utf8_lossy(bytes).into_owned())
            };
            match (question, port) {
                (0, _) => port::ANSWERED.set(Some(answer)),
                (question, Some(port)) => {
                    let stays = status & port::STAY != 0;
                    port.answered(question, answer, stays);
                    if stays {
                        port.next(reply);
                    }
                }
                (_, None) => {}
            }
        }
        _ => return unknown_call(call),
    }
    Ok(Outcome::Value)
}

/// Separate the arrays from the JSON arguments behind them. In front are the lengths of the arrays,
/// four bytes each. The next part starts at a multiple of eight, so numbers can be read in place.
#[doc(hidden)]
pub fn split_arrays<'request, const ARRAYS: usize>(
    request: &'request [u8],
) -> Result<(&'request [u8], [&'request [u8]; ARRAYS]), Failure> {
    let short = || refused("the request is shorter than it says");
    let part = |rest: &'request [u8], length: usize| {
        let (part, _) = rest.split_at_checked(length)?;
        Some((part, rest.get(length.next_multiple_of(8)..)?))
    };
    let (lengths, mut rest) = part(request, 4 * ARRAYS).ok_or_else(short)?;
    let mut arrays = [&[][..]; ARRAYS];
    for (array, length) in arrays.iter_mut().zip(lengths.as_chunks::<4>().0) {
        let length = u32::from_le_bytes(*length) as usize;
        (*array, rest) = part(rest, length).ok_or_else(short)?;
    }
    Ok((rest, arrays))
}

#[doc(hidden)]
pub fn text(request: &[u8]) -> Result<&str, Failure> {
    std::str::from_utf8(request).map_err(refused)
}

#[doc(hidden)]
pub fn owned_text(request: Vec<u8>) -> Result<String, Failure> {
    // Validate on the executor and retain the original UTF-8 diagnostic.
    String::from_utf8(request).map_err(|error| refused(error.utf8_error()))
}

#[doc(hidden)]
pub fn unknown_call<T>(call: u32) -> Result<T, Failure> {
    Err(refused(format!("there is no function {call}")))
}

thread_local! {
    // Reporting a length transfers no objects. Their grants travel with
    // the bytes until collection succeeds or the next call discards them.
    static HELD: RefCell<Option<Reply<'static>>> = const { RefCell::new(None) };
}

/// One exported module.
#[doc(hidden)]
pub struct Served {
    pub dispatch: Dispatch,
    /// The [`fingerprint`] of every type in its signatures.
    pub types: fn() -> f64,
    /// Whether to keep the reasons of failures from JavaScript.
    pub withhold: bool,
}

/// A number that changes with any field at any depth, because the symbol only knows the names in the
/// signatures. Without it a library with a renamed field opens, and JavaScript reads `undefined`.
/// Only numbers reach the library, so it reveals no names.
#[doc(hidden)]
pub fn fingerprint(visit: fn(&mut Fingerprint)) -> f64 {
    let mut found = Fingerprint {
        // A table written by a crate of another protocol describes calls differently.
        hash: u64::from(PROTOCOL).wrapping_mul(0x9e37_79b9_7f4a_7c15),
        seen: HashSet::new(),
        direction: Direction::IntoRust,
    };
    // A type can name other types in each direction.
    visit(&mut found);
    found.direction = Direction::FromRust;
    found.seen.clear();
    visit(&mut found);
    // JavaScript holds 53 bits exactly, and the protocol is added to these.
    (found.hash >> 12) as f64
}

#[doc(hidden)]
pub struct Fingerprint {
    hash: u64,
    /// A type can contain itself.
    seen: HashSet<TypeId>,
    direction: Direction,
}

impl TypeVisitor for Fingerprint {
    fn direction(&self) -> Option<Direction> {
        Some(self.direction)
    }

    fn visit<T: TS + 'static + ?Sized>(&mut self) {
        self.hash = (self.hash.rotate_left(5) ^ T::SHAPE).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        if self.seen.insert(TypeId::of::<T>()) {
            T::visit_generics(self);
            T::visit_dependencies(self);
        }
    }

    fn inlined<T: TS + 'static + ?Sized>(&mut self) {
        self.visit::<T>();
    }
}

#[doc(hidden)]
pub type Dispatch = fn(Option<&Arc<Port>>, u32, &[u8], &mut Reply<'_>) -> Result<Outcome, Failure>;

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
    served: &Served,
) -> f64 {
    let (id, call) = (call >> CALL_BITS, call & ((1 << CALL_BITS) - 1));
    #[cfg(target_family = "wasm")]
    if call == RESERVE {
        return reserve(request_length as usize, capacity as usize);
    }
    if call == TYPES {
        // Port zero identifies the contract. A waiter must also identify
        // the live service, even when two copies have identical contracts.
        #[cfg(not(target_family = "wasm"))]
        if id != 0 {
            return catch_unwind(|| port::fingerprint(id)).unwrap_or(f64::NAN);
        }
        // The caller adds its own protocol to the types it was generated with.
        return catch_unwind(served.types).map_or(f64::NAN, |types| types + f64::from(PROTOCOL));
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
        ..Reply::detached()
    };
    if call == COLLECT {
        if let Some(held) = HELD.take() {
            held.collect(&mut reply);
        }
        return reply.length as f64;
    }
    // A panic must not unwind into the host. State it left behind belongs to the producer.
    let result = catch_unwind(AssertUnwindSafe(|| {
        drop(HELD.take());
        if call >= FIRST_REQUEST {
            return serve(call, id, request, &mut reply);
        }
        let port = if id == 0 { None } else { port::find(id) };
        (served.dispatch)(port.as_ref(), call, request, &mut reply)
    }))
    .unwrap_or_else(|panic| Err(lost(&*panic)));
    let result = result.map_err(|failure| {
        if served.withhold {
            failure.withheld()
        } else {
            failure
        }
    });
    let outcome = conclude(result, &mut reply);
    let length = reply.length;
    if length > reply.buffer.len() {
        reply.hold();
    } else {
        reply.given.arrived();
    }
    length as f64 * 4.0 + f64::from(outcome as u8)
}

/// Run one call that arrived through something other than the C symbol, such as a Node-API function.
/// `NaN` means the caller was generated from other source, so nothing ran.
#[doc(hidden)]
pub fn carried(
    same_source: bool,
    call: u32,
    request: &[u8],
    length: u32,
    reply: &mut [u8],
    served: &Served,
) -> f64 {
    // JavaScript passes its whole buffer. Cutting a view to size takes longer than a small function.
    let (Some(request), Ok(capacity)) =
        (request.get(..length as usize), u32::try_from(reply.len()))
    else {
        return f64::NAN;
    };
    // Those two requests carry an address to call, which nobody can vouch for here.
    let names_code = match call & ((1 << CALL_BITS) - 1) {
        CONNECT => true,
        OPEN_PORT => request.iter().any(|byte| *byte != 0),
        _ => false,
    };
    if !same_source || names_code {
        return f64::NAN;
    }
    let (from, to) = (request.as_ptr(), reply.as_mut_ptr());
    // SAFETY: both come from live slices of these lengths, and an exclusive one overlaps nothing.
    // Replies are only ever written with initialized bytes.
    unsafe { answer(call, from, length, to, capacity, served) }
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
    thread_local!(static ROOMS: RefCell<Vec<Vec<u8>>> = const { RefCell::new(Vec::new()) });
    ROOMS.with_borrow_mut(|rooms| {
        // A call made inside a callback must not touch the buffers of the call around it.
        if rooms.len() <= which {
            rooms.resize_with(which + 1, Vec::new);
        }
        let mut room = Vec::with_capacity(size);
        let start = room.as_mut_ptr() as usize as f64;
        rooms[which] = room;
        start
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The same types with one change below `Page`.
    macro_rules! source {
        ($name:ident, $id:ty, { $($spot:tt)* }) => {
            #[allow(dead_code)]
            mod $name {
                use super::TS;

                type Id = $id;

                #[derive(TS)]
                #[ts(crate = "crate::types")]
                $($spot)*

                #[derive(TS)]
                #[ts(crate = "crate::types")]
                struct Tree { id: Id, children: Vec<Tree> }

                #[derive(TS)]
                #[ts(crate = "crate::types")]
                struct Around<T> { inside: Option<T> }

                #[derive(TS)]
                #[ts(crate = "crate::types")]
                pub struct Named { around: Around<Spot>, tree: Tree }

                #[derive(TS)]
                #[ts(crate = "crate::types")]
                pub struct Inlined { #[ts(inline)] spots: Vec<Spot> }
            }
        };
    }

    source!(first, u32, {
        pub struct Spot {
            x: f64,
        }
    });
    source!(renamed, u32, {
        pub struct Spot {
            y: f64,
        }
    });
    source!(retyped, u32, {
        pub struct Spot {
            x: f32,
        }
    });
    source!(written, u32, {
        pub struct Spot {
            #[ts(rename(serialize = "left"))]
            x: f64,
        }
    });
    source!(aliased, u64, {
        pub struct Spot {
            x: f64,
        }
    });
    source!(commented, u32, {
        /// Where it is.
        #[derive(Clone)]
        pub(crate) struct Spot {
            /// From the left.
            pub x: f64,
        }
    });

    fn named<T: TS + 'static>() -> f64 {
        fingerprint(|found| found.visit::<T>())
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
        for number in [
            CALL_BITS,
            COLLECT,
            OPEN_PORT,
            CLOSE_PORT,
            NEXT_EVENT,
            CANCEL,
            RELEASE_OBJECT,
            ANSWER,
            CONNECT,
            TYPES,
        ] {
            said.extend(number.to_le_bytes());
        }
        said.extend(
            [
                Outcome::Value,
                Outcome::Error,
                Outcome::Refused,
                Outcome::Lost,
            ]
            .map(|o| o as u8),
        );
        said.extend([
            port::DONE,
            port::ASKED,
            port::STOPPED,
            port::STAY,
            port::NAMES,
            BESIDE,
        ]);
        let rows: Vec<_> = (0..8_u8)
            .map(|row| Everything {
                number: f64::from(row) / 2.0,
                truth: row % 2 == 0,
                text: (row != 3).then_some("é"),
                list: (row != 5).then(|| vec![row; 2]),
            })
            .collect();
        said.extend(columns::write(&rows).expect("rows have columns"));
        let sum = said.iter().fold(0xcbf2_9ce4_8422_2325_u64, |sum, byte| {
            (sum ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3)
        });
        assert_eq!(
            (PROTOCOL, sum),
            (11, 7_157_784_835_582_214_252),
            "The bytes on the wire changed. Raise PROTOCOL here, in calls-wire.ts and in Library.java, then record both numbers"
        );
    }

    #[test]
    fn a_library_with_another_field_has_another_fingerprint() {
        let first = named::<first::Named>();
        assert_ne!(first, named::<renamed::Named>());
        assert_ne!(first, named::<retyped::Named>());
        assert_ne!(first, named::<written::Named>());
        assert_ne!(first, named::<aliased::Named>());
        assert_eq!(first, named::<commented::Named>());
        assert_ne!(named::<first::Inlined>(), named::<renamed::Inlined>());
        assert_eq!(named::<first::Inlined>(), named::<aliased::Inlined>());
        assert_ne!(named::<Vec<u8>>(), named::<Option<u8>>());
        assert_ne!(named::<(u8, (u8, u8))>(), named::<((u8, u8), u8)>());
    }
}
