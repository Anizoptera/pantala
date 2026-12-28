//! What outlives one call: objects JavaScript holds, answers that come later and questions to
//! JavaScript. All of it belongs to a port, and one opened service owns one port.

use std::{
    any::Any,
    cell::RefCell,
    collections::{HashMap, HashSet, VecDeque},
    future::Future,
    pin::Pin,
    sync::{
        Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError, Weak,
        atomic::{AtomicBool, AtomicU32, Ordering},
    },
    task::{Context, Poll, Waker},
    thread::{self, ThreadId},
    time::{Duration, Instant},
};

use super::{Cancellation, Failure, Outcome, Reply, Settled, held::Given, pool, refused};

#[cfg(test)]
mod tests;

/// Tells JavaScript to drain the port. It carries nothing, so a host can merge several.
type Signal = extern "C" fn();
/// Runs a JavaScript function on this thread. It collects its arguments and leaves its answer
/// through the service's own entry.
type Invoke = extern "C" fn(slot: u32, length: u32);

/// A WebAssembly module gets the function as an import, because it has no address.
#[cfg(target_family = "wasm")]
mod imported {
    #[link(wasm_import_module = "native_boundary")]
    unsafe extern "C" {
        pub(super) safe fn invoke(slot: u32, length: u32);
    }
}

/// What one opened service left with Rust.
pub struct Port {
    state: Mutex<State>,
    /// Wakes the host thread that waits where a signal cannot cross threads.
    ready: Condvar,
    /// JavaScript looks at the queue right now and needs no wakeup. This and the count change only
    /// under the lock, but whoever watches them does not take it.
    watched: AtomicBool,
    answers: AtomicU32,
    /// The thread whose end closes the port and which alone runs synchronous callbacks. Java calls
    /// from any thread and closes the port itself, so there is none. It also has whole numbers of
    /// 64 bits.
    home: Option<ThreadId>,
}

#[derive(Default)]
struct State {
    closed: bool,
    signal: Option<Signal>,
    invoke: Option<Invoke>,
    /// Counts up and is never reused while the port lives, so a stale number finds nothing.
    last_id: u32,
    events: Events,
    /// Set when the queue stops being empty or a call was cancelled, until the waiting thread
    /// noticed.
    rung: bool,
    tasks: HashMap<u32, Arc<pool::Task>>,
    /// Cancelled calls whose work has not ended and whose place JavaScript still holds.
    leaving: HashSet<u32>,
    objects: HashMap<u32, Arc<dyn Any + Send + Sync>>,
    questions: HashMap<u32, Question>,
}

// Move the producer's allocation through the queue. Packing under the
// mutex makes every peer wait for a copy even if JS cancels before delivery.
enum Event {
    Answer {
        id: u32,
        required: bool,
        reply: Settled,
    },
    Question {
        id: u32,
        slot: u32,
        bytes: Vec<u8>,
        given: Given,
    },
    Stopped(u32),
}

impl Event {
    fn id(&self) -> u32 {
        match self {
            Self::Answer { id, .. } | Self::Question { id, .. } | Self::Stopped(id) => *id,
        }
    }

    // Never withdraw a stop receipt or an answer that reports the effects of cooperative cleanup.
    fn removable(&self) -> bool {
        matches!(
            self,
            Self::Answer {
                required: false,
                ..
            } | Self::Question { .. }
        )
    }

