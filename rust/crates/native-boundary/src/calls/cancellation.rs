//! Tells a running function that its caller wants it to stop.

use std::{
    future::poll_fn,
    sync::{Arc, Mutex, PoisonError},
    task::{Poll, Waker},
};

/// Take this in a `pub async fn` that must clean up before it stops. The function is then never
/// dropped once it started, and its answer still reaches JavaScript.
///
/// It is also requested when the service closes for good, for example with a terminated worker.
/// Nobody receives the answer then.
#[derive(Clone, Default)]
pub struct Cancellation(Arc<Mutex<State>>);

#[derive(Default)]
struct State {
    requested: bool,
    waiting: Vec<Waker>,
}

impl Cancellation {
    /// Whether to stop.
    pub fn is_requested(&self) -> bool {
        self.state(|state| state.requested)
    }

    /// Resolves when the function should stop. Several tasks can wait at once.
    pub async fn requested(&self) {
        poll_fn(|context| {
            self.state(|state| {
                if state.requested {
                    return Poll::Ready(());
                }
                if !state
                    .waiting
                    .iter()
                    .any(|waker| waker.will_wake(context.waker()))
                {
                    state.waiting.push(context.waker().clone());
                }
                Poll::Pending
            })
        })
        .await;
    }

    pub(super) fn request(&self) {
        let waiting = self.state(|state| {
            state.requested = true;
            std::mem::take(&mut state.waiting)
        });
        // Waking can run any code, so the lock is free again.
        waiting.into_iter().for_each(Waker::wake);
    }

    fn state<T>(&self, read: impl FnOnce(&mut State) -> T) -> T {
        read(&mut self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}
