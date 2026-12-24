//! Tells a running function that its caller wants it to stop.

use std::{
    future::poll_fn,
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
    task::{Poll, Waker},
};

/// Take this in a `pub async fn` that must clean up before it stops. The function is then never
/// dropped once it started, and its answer still reaches JavaScript.
///
/// It is also requested when the service closes for good, for example with a terminated worker.
/// Nobody receives the answer then.
#[derive(Clone, Default)]
pub struct Cancellation(Arc<State>);

#[derive(Default)]
struct State {
    /// Set while `waiting` is locked, so nobody can miss it between looking and waiting.
    requested: Arc<AtomicBool>,
    waiting: Mutex<Vec<Waker>>,
}

impl Cancellation {
    /// Whether to stop.
    pub fn is_requested(&self) -> bool {
        self.0.requested.load(Ordering::Acquire)
    }

    /// The same answer as a shared flag, for code that looks at one while it computes. Only read it:
    /// setting it wakes nobody.
    pub fn flag(&self) -> Arc<AtomicBool> {
        self.0.requested.clone()
    }

    /// Resolves when the function should stop. Several tasks can wait at once.
    pub async fn requested(&self) {
        poll_fn(|context| {
            let mut waiting = self.waiting();
            if self.is_requested() {
                return Poll::Ready(());
            }
            if !waiting.iter().any(|waker| waker.will_wake(context.waker())) {
                waiting.push(context.waker().clone());
            }
            Poll::Pending
        })
        .await;
    }

    pub(super) fn request(&self) {
        let waiting = {
            let mut waiting = self.waiting();
            self.0.requested.store(true, Ordering::Release);
            std::mem::take(&mut *waiting)
        };
        // Waking can run any code, so the lock is free again.
        waiting.into_iter().for_each(Waker::wake);
    }

    fn waiting(&self) -> MutexGuard<'_, Vec<Waker>> {
        self.0
            .waiting
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}
