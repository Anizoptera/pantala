//! Schedule exported futures on a native pool, a supplied executor or the Wasm port.

use std::{
    collections::VecDeque,
    future::Future,
    pin::Pin,
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicU8, Ordering},
    },
    task::{Context, Poll, Wake, Waker},
};

#[cfg(not(target_family = "wasm"))]
use super::lost;
use super::{Cancellation, Failure, Outcome, Reply, Settled, contained, let_go, settle};

type Work = Pin<Box<dyn Future<Output = (Result<Outcome, Failure>, Reply<'static>)> + Send>>;
type Deliver = Box<dyn FnOnce(Settled) + Send>;
/// Starts a future on an executor the exporting crate already has.
pub type Spawn = fn(Pin<Box<dyn Future<Output = ()> + Send>>);

pub(super) struct Task {
    /// Empty once finished or dropped.
    work: Mutex<Option<(Work, Deliver)>>,
    /// One transition orders cancellation against first entry and wakes against handoff.
    stage: AtomicU8,
    /// Only native builds delegate polling to a supplied executor.
    #[cfg_attr(target_family = "wasm", expect(dead_code))]
    spawn: Option<Spawn>,
    /// Whether JavaScript learns why it failed.
    withhold: bool,
    /// Set for work that is told to stop and never dropped once it started.
    cancellation: Option<Cancellation>,
}

const STARTED: u8 = 1;
const CANCELLED: u8 = 2;
const NOTIFIED: u8 = 4;
// Only Pending relinquishes the claim. A completed or discarded turn
// keeps it, so even a waker retained past delivery cannot schedule work.
const CLAIMED: u8 = 8;

// The action owns the only wakeup needed after the port records its decision.
pub(super) enum CancellationAction {
    Discard(Arc<Task>),
    RequestCleanup(Cancellation),
    Interrupt(Arc<Task>),
}

impl CancellationAction {
    pub(super) fn wake(self) {
        match self {
            Self::RequestCleanup(stop) => stop.request(),
            // Destructors belong to the executor, even before first poll.
            Self::Discard(task) | Self::Interrupt(task) => submit(task),
        }
    }
}

impl Task {
    pub(super) fn new(
        work: Work,
        deliver: Deliver,
        spawn: Option<Spawn>,
        withhold: bool,
        cancellation: Option<Cancellation>,
    ) -> Arc<Self> {
        Arc::new(Self {
            work: Mutex::new(Some((work, deliver))),
            stage: AtomicU8::new(0),
            spawn,
            withhold,
            cancellation,
        })
    }

    /// Whether it still answers after it was cancelled.
    pub(super) fn ends_itself(&self) -> bool {
        self.cancellation.is_some()
    }

    /// Decide who won first entry under the port lock. The executor may
    /// reenter the port, so return the wakeup for use after unlocking.
    pub(super) fn cancel(self: &Arc<Self>) -> CancellationAction {
        if self.stage.fetch_or(CANCELLED, Ordering::AcqRel) & STARTED == 0 {
            CancellationAction::Discard(self.clone())
        } else if let Some(stop) = &self.cancellation {
            CancellationAction::RequestCleanup(stop.clone())
        } else {
            CancellationAction::Interrupt(self.clone())
        }
    }

    fn run(self: Arc<Self>) {
        // Consume this wake and claim the poll together. A wake from inside
        // the future must never park another worker on its own work lock.
        #[allow(
            deprecated,
            reason = "its new name does not exist in the oldest Rust we promise"
        )]
        let before = self
            .stage
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |state| {
                Some((state & !NOTIFIED) | STARTED | CLAIMED)
            })
            .unwrap_or_else(|unchanged| unchanged);
        let mut work = self.work.lock().unwrap_or_else(PoisonError::into_inner);
        if before & CANCELLED != 0 && !(self.ends_itself() && before & STARTED != 0) {
            let cancelled = work.take();
            drop(work);
            let_go(cancelled);
            return;
        }
        let Some((future, _)) = work.as_mut() else {
            return;
        };
        let waker = Waker::from(self.clone());
        let polled = contained(|| Ok(future.as_mut().poll(&mut Context::from_waker(&waker))));
        let finished = match polled {
            Ok(Poll::Pending) => {
                drop(work);
                // Earlier wakes left us the handoff. Later wakes enqueue for
                // themselves. The atomic order picks exactly one submitter.
                if self.stage.fetch_and(!CLAIMED, Ordering::AcqRel) & NOTIFIED != 0 {
                    enqueue(self);
                }
                return;
            }
            Ok(Poll::Ready((result, reply))) => settle(result, reply, self.withhold),
            Err(failure) => settle(Err(failure), Reply::detached(), self.withhold),
        };
        Self::finish(work, finished);
    }

    fn finish(mut work: std::sync::MutexGuard<'_, Option<(Work, Deliver)>>, finished: Settled) {
        // Take the only delivery right before dropping captures or reentering the port.
        let done = work.take();
        drop(work);
        if let Some((future, deliver)) = done {
            let_go(future);
            deliver(finished);
        }
    }

    #[cfg(not(target_family = "wasm"))]
    fn finish_without_polling(&self, failure: Failure) {
        let work = self.work.lock().unwrap_or_else(PoisonError::into_inner);
        Self::finish(work, settle(Err(failure), Reply::detached(), false));
    }
}

