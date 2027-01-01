//! Objects that live with the caller, which Rust keeps for as long as it likes.

use std::{fmt, marker::PhantomData, sync::Arc};

use serde_core::{Deserialize, Deserializer, Serialize, de::DeserializeOwned};

use super::{
    Json,
    callback::{CallbackFailed, read, write},
    held,
    port::Port,
};
use crate::types::{Config, TS, TypeVisitor, interface::Interface};

/// A trait marked with [`implemented_by_caller`](super::implemented_by_caller).
#[doc(hidden)]
#[diagnostic::on_unimplemented(
    message = "the caller cannot implement `{Self}`",
    label = "put `#[calls::implemented_by_caller]` on this trait",
    note = "write bounds such as `Send` on the trait itself, so that `dyn` stands before its name alone"
)]
pub trait ImplementedByCaller: 'static {
    const INTERFACE: Interface;
    /// Changes with every signature.
    const SHAPE: u64;
    fn visit_types(visitor: &mut impl TypeVisitor);
}

/// Stands for an object of the caller. Dropping it tells the
/// caller, who then forgets the object.
#[doc(hidden)]
pub struct CallerObject<Trait: ?Sized> {
    /// The number of its first function. The others follow.
    slot: u32,
    port: Arc<Port>,
    implements: PhantomData<fn(&Trait)>,
}

impl<Trait: ?Sized> CallerObject<Trait> {
    /// Run a function on this thread.
    pub fn call<J: Json, Value: DeserializeOwned>(
        &self,
        method: u32,
        arguments: impl Serialize,
    ) -> Result<Value, CallbackFailed> {
        let arguments = write::<J>(&self.port, &arguments)?;
        read::<J, _>(
            &self.port,
            self.port.call_now(self.slot + method, arguments),
        )
    }

    /// Wait for a function. Dropping the future tells the caller that nobody waits any more.
    pub fn request<J: Json, Value: DeserializeOwned>(
        &self,
        method: u32,
        arguments: impl Serialize,
    ) -> impl Future<Output = Result<Value, CallbackFailed>> + Send {
        // Written before the first wait, so the arguments need not be `Send`.
        let arguments = write::<J>(&self.port, &arguments);
        let (port, slot) = (self.port.clone(), self.slot + method);
        async move {
            let answer = port.ask(slot, arguments?, true).await;
            read::<J, _>(&port, answer)
        }
    }
}

impl<Trait: ?Sized> Drop for CallerObject<Trait> {
    fn drop(&mut self) {
        self.port.forget(self.slot);
    }
}

impl<Trait: ?Sized> fmt::Debug for CallerObject<Trait> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} of the caller", std::any::type_name::<Trait>())
    }
}

impl<'de, Trait: ?Sized> Deserialize<'de> for CallerObject<Trait> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        // JSON carries only its number.
        let slot = u32::deserialize(deserializer)?;
        let port = held::reading_port("an object of the caller")?;
        Ok(Self {
            slot,
            port,
            implements: PhantomData,
        })
    }
}

/// Stands for the signatures of a trait where the fingerprint of a service is made.
#[doc(hidden)]
pub struct SignaturesOf<Trait: ?Sized>(PhantomData<fn(&Trait)>);

impl<Trait: ImplementedByCaller + ?Sized> TS for SignaturesOf<Trait> {
    type WithoutGenerics = Self;
    type OptionInnerType = Self;
    const SHAPE: u64 = Trait::SHAPE;

    fn name(_: &Config) -> String {
        Trait::INTERFACE.name.to_owned()
    }

    fn inline(cfg: &Config) -> String {
        Self::name(cfg)
    }

    fn visit_dependencies(visitor: &mut impl TypeVisitor) {
        Trait::visit_types(visitor);
    }
}