    fn write(self, target: &mut Reply<'_>) {
        let (kind, outcome, id, slot, bytes, given) = match self {
            Self::Answer { id, reply, .. } => (
                DONE,
                reply.outcome as u8,
                id,
                None,
                reply.bytes,
                reply.given,
            ),
            Self::Question {
                id,
                slot,
                bytes,
                given,
            } => (ASKED, 0, id, Some(slot), bytes, given),
            Self::Stopped(id) => (STOPPED, 0, id, None, Vec::new(), Given::default()),
        };
        let mut header = [0; 12];
        header[0] = kind;
        header[1] = outcome;
        header[4..8].copy_from_slice(&id.to_le_bytes());
        let used = if let Some(slot) = slot {
            header[8..].copy_from_slice(&slot.to_le_bytes());
            12
        } else {
            8
        };
        // A large event already owns its payload. Keep it intact until
        // collection instead of copying it just to prepend the header.
        if used + bytes.len() > target.buffer.len() {
            target.length = used + bytes.len();
            target.prefix = header;
            target.spilled = bytes;
        } else {
            target.bytes(&header[..used]);
            target.bytes(&bytes);
        }
        // Only a successful handoff through answer() commits the handles.
        target.given = given;
    }
}

#[derive(Default)]
struct Question {
    delivery: Delivery,
    waker: Option<Waker>,
}

#[derive(Default)]
enum Delivery {
    #[default]
    Queued,
    Delivered(Option<Answer>),
}

/// What a JavaScript function returned.
#[derive(Default)]
pub(super) struct Returned {
    pub(super) json: Vec<u8>,
    /// The objects it names. JavaScript can close or forget them before anybody reads this.
    pub(super) objects: Vec<NamedObject>,
}

/// An object and its number.
pub(super) type NamedObject = (u32, Arc<dyn Any + Send + Sync>);

/// The answer of a JavaScript function, or the message it threw.
pub(super) type Answer = Result<Returned, String>;

/// First byte of an event.
pub(super) const DONE: u8 = 1;
pub(super) const ASKED: u8 = 2;
pub(super) const STOPPED: u8 = 3;
/// Beside the status of an answer: JavaScript takes the next event with it.
pub(super) const STAY: u8 = 2;
/// Beside the status of an answer: the numbers of its objects follow, and how many.
pub(super) const NAMES: u8 = 4;

/// What JavaScript learns when it cancels a call.
pub(super) struct Stopped {
    /// Whether the function may have taken effect.
    pub(super) started: bool,
    /// Whether its work still holds something. An event follows once it let go of everything.
    pub(super) runs_on: bool,
}

/// Lives inside the work of one call. A cancelled promise rejects at once, but a function that is
/// computing runs on. Giving its place away then would let more run at once than the limit allows.
struct Occupied {
    port: Weak<Port>,
    id: u32,
}

impl Drop for Occupied {
    fn drop(&mut self) {
        let Some(port) = self.port.upgrade() else {
            return;
        };
        let mut state = unpoisoned(&port.state);
        if state.leaving.remove(&self.id) {
            port.announce(&mut state, Event::Stopped(self.id));
        }
    }
}

fn unpoisoned<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    // No user code runs under these locks, so a panic cannot leave them half changed.
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Default)]
struct Ports {
    last_id: u32,
    open: HashMap<u32, Arc<Port>>,
}

fn ports() -> MutexGuard<'static, Ports> {
    static PORTS: OnceLock<Mutex<Ports>> = OnceLock::new();
    unpoisoned(PORTS.get_or_init(Mutex::default))
}

/// Closes the ports of a thread that ended without closing them, such as a terminated worker.
#[derive(Default)]
struct Owned(Vec<u32>);

impl Drop for Owned {
    fn drop(&mut self) {
        for id in self.0.drain(..) {
            close(id);
        }
    }
}

thread_local!(static OWNED: RefCell<Owned> = RefCell::default());

/// How long a thread that its host may end stays inside Rust. Ending it takes this long at most, and
/// an idle one costs four short wakes a second.
const LOOK_UP: Duration = Duration::from_millis(250);

/// Port numbers share a `u32` with the call number.
pub(super) const PORT_BITS: u32 = 20;

fn address(request: &[u8]) -> Result<usize, Failure> {
    let bytes = request.first_chunk::<8>();
    let bytes = bytes.ok_or_else(|| refused("the address is incomplete"))?;
    Ok(u64::from_le_bytes(*bytes) as usize)
}