/// One turn of a task on somebody else's executor.
#[cfg(not(target_family = "wasm"))]
struct Turn(Option<Arc<Task>>);

#[cfg(not(target_family = "wasm"))]
impl Drop for Turn {
    fn drop(&mut self) {
        // The executor shut down before it got here. Answer, or the promise would wait forever.
        let Some(task) = self.0.take() else { return };
        let failure = lost("the executor stopped");
        task.finish_without_polling(if task.withhold {
            failure.withheld()
        } else {
            failure
        });
    }
}

impl Wake for Task {
    fn wake(self: Arc<Self>) {
        submit(self);
    }
}

/// The worker to call once the queue is unlocked. Woken earlier it would only wait for the lock.
#[cfg(not(target_family = "wasm"))]
#[derive(Debug, PartialEq)]
enum Called {
    Nobody,
    Idle,
    New,
}

#[cfg(not(target_family = "wasm"))]
impl Called {
    fn come(self) {
        match self {
            Self::Nobody => {}
            Self::Idle => WAITING.notify_one(),
            Self::New => {
                let started = std::thread::Builder::new()
                    .name("native-boundary".into())
                    .spawn(serve);
                if started.is_err() {
                    worker_start_failed(&QUEUE);
                }
            }
        }
    }
}

struct Queue {
    waiting: VecDeque<Arc<Task>>,
    #[cfg(not(target_family = "wasm"))]
    idle: usize,
    #[cfg(not(target_family = "wasm"))]
    // Includes starts in flight. Reserve under the same lock as insertion so that
    // another failed start cannot refuse a call that still has a worker coming.
    threads: usize,
    /// A worker was woken or started and has not looked at the queue yet. It calls the next one if
    /// more is left. Waking one for every call made them fight over this lock.
    #[cfg(not(target_family = "wasm"))]
    coming: bool,
}

impl Queue {
    const fn new() -> Self {
        Self {
            waiting: VecDeque::new(),
            #[cfg(not(target_family = "wasm"))]
            idle: 0,
            #[cfg(not(target_family = "wasm"))]
            threads: 0,
            #[cfg(not(target_family = "wasm"))]
            coming: false,
        }
    }

    /// Pick one more worker if something waits.
    #[cfg(not(target_family = "wasm"))]
    fn call_worker(&mut self) -> Called {
        if self.coming || self.waiting.is_empty() {
            return Called::Nobody;
        }
        let called = if self.idle != 0 {
            Called::Idle
        } else if self.threads < limit() {
            self.threads += 1;
            Called::New
        } else {
            return Called::Nobody;
        };
        self.coming = true;
        called
    }
}

static QUEUE: Mutex<Queue> = Mutex::new(Queue::new());
#[cfg(not(target_family = "wasm"))]
static WAITING: std::sync::Condvar = std::sync::Condvar::new();

