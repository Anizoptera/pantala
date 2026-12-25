//! Runs exported `async fn`s away from the JavaScript thread. A function can block its thread or
//! await, whichever suits it.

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
    /// Where it runs instead of on our own threads. WebAssembly has one thread and runs it there.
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
            let _ = catch_unwind(AssertUnwindSafe(|| drop(work.take())));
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
        let done = work.take();
        drop(work);
        if let Some((future, deliver)) = done {
            let _ = catch_unwind(AssertUnwindSafe(|| drop(future)));
            deliver(finished);
        }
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
        let work = task
            .work
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take();
        if let Some((_, deliver)) = work {
            deliver(settle(
                Err(lost(&"the executor stopped")),
                Reply::detached(),
                task.withhold,
            ));
        }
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
    threads: usize,
}

static QUEUE: Mutex<Queue> = Mutex::new(Queue {
    waiting: VecDeque::new(),
    #[cfg(not(target_family = "wasm"))]
    idle: 0,
    #[cfg(not(target_family = "wasm"))]
    threads: 0,
});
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
    if queue.idle >= queue.waiting.len() {
        WAITING.notify_one();
    } else if queue.threads < limit() {
        queue.threads += 1;
        drop(queue);
        let spawned = std::thread::Builder::new()
            .name("native-boundary".into())
            .spawn(serve);
        if spawned.is_err() {
            let mut queue = QUEUE.lock().unwrap_or_else(PoisonError::into_inner);
            queue.threads -= 1;
            // Other threads will get to it. With none, block this one instead of never answering.
            let stranded = (queue.threads == 0)
                .then(|| queue.waiting.pop_back())
                .flatten();
            drop(queue);
            if let Some(task) = stranded {
                task.run();
            }
        }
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

/// WebAssembly has one thread, so work runs when JavaScript drains the port.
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
