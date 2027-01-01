use std::{error::Error, fmt, marker::PhantomData, sync::Arc};

use serde_core::{Deserialize, Deserializer, Serialize, de::DeserializeOwned};

use super::{
    Json, Reply, ends_here, held,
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
    // The service that received it knows the library. Naming that in the type would burden every author.
    write: Write<Arguments>,
    read: Read<Value>,
}

type Write<Arguments> = fn(&Arc<Port>, &Arguments) -> Result<Reply<'static>, CallbackFailed>;
type Read<Value> = fn(&Arc<Port>, Answer) -> Result<Value, CallbackFailed>;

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

impl<Arguments, Value> Callback<Arguments, Value> {
    /// Run the function now and return its answer. JavaScript runs on one thread alone, so there
    /// only exported functions that are not `async` can use this. Java runs it on any thread, also
    /// on one of Rust, for as long as the exported function goes on.
    ///
    /// # Errors
    /// Fails when the function throws, returns a promise or answers with another type, and
    /// sometimes in a destructor that runs while its thread ends.
    pub fn call(&self, arguments: Arguments) -> Result<Value, CallbackFailed> {
        let arguments = (self.write)(&self.port, &arguments)?;
        (self.read)(&self.port, self.port.call_now(self.slot, arguments))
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
        let arguments = (self.write)(&self.port, &arguments)?;
        let answer = self.port.ask(self.slot, arguments, false).await;
        (self.read)(&self.port, answer)
    }
}

pub(super) fn write<J: Json>(
    port: &Arc<Port>,
    arguments: &impl Serialize,
) -> Result<Reply<'static>, CallbackFailed> {
    if ends_here() {
        return Err(CallbackFailed("this thread is ending. Call earlier".into()));
    }
    let mut reply = Reply::detached();
    reply
        .json::<J>(Some(port), arguments)
        .map_err(|failure| CallbackFailed(failure.reason))?;
    Ok(reply)
}

pub(super) fn read<J: Json, Value: DeserializeOwned>(
    port: &Arc<Port>,
    answer: Answer,
) -> Result<Value, CallbackFailed> {
    let returned = answer.map_err(CallbackFailed)?;
    read_json::<J, Value>(Some(port), &returned.objects, &returned.json)
        .map_err(|failure| CallbackFailed(format!("its answer does not fit: {}", failure.reason)))
}

/// A [`Callback`] whose values one library reads and writes.
#[doc(hidden)]
pub struct CallbackWith<J, Passed>(pub Passed, pub PhantomData<J>);

impl<'de, J: Json, Arguments: Serialize, Value: DeserializeOwned> Deserialize<'de>
    for CallbackWith<J, Callback<Arguments, Value>>
{
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        // JSON carries only the number of the function.
        let slot = u32::deserialize(deserializer)?;
        let port = held::reading_port("a passed function")?;
        let callback = Callback {
            slot,
            port,
            write: |port, arguments| write::<J>(port, arguments),
            read: read::<J, Value>,
        };
        Ok(Self(callback, PhantomData))
    }
}