pub(super) fn submit(task: Arc<Task>) {
    let before = task.stage.fetch_or(NOTIFIED, Ordering::AcqRel);
    if before & (NOTIFIED | CLAIMED) == 0 {
        enqueue(task);
    }
}

fn enqueue(task: Arc<Task>) {
    #[cfg(not(target_family = "wasm"))]
    if let Some(spawn) = task.spawn {
        let mut turn = Turn(Some(task));
        return spawn(Box::pin(async move {
            if let Some(task) = turn.0.take() {
                task.run();
            }
        }));
    }
    let mut queue = QUEUE.lock().unwrap_or_else(PoisonError::into_inner);
    queue.waiting.push_back(task);
    #[cfg(not(target_family = "wasm"))]
    {
        let called = queue.call_worker();
        drop(queue);
        called.come();
    }
}

#[cfg(not(target_family = "wasm"))]
fn worker_start_failed(pool: &Mutex<Queue>) {
    let mut queue = pool.lock().unwrap_or_else(PoisonError::into_inner);
    queue.threads -= 1;
    queue.coming = false;
    // Workers never retire. Zero means no worker has ever polled these calls and
    // no other start can still take them. A later submission gets a fresh queue.
    if queue.threads != 0 {
        return;
    }
    let waiting = std::mem::take(&mut queue.waiting);
    drop(queue);
    for task in waiting {
        // A public capacity error contains no producer details. Blaming the arguments
        // under `withhold` would send the caller looking for a type error.
        task.finish_without_polling(super::refused("no worker could start. Try again later"));
    }
}

/// A function may block, so allow more threads than cores before others have to wait.
#[cfg(not(target_family = "wasm"))]
fn limit() -> usize {
    static LIMIT: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    *LIMIT.get_or_init(|| 4 * std::thread::available_parallelism().map_or(4, usize::from))
}

#[cfg(not(target_family = "wasm"))]
fn serve() {
    let mut queue = QUEUE.lock().unwrap_or_else(PoisonError::into_inner);
    queue.coming = false;
    loop {
        if let Some(task) = queue.waiting.pop_front() {
            // Before the work, because that can block.
            let called = queue.call_worker();
            drop(queue);
            called.come();
            task.run();
            queue = QUEUE.lock().unwrap_or_else(PoisonError::into_inner);
        } else {
            queue.idle += 1;
            queue = WAITING.wait(queue).unwrap_or_else(PoisonError::into_inner);
            queue.idle -= 1;
            queue.coming = false;
        }
    }
}

// The Wasm port has no pool workers. Draining the port drives its futures.
#[cfg(target_family = "wasm")]
pub(super) fn run_one() -> bool {
    let task = QUEUE
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .waiting
        .pop_front();
    // Poll outside the lock. A future can put itself straight back on the queue.
    if let Some(task) = task {
        task.run();
        return !QUEUE
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .waiting
            .is_empty();
    }
    false
}

// Nobody polls after the last port closed.
#[cfg(target_family = "wasm")]
pub(super) fn run_all() {
    while run_one() {}
}