/// Open a port and return its number. The request holds the address of its signal, or zero where
/// the host waits instead. Another byte of one means that every thread of the host may use it.
pub(super) fn open(request: &[u8]) -> Result<u32, Failure> {
    super::loaded::keep();
    let home = (request.get(8) != Some(&1)).then(|| thread::current().id());
    let port = Port {
        state: Mutex::new(State {
            // SAFETY: the TypeScript runtime passes a callback of this type and keeps it alive
            // until `close` returned.
            signal: unsafe { std::mem::transmute::<usize, Option<Signal>>(address(request)?) },
            #[cfg(target_family = "wasm")]
            invoke: Some(imported::invoke),
            ..State::default()
        }),
        ready: Condvar::new(),
        watched: AtomicBool::new(false),
        answers: AtomicU32::new(0),
        home,
    };
    let mut ports = ports();
    if ports.open.len() + 1 >= 1 << PORT_BITS {
        return Err(refused("too many open services. Close some"));
    }
    let id = loop {
        ports.last_id = (ports.last_id + 1) % (1 << PORT_BITS);
        if ports.last_id != 0 && !ports.open.contains_key(&ports.last_id) {
            break ports.last_id;
        }
    };
    ports.open.insert(id, Arc::new(port));
    drop(ports);
    if home.is_some() {
        OWNED.with_borrow_mut(|owned| owned.0.push(id));
    }
    Ok(id)
}

// Addons hide function addresses. Bind a waiter to the live allocation
// without disclosing its address or storing another ID. The registry's
// random hash seed is local to this loaded copy.
#[cfg(not(target_family = "wasm"))]
pub(super) fn fingerprint(id: u32) -> f64 {
    use std::hash::BuildHasher;
    let ports = ports();
    let Some(port) = ports.open.get(&id) else {
        return f64::NAN;
    };
    let hash = ports.open.hasher().hash_one(Arc::as_ptr(port));
    (hash >> 11) as f64
}

pub(super) fn find(id: u32) -> Option<Arc<Port>> {
    ports().open.get(&id).cloned()
}

/// Release everything the port holds. No signal is sent once this returned.
pub(super) fn close(id: u32) {
    let Some(port) = ports().open.remove(&id) else {
        return;
    };
    let _ = OWNED.try_with(|owned| {
        if let Ok(mut owned) = owned.try_borrow_mut() {
            owned.0.retain(|other| *other != id);
        }
    });
    let left = std::mem::replace(
        &mut *unpoisoned(&port.state),
        State {
            closed: true,
            ..State::default()
        },
    );
    port.ready.notify_all();
    for task in left.tasks.into_values() {
        task.cancel().wake();
    }
    for question in left.questions.into_values() {
        if let Some(waker) = question.waker {
            waker.wake();
        }
    }
    // Objects can run any code while they are dropped, so no lock is held here.
    // The Wasm instance has no worker. Closing before the next JS microtask
    // removes the only port that could drive queued cancellation drops.
    #[cfg(target_family = "wasm")]
    pool::run_all();
}

#[derive(Default)]
struct Events {
    /// The numbers in order of arrival. One that was withdrawn stays until the queue passes it.
    order: VecDeque<u32>,
    waiting: HashMap<u32, Event>,
}

impl Events {
    /// Returns whether the reader has to be woken.
    fn enqueue(&mut self, event: Event) -> bool {
        if self.waiting.is_empty() {
            self.order.clear();
        }
        self.order.push_back(event.id());
        self.waiting.insert(event.id(), event);
        self.waiting.len() == 1
    }

    fn pop(&mut self) -> Option<Event> {
        loop {
            let id = self.order.pop_front()?;
            if let Some(event) = self.waiting.remove(&id) {
                return Some(event);
            }
        }
    }

