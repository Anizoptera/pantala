//! Waiting for the answer to a question, and the short looks that save waking a thread.

use std::{
    future::Future,
    pin::Pin,
    sync::{Arc, OnceLock, atomic::Ordering},
    task::{Context, Poll},
    thread,
    time::{Duration, Instant},
};

use super::{Answer, Delivery, Event, Port, State, unpoisoned};

/// Resolves when JavaScript answered.
pub(in crate::calls) struct Asking {
    pub(super) port: Arc<Port>,
    pub(super) id: u32,
    /// Not polled yet.
    pub(super) fresh: bool,
    /// Tell the caller when this is dropped without an answer.
    pub(super) withdraws: bool,
}

/// How long JavaScript stays for the reaction to its answer. The event loop stands still meanwhile,
/// so this is no longer than one wakeup costs. A future that is awake reacts within a microsecond.
pub(super) const REACTION: Duration = Duration::from_micros(10);
/// How long a worker watches for the answer to its only question before it sleeps. Long enough to
/// wake JavaScript for the first one. The following answers take a microsecond or two.
const PROMPT_ANSWER: Duration = Duration::from_micros(50);

/// On one core the thread we wait for could not run while we look. WebAssembly has no other thread.
pub(super) fn can_watch() -> bool {
    static CORES: OnceLock<bool> = OnceLock::new();
    !cfg!(target_family = "wasm")
        && *CORES.get_or_init(|| thread::available_parallelism().is_ok_and(|cores| cores.get() > 1))
}

/// Look for something another thread is about to do.
pub(super) fn watch(at_most: Duration, happened: impl Fn() -> bool) {
    let start = Instant::now();
    while !happened() && start.elapsed() < at_most {
        std::hint::spin_loop();
    }
}

impl Future for Asking {
    type Output = Answer;

    fn poll(self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<Answer> {
        let Self {
            port, id, fresh, ..
        } = self.get_mut();
        // Executor hooks can reenter this port. Clone and drop outside the lock.
        let waker = context.waker().clone();
        let mut state = unpoisoned(&port.state);
        let unanswered = |state: &State| {
            let question = state.questions.get(id);
            question.is_some_and(|it| !matches!(it.delivery, Delivery::Delivered(Some(_))))
        };
        // Several questions travel together. Eight watching workers took twice as long as sleeping
        // ones and three times the CPU.
        if std::mem::take(fresh) && state.questions.len() == 1 && unanswered(&state) && can_watch()
        {
            let seen = port.answers.load(Ordering::Relaxed);
            drop(state);
            watch(PROMPT_ANSWER, || {
                port.answers.load(Ordering::Acquire) != seen
            });
            state = unpoisoned(&port.state);
        }
        let Some(question) = state.questions.get_mut(id) else {
            return Poll::Ready(Err("the service is closed".into()));
        };
        if let Delivery::Delivered(reply) = &mut question.delivery
            && let Some(answer) = reply.take()
        {
            state.questions.remove(id);
            return Poll::Ready(answer);
        }
        let previous = question.waker.replace(waker);
        drop(state);
        drop(previous);
        Poll::Pending
    }
}

impl Drop for Asking {
    fn drop(&mut self) {
        let mut state = unpoisoned(&self.port.state);
        let Some(question) = state.questions.remove(&self.id) else {
            return;
        };
        let unread = match question.delivery {
            Delivery::Queued => state.events.withdraw(self.id),
            Delivery::Delivered(None) if self.withdraws => {
                self.port.announce(&mut state, Event::Withdrawn(self.id));
                None
            }
            Delivery::Delivered(_) => None,
        };
        // Undelivered handles release through this same port.
        drop(state);
        drop(unread);
    }
}
