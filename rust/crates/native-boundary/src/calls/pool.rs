//! Schedule exported futures on a native pool, a supplied executor or the Wasm port.

use std::{
    collections::VecDeque,
    future::Future,
    panic::{AssertUnwindSafe, catch_unwind},
    pin::Pin,
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicBool, AtomicU8, Ordering},
    },
    task::{Context, Poll, Wake, Waker},
};

use super::{Cancellation, Failure, Outcome, Reply, Settled, lost, settle};

type Work = Pin<Box<dyn Future<Output = (Result<Outcome, Failure>, Reply<'static>)> + Send>>;
type Deliver = Box<dyn FnOnce(Settled) + Send>;
/// Starts a future on an executor the exporting crate already has.
pub type Spawn = fn(Pin<Box<dyn Future<Output = ()> + Send>>);

pub(super) struct Task {
    /// Empty once finished or dropped.
    work: Mutex<Option<(Work, Deliver)>>,
    /// Keeps a task woken twice from being queued twice.
    queued: AtomicBool,
    /// `STARTED` and `CANCELLED`. One atomic decides which came first.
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
            queued: AtomicBool::new(false),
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

    /// Drop the work where it next awaits, or before it starts. Work that ends itself is only told.
    /// Returns whether it had started.
    pub(super) fn cancel(self: &Arc<Self>) -> bool {
        let before = self.stage.fetch_or(CANCELLED, Ordering::AcqRel);
        if let Some(cancellation) = &self.cancellation
            && before & STARTED != 0
        {
            cancellation.request();
            return true;
        }
        // The pool drops it, so code that runs on drop cannot block JavaScript.
        submit(self.clone());
        before & STARTED != 0
    }

    fn run(self: Arc<Self>) {
        // Cleared first: a wake during the poll must queue another one.
        self.queued.store(false, Ordering::Release);
        let mut work = self.work.lock().unwrap_or_else(PoisonError::into_inner);
        let before = self.stage.fetch_or(STARTED, Ordering::AcqRel);
        if before & CANCELLED != 0 && !(self.ends_itself() && before & STARTED != 0) {
            // A panic while dropping has nobody left to report to.
            let cancelled = work.take();
            drop(work);
            let _ = catch_unwind(AssertUnwindSafe(|| drop(cancelled)));
            return;
        }
        let Some((future, _)) = work.as_mut() else {
            return;
        };
        let waker = Waker::from(self.clone());
        let polled = catch_unwind(AssertUnwindSafe(|| {
            future.as_mut().poll(&mut Context::from_waker(&waker))
        }));
        let finished = match polled {
            Ok(Poll::Pending) => return,
            Ok(Poll::Ready((result, reply))) => settle(result, reply, self.withhold),
            Err(panic) => settle(Err(lost(&*panic)), Reply::detached(), self.withhold),
        };
        Self::finish(work, finished);
    }

    fn finish(mut work: std::sync::MutexGuard<'_, Option<(Work, Deliver)>>, finished: Settled) {
        // Take the only delivery right before dropping captures or reentering the port.
        let done = work.take();
        drop(work);
        if let Some((future, deliver)) = done {
            let _ = catch_unwind(AssertUnwindSafe(|| drop(future)));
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
        let failure = lost(&"the executor stopped");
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

struct Queue {
    waiting: VecDeque<Arc<Task>>,
    #[cfg(not(target_family = "wasm"))]
    idle: usize,
    #[cfg(not(target_family = "wasm"))]
    // Includes starts in flight. Reserve under the same lock as insertion so that
    // another failed start cannot refuse a call that still has a worker coming.
    threads: usize,
}

impl Queue {
    const fn new() -> Self {
        Self {
            waiting: VecDeque::new(),
            #[cfg(not(target_family = "wasm"))]
            idle: 0,
            #[cfg(not(target_family = "wasm"))]
            threads: 0,
        }
    }

    #[cfg(not(target_family = "wasm"))]
    fn reserve_worker(&mut self) -> bool {
        if self.idle >= self.waiting.len() {
            WAITING.notify_one();
            return false;
        }
        if self.threads >= limit() {
            return false;
        }
        self.threads += 1;
        true
    }
}

static QUEUE: Mutex<Queue> = Mutex::new(Queue::new());
#[cfg(not(target_family = "wasm"))]
static WAITING: std::sync::Condvar = std::sync::Condvar::new();

pub(super) fn submit(task: Arc<Task>) {
    if task.queued.swap(true, Ordering::AcqRel) {
        return;
    }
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
    if queue.reserve_worker() {
        drop(queue);
        let spawned = std::thread::Builder::new()
            .name("native-boundary".into())
            .spawn(serve);
        if spawned.is_err() {
            worker_start_failed(&QUEUE);
        }
    }
}

#[cfg(not(target_family = "wasm"))]
fn worker_start_failed(pool: &Mutex<Queue>) {
    let mut queue = pool.lock().unwrap_or_else(PoisonError::into_inner);
    queue.threads -= 1;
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
    loop {
        if let Some(task) = queue.waiting.pop_front() {
            drop(queue);
            task.run();
            queue = QUEUE.lock().unwrap_or_else(PoisonError::into_inner);
        } else {
            queue.idle += 1;
            queue = WAITING.wait(queue).unwrap_or_else(PoisonError::into_inner);
            queue.idle -= 1;
        }
    }
}

// The Wasm port has no pool workers. Draining the port drives its futures.
#[cfg(target_family = "wasm")]
pub(super) fn run_all() {
    loop {
        let task = QUEUE
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .waiting
            .pop_front();
        match task {
            Some(task) => task.run(),
            None => return,
        }
    }
}

#[cfg(all(test, not(target_family = "wasm")))]
mod tests {
    use super::*;
    use std::sync::mpsc;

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
            assert!(queue.reserve_worker());
        };
        for id in 0..3 {
            enqueue(id);
        }
        worker_start_failed(&pool);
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
        // A later pair of submissions can start again. One surviving worker
        // must still find both requests after the other start fails.
        enqueue(3);
        enqueue(4);
        worker_start_failed(&pool);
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
