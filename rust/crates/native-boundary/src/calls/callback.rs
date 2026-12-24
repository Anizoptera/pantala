use std::{cell::RefCell, error::Error, fmt, marker::PhantomData, sync::Arc};

use serde_core::{Deserialize, Deserializer, Serialize, de::DeserializeOwned, de::Error as _};

use super::port::{Answer, Port};

/// A JavaScript function passed to an exported Rust function.
///
/// `Arguments` is a tuple: `Callback<(String, u32), bool>` is `(arg1: string, arg2: number) =>
/// boolean` in TypeScript. It works until the exported function finishes.
pub struct Callback<Arguments, Value = ()> {
    slot: u32,
    port: Arc<Port>,
    signature: PhantomData<fn(Arguments) -> Value>,
}

/// JavaScript threw, returned something else than the declared type, or can no longer answer.
/// The function may have had effects.
#[derive(Debug)]
pub struct CallbackFailed(String);

impl fmt::Display for CallbackFailed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "the JavaScript function failed: {}", self.0)
    }
}

impl Error for CallbackFailed {}

impl<Arguments: Serialize, Value: DeserializeOwned> Callback<Arguments, Value> {
    /// Run the function now and return its answer. Only for exported functions that are not
    /// `async`, because JavaScript runs on their thread alone.
    ///
    /// # Errors
    /// Fails when the function throws, returns a promise or answers with another type.
    pub fn call(&self, arguments: Arguments) -> Result<Value, CallbackFailed> {
        read(self.port.call_now(self.slot, write(&arguments)?))
    }

    /// Ask for the function to run and wait for its answer, which may be a promise. Use it in an
    /// exported `async fn`.
    ///
    /// # Errors
    /// Fails when the function throws, its promise rejects, the answer has another type or the
    /// service closes first.
    pub async fn request(&self, arguments: Arguments) -> Result<Value, CallbackFailed>
    where
        Arguments: Send,
    {
        let arguments = write(&arguments)?;
        read(self.port.ask(self.slot, &arguments).await)
    }
}

fn write(arguments: &impl Serialize) -> Result<Vec<u8>, CallbackFailed> {
    let mut reply = super::Reply::detached();
    reply
        .json(arguments)
        .map_err(|failure| CallbackFailed(failure.reason))?;
    Ok(reply.into_bytes())
}

fn read<Value: DeserializeOwned>(answer: Answer) -> Result<Value, CallbackFailed> {
    let bytes = answer.map_err(CallbackFailed)?;
    serde_json::from_slice(&bytes)
        .map_err(|error| CallbackFailed(format!("its answer does not fit: {error}")))
}

thread_local! {
    /// The port whose arguments this thread is reading. JSON carries only the function's number.
    static READING: RefCell<Option<Arc<Port>>> = const { RefCell::new(None) };
}

/// Read arguments that can contain functions.
pub(super) fn reading<T>(port: Option<&Arc<Port>>, read: impl FnOnce() -> T) -> T {
    let outer = READING.replace(port.cloned());
    let value = read();
    READING.set(outer);
    value
}

impl<'de, Arguments, Value> Deserialize<'de> for Callback<Arguments, Value> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let slot = u32::deserialize(deserializer)?;
        let port = READING
            .with_borrow(Clone::clone)
            .ok_or_else(|| D::Error::custom("a JavaScript function can only be an argument"))?;
        Ok(Self {
            slot,
            port,
            signature: PhantomData,
        })
    }
}