    fn withdraw(&mut self, id: u32) -> Option<Event> {
        if self.waiting.get(&id)?.removable() {
            self.waiting.remove(&id)
        } else {
            None
        }
    }
}

impl State {
    fn next_id(&mut self) -> u32 {
        self.last_id = self
            .last_id
            .checked_add(1)
            .expect("a service made 2^32 calls. Reopen it");
        self.last_id
    }

    fn wake_waiter(&mut self, ready: &Condvar) {
        // The sole waiter clears this bit under the same lock. Until then
        // one wake covers both queued events and cancellation.
        if !self.rung {
            self.rung = true;
            ready.notify_one();
        }
    }
}

impl Port {
    fn announce(&self, state: &mut State, event: Event) {
        // JavaScript drains until the queue is empty, so only the first event needs a signal.
        if !state.events.enqueue(event) {
            return;
        }
        if self.watched.swap(false, Ordering::Release) {
            return;
        }
        if let Some(signal) = state.signal {
            signal();
        }
        state.wake_waiter(&self.ready);
    }

    /// Whether the host would round an integer above 2^53.
    pub(super) fn rounds(&self) -> bool {
        self.home.is_some()
    }

    pub(super) fn connect(&self, request: &[u8]) -> Result<(), Failure> {
        // SAFETY: the TypeScript runtime passes a callback of this type and keeps it alive until
        // `close` returned.
        let invoke = unsafe { std::mem::transmute::<usize, Option<Invoke>>(address(request)?) };
        unpoisoned(&self.state).invoke = invoke;
        Ok(())
    }

    /// Take the oldest event.
    pub(super) fn next(&self, reply: &mut Reply<'_>) -> bool {
        // Dequeue and withdrawal compete for the same handles. Once dequeued
        // only the outgoing reply may transfer or release them.
        let event = loop {
            let mut state = unpoisoned(&self.state);
            let Some(event) = state.events.pop() else {
                return false;
            };
            if let Event::Question { id, .. } = event {
                let Some(question) = state.questions.get_mut(&id) else {
                    drop(state);
                    continue;
                };
                question.delivery = Delivery::Delivered(None);
            }
            break event;
        };
        event.write(reply);
        true
    }

    /// Block until the queue stops being empty or a call was cancelled. For the thread that stands
    /// in for a signal. With `looks_up` it returns false after a while without news.
    pub(super) fn wait(&self, looks_up: bool) -> Result<bool, Failure> {
        let quiet = |state: &mut State| !state.rung && !state.closed;
        let state = unpoisoned(&self.state);
        let mut state = if looks_up {
            let waited = self.ready.wait_timeout_while(state, LOOK_UP, quiet);
            waited.unwrap_or_else(PoisonError::into_inner).0
        } else {
            let waited = self.ready.wait_while(state, quiet);
            waited.unwrap_or_else(PoisonError::into_inner)
        };
        if state.closed {
            return Err(refused("the service is closed"));
        }
        Ok(std::mem::take(&mut state.rung))
    }

