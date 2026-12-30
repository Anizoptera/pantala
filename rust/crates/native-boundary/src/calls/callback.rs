use std::{error::Error, fmt, marker::PhantomData, sync::Arc};

use serde_core::{Deserialize, Deserializer, Serialize, de::DeserializeOwned};

use super::{
    Reply, ends_here, held,
    port::{Answer, Port},
    read_json,
};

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
        write!(f, "the passed function failed: {}", self.0)
    }
}

impl Error for CallbackFailed {}

impl<Arguments: Serialize, Value: DeserializeOwned> Callback<Arguments, Value> {
    /// Run the function now and return its answer. JavaScript runs on one thread alone, so there
    /// only exported functions that are not `async` can use this. Java runs it on any thread, also
    /// on one of Rust, for as long as the exported function goes on.
    ///
    /// # Errors
    /// Fails when the function throws, returns a promise or answers with another type, and
    /// sometimes in a destructor that runs while its thread ends.
    pub fn call(&self, arguments: Arguments) -> Result<Value, CallbackFailed> {
        let arguments = write(&self.port, &arguments)?;
        read(&self.port, self.port.call_now(self.slot, arguments))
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
        let arguments = write(&self.port, &arguments)?;
        let answer = self.port.ask(self.slot, arguments, false).await;
        read(&self.port, answer)
    }
}

pub(super) fn write(
    port: &Arc<Port>,
    arguments: &impl Serialize,
) -> Result<Reply<'static>, CallbackFailed> {
    if ends_here() {
        return Err(CallbackFailed("this thread is ending. Call earlier".into()));
    }
    let mut reply = Reply::detached();
    reply
        .json(Some(port), arguments)
        .map_err(|failure| CallbackFailed(failure.reason))?;
    Ok(reply)
}

pub(super) fn read<Value: DeserializeOwned>(
    port: &Arc<Port>,
    answer: Answer,
) -> Result<Value, CallbackFailed> {
    let returned = answer.map_err(CallbackFailed)?;
    read_json(Some(port), &returned.objects, &returned.json)
        .map_err(|failure| CallbackFailed(format!("its answer does not fit: {}", failure.reason)))
}

impl<'de, Arguments, Value> Deserialize<'de> for Callback<Arguments, Value> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        // JSON carries only the number of the function.
        let slot = u32::deserialize(deserializer)?;
        let port = held::reading_port("a passed function")?;
        Ok(Self {
            slot,
            port,
            signature: PhantomData,
        })
    }
}
