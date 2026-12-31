//! Tells a running function that its caller wants it to stop.

use std::{
    collections::BTreeMap,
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
    waiting: Mutex<BTreeMap<u64, Waker>>,
}

// A task can await this signal in several branches. A waker identifies the
// executor, not the branch that must unregister when a race is lost.
struct Wait<'a> {
    stop: &'a Cancellation,
    key: Option<u64>,
}

impl Drop for Wait<'_> {
    fn drop(&mut self) {
        if let Some(key) = self.key
            && !self.stop.is_requested()
        {
            let retired = self.stop.waiting().remove(&key);
            drop(retired); // Waker destruction can reenter after the lock is free.
        }
    }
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
        let mut wait = Wait {
            stop: self,
            key: None,
        };
        poll_fn(|context| {
            if self.is_requested() {
                return Poll::Ready(());
            }
            // The executor owns clone and drop. Neither runs under our lock.
            let wake = context.waker().clone();
            let mut waiting = self.waiting();
            if self.is_requested() {
                return Poll::Ready(());
            }
            let key = *wait
                .key
                .get_or_insert_with(|| waiting.last_key_value().map_or(0, |(&last, _)| last + 1));
            let retired = waiting.insert(key, wake);
            drop(waiting);
            drop(retired);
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
        waiting.into_values().for_each(Waker::wake);
    }

    fn waiting(&self) -> MutexGuard<'_, BTreeMap<u64, Waker>> {
        self.0
            .waiting
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        sync::mpsc,
        task::{Context, Wake},
    };

    struct Notify(mpsc::Sender<()>);
    impl Wake for Notify {
        fn wake(self: Arc<Self>) {
            self.0.send(()).unwrap();
        }
    }

    #[test]
    fn only_live_waits_keep_their_latest_executor() {
        let stop = Cancellation::default();
        let (old, retired) = mpsc::channel();
        let (new, live) = mpsc::channel();
        let mut moved = std::pin::pin!(stop.requested());
        let mut dropped = Box::pin(stop.requested());
        {
            let waker = Waker::from(Arc::new(Notify(old)));
            let mut context = Context::from_waker(&waker);
            assert!(moved.as_mut().poll(&mut context).is_pending());
            assert!(dropped.as_mut().poll(&mut context).is_pending());
        }
        let waker = Waker::from(Arc::new(Notify(new)));
        let mut context = Context::from_waker(&waker);
        assert!(moved.as_mut().poll(&mut context).is_pending());
        drop(dropped);
        // The channel closes when the last stale waker is released, before any stop.
        assert_eq!(retired.try_recv(), Err(mpsc::TryRecvError::Disconnected));
        stop.request();
        assert_eq!(live.try_recv(), Ok(()));
        assert!(moved.as_mut().poll(&mut context).is_ready());
    }
}