#[cfg(all(test, not(target_family = "wasm")))]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn wakes_only_schedule_one_successor_for_pending_work() {
        // Control the supplied executor. Count turns at submission, including
        // turns that would block on the running task before reaching poll.
        type Job = Pin<Box<dyn Future<Output = ()> + Send>>;
        thread_local!(static TURNS: std::cell::RefCell<VecDeque<Job>> = const { std::cell::RefCell::new(VecDeque::new()) });
        let (sent, received) = mpsc::channel();
        let mut first = true;
        let task = Task::new(
            Box::pin(std::future::poll_fn(move |cx| {
                cx.waker().wake_by_ref();
                cx.waker().wake_by_ref();
                sent.send(TURNS.with_borrow(VecDeque::len)).unwrap();
                if std::mem::take(&mut first) {
                    Poll::Pending
                } else {
                    Poll::Ready((Ok(Outcome::Value), Reply::detached()))
                }
            })),
            Box::new(|_| {}),
            Some(|job| TURNS.with_borrow_mut(|turns| turns.push_back(job))),
            false,
            None,
        );
        submit(task.clone());
        for _ in 0..2 {
            let mut turn = TURNS.with_borrow_mut(VecDeque::pop_front).unwrap();
            assert!(
                turn.as_mut()
                    .poll(&mut Context::from_waker(Waker::noop()))
                    .is_ready()
            );
        }
        task.wake();
        assert_eq!(received.try_iter().collect::<Vec<_>>(), [0, 0]);
        assert_eq!(TURNS.with_borrow(VecDeque::len), 0);
    }

    // Only one worker comes at a time. If it did not call the next one, calls that wait for each
    // other would never all run.
    #[test]
    fn blocked_calls_do_not_hold_up_the_others() {
        let together = Arc::new(std::sync::Barrier::new(4));
        let (answers, received) = mpsc::channel();
        for _ in 0..4 {
            let (together, answers) = (together.clone(), answers.clone());
            submit(Task::new(
                Box::pin(async move {
                    together.wait();
                    (Ok(Outcome::Value), Reply::detached())
                }),
                Box::new(move |_| answers.send(()).unwrap()),
                None,
                false,
                None,
            ));
        }
        for _ in 0..4 {
            let frozen = std::time::Duration::from_secs(20);
            received.recv_timeout(frozen).expect("a call never ran");
        }
    }

    #[test]
    fn last_failed_start_answers_every_waiter_without_polling() {
        // Hold worker starts in flight without exhausting the machine's threads.
        let pool = Arc::new(Mutex::new(Queue::new()));
        let (answers, received) = mpsc::channel();
        let polls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let enqueue = |id| {
            let entered = polls.clone();
            let answers = answers.clone();
            let owner = Arc::downgrade(&pool);
            let task = Task::new(
                Box::pin(async move {
                    entered.fetch_add(1, Ordering::Relaxed);
                    (Ok(Outcome::Value), Reply::detached())
                }),
                Box::new(move |result| {
                    // Delivery can reenter submission.
                    assert!(owner.upgrade().unwrap().try_lock().is_ok());
                    answers
                        .send((id, result.outcome as u8, result.bytes))
                        .unwrap();
                }),
                None,
                id == 1,
                None,
            );
            let mut queue = pool.lock().unwrap();
            queue.waiting.push_back(task);
            queue.call_worker()
        };
        // One worker is on its way, so nobody starts another for these.
        let first = [Called::New, Called::Nobody, Called::Nobody];
        assert_eq!([0, 1, 2].map(enqueue), first);
        // It arrives and calls the next. That start fails, and the first still finds them.
        pool.lock().unwrap().coming = false;
        assert_eq!(pool.lock().unwrap().call_worker(), Called::New);
        worker_start_failed(&pool);
        assert_eq!(pool.lock().unwrap().waiting.len(), 3);
        assert!(received.try_recv().is_err());
        worker_start_failed(&pool);
        let replies: Vec<_> = received.try_iter().collect();
        assert_eq!((polls.load(Ordering::Relaxed), replies.len()), (0, 3));
        for (expected, (id, outcome, reason)) in replies.into_iter().enumerate() {
            assert_eq!(id, expected);
            assert_eq!(outcome, Outcome::Refused as u8);
            assert!(String::from_utf8(reason).unwrap().contains("worker"));
        }
        // Later submissions start again.
        assert_eq!([3, 4].map(enqueue), [Called::New, Called::Nobody]);
        std::thread::spawn(move || {
            loop {
                let Some(task) = pool.lock().unwrap().waiting.pop_front() else {
                    break;
                };
                task.run();
            }
        })
        .join()
        .unwrap();
        assert_eq!(polls.load(Ordering::Relaxed), 2);
        let completed: Vec<_> = received
            .try_iter()
            .map(|(id, outcome, _)| (id, outcome))
            .collect();
        assert_eq!(
            completed,
            [(3, Outcome::Value as u8), (4, Outcome::Value as u8)]
        );
    }
}