    /// Register the task before submission so an immediate answer can find its recipient.
    pub fn start(
        self: &Arc<Self>,
        spawn: Option<pool::Spawn>,
        withhold: bool,
        cancellation: Option<Cancellation>,
        work: impl Future<Output = (Result<Outcome, Failure>, Reply<'static>)> + Send + 'static,
    ) -> u32 {
        // One that ends itself still owes its caller an answer after a cancellation.
        let owes_answer = cancellation.is_some();
        let mut state = unpoisoned(&self.state);
        let id = state.next_id();
        let occupied = Occupied {
            port: Arc::downgrade(self),
            id,
        };
        let task = pool::Task::new(
            Box::pin(work),
            Box::new(move |settled: Settled| {
                // Owned here, so it goes with the work however that ends.
                let Some(port) = occupied.port.upgrade() else {
                    return;
                };
                let mut state = unpoisoned(&port.state);
                if state.tasks.remove(&id).is_some() {
                    port.announce(
                        &mut state,
                        Event::Answer {
                            id,
                            required: owes_answer,
                            reply: settled,
                        },
                    );
                }
                // A withdrawn reply releases its handles through this same lock.
                drop(state);
            }),
            spawn,
            withhold,
            cancellation,
        );
        state.tasks.insert(id, task.clone());
        drop(state);
        pool::submit(task);
        id
    }

    /// Only a started cleanup still owes an answer. For other tasks note that JavaScript wants a
    /// receipt before the executor can drop the last input and signal us.
    pub(super) fn cancel(&self, id: u32, receipt: bool) -> Stopped {
        use pool::CancellationAction::{Discard, Interrupt, RequestCleanup};
        let mut state = unpoisoned(&self.state);
        let action = state.tasks.get(&id).map(pool::Task::cancel);
        let stopped = Stopped {
            started: !matches!(action, Some(Discard(_))),
            runs_on: receipt && matches!(action, Some(Discard(_) | Interrupt(_))),
        };
        if stopped.runs_on {
            state.leaving.insert(id);
        }
        // Nobody will read an answer that is already on its way.
        let unread = match action {
            None => state.events.withdraw(id),
            Some(RequestCleanup(_)) => None,
            Some(_) => {
                state.tasks.remove(&id);
                None
            }
        };
        // This may have been the last answer the waiting thread was there for.
        state.wake_waiter(&self.ready);
        drop(state);
        drop(unread);
        if let Some(action) = action {
            action.wake();
        }
        stopped
    }

    /// Give an object to JavaScript.
    pub(super) fn keep(&self, object: Arc<dyn Any + Send + Sync>) -> u32 {
        let mut state = unpoisoned(&self.state);
        let id = state.next_id();
        if !state.closed {
            state.objects.insert(id, object);
        }
        id
    }

    /// Look up an object JavaScript names.
    pub fn object<T: Any + Send + Sync>(&self, id: u32) -> Result<Arc<T>, Failure> {
        self.object_among(&[], id)
    }

    /// The same, where some objects are held already.
    pub(super) fn object_among<T: Any + Send + Sync>(
        &self,
        named: &[NamedObject],
        id: u32,
    ) -> Result<Arc<T>, Failure> {
        let object = named.iter().find(|(number, _)| *number == id);
        object
            .map(|(_, object)| object.clone())
            .or_else(|| unpoisoned(&self.state).objects.get(&id).cloned())
            .and_then(|object| object.downcast().ok())
            .ok_or_else(|| refused("the object is closed or has another class"))
    }

    /// Take hold of what an answer names. One that is gone already fails where it is read.
    pub(super) fn named(&self, ids: &[u8]) -> Vec<NamedObject> {
        let state = unpoisoned(&self.state);
        ids.as_chunks::<4>()
            .0
            .iter()
            .filter_map(|id| {
                let id = u32::from_le_bytes(*id);
                state.objects.get(&id).map(|object| (id, object.clone()))
            })
            .collect()
    }

    pub(super) fn release(&self, id: u32) {
        let object = unpoisoned(&self.state).objects.remove(&id);
        // Dropped without the lock, because it can run any code.
        drop(object);
    }

    /// Run a JavaScript function now, inside the call that received it.
    pub(super) fn call_now(&self, slot: u32, arguments: Reply<'static>) -> Answer {
        let (invoke, closed) = {
            let state = unpoisoned(&self.state);
            (state.invoke, state.closed)
        };
        if closed {
            return Err("the service is closed".into());
        }
        let Some(invoke) = invoke.filter(|_| {
            // Without a home the host itself knows whether it can run code on this thread.
            self.home.is_none_or(|home| home == thread::current().id())
        }) else {
            return Err(
                "this thread cannot run JavaScript. Use `request` in an async function".into(),
            );
        };
        #[cfg(windows)]
        if self.home.is_none() && !super::stack::make_room_for_java() {
            return Err("this thread has too little stack left to run Java".into());
        }
        let length = arguments.spilled.len() as u32;
        arguments.hold();
        ANSWERED.set(None);
        invoke(slot, length);
        ANSWERED
            .take()
            .unwrap_or_else(|| Err("the passed function gave no answer".into()))
    }

    /// Ask JavaScript to run a function and wait for its answer without blocking a thread.
    pub(super) fn ask(self: &Arc<Self>, slot: u32, arguments: Reply<'static>) -> Asking {
        let mut state = unpoisoned(&self.state);
        let id = state.next_id();
        if !state.closed {
            state.questions.insert(id, Question::default());
            self.announce(
                &mut state,
                Event::Question {
                    id,
                    slot,
                    bytes: arguments.spilled,
                    given: arguments.given,
                },
            );
        }
        drop(state);
        Asking {
            port: self.clone(),
            id,
            fresh: true,
        }
    }

    /// With `stays` JavaScript takes the next event with it, so give Rust a moment to react. Its
    /// next question or its result then arrives on this stack, without two threads putting each
    /// other to sleep and waking each other up.
    pub(super) fn answered(&self, id: u32, answer: Answer, stays: bool) {
        let mut answer = Some(answer);
        let mut state = unpoisoned(&self.state);
        // Before anybody learns of the answer. The reaction can be faster than this thread.
        let watches = stays && state.events.waiting.is_empty() && can_watch();
        self.watched.store(watches, Ordering::Relaxed);
        // A question whose call was cancelled is gone, and its answer with it.
        let waker = state.questions.get_mut(&id).and_then(|question| {
            question.delivery = Delivery::Delivered(answer.take());
            question.waker.take()
        });
        self.answers.fetch_add(1, Ordering::Release);
        drop(state);
        // An object can run any code while it is dropped.
        drop(answer);
        if let Some(waker) = waker {
            waker.wake();
        }
        if watches {
            watch(REACTION, || !self.watched.load(Ordering::Acquire));
            // An event that arrives from here on sends its signal again.
            let _state = unpoisoned(&self.state);
            self.watched.store(false, Ordering::Relaxed);
        }
    }
}

thread_local! {
    /// The answer to the innermost `call_now` on this thread.
    pub(super) static ANSWERED: RefCell<Option<Answer>> = const { RefCell::new(None) };
}

/// Resolves when JavaScript answered.
pub(super) struct Asking {
    port: Arc<Port>,
    id: u32,
    /// Not polled yet.
    fresh: bool,
}

/// How long JavaScript stays for the reaction to its answer. The event loop stands still meanwhile,
/// so this is no longer than one wakeup costs. A future that is awake reacts within a microsecond.
const REACTION: Duration = Duration::from_micros(10);
/// How long a worker watches for the answer to its only question before it sleeps. Long enough to
/// wake JavaScript for the first one. The following answers take a microsecond or two.
const PROMPT_ANSWER: Duration = Duration::from_micros(50);

/// On one core the thread we wait for could not run while we look. WebAssembly has no other thread.
fn can_watch() -> bool {
    static CORES: OnceLock<bool> = OnceLock::new();
    !cfg!(target_family = "wasm")
        && *CORES.get_or_init(|| thread::available_parallelism().is_ok_and(|cores| cores.get() > 1))
}

/// Look for something another thread is about to do.
fn watch(at_most: Duration, happened: impl Fn() -> bool) {
    let start = Instant::now();
    while !happened() && start.elapsed() < at_most {
        std::hint::spin_loop();
    }
}

impl Future for Asking {
    type Output = Answer;

    fn poll(self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<Answer> {
        let Self { port, id, fresh } = self.get_mut();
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
        let unread = if matches!(question.delivery, Delivery::Queued) {
            state.events.withdraw(self.id)
        } else {
            None
        };
        // Undelivered handles release through this same port.
        drop(state);
        drop(unread);
    }
}
