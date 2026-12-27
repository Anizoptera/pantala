//! What outlives one call: objects JavaScript holds, answers that come later and questions to
//! JavaScript. All of it belongs to a port, and one opened service owns one port.

use std::{
    any::Any,
    cell::RefCell,
    collections::{HashMap, HashSet, VecDeque},
    future::Future,
    pin::Pin,
    sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError, Weak},
    task::{Context, Poll, Waker},
    thread::{self, ThreadId},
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
    /// Synchronous callbacks can only run here.
    home: ThreadId,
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

    // Both kinds of recipient draw from State::next_id. Never withdraw a
    // stop receipt or an answer that reports the effects of cooperative cleanup.
    fn removable(&self, id: u32) -> bool {
        self.id() == id
            && matches!(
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

/// The JSON a JavaScript function returned, or the message it threw.
pub(super) type Answer = Result<Vec<u8>, String>;

/// First byte of an event.
const DONE: u8 = 1;
const ASKED: u8 = 2;
const STOPPED: u8 = 3;

/// Older clients only understand a receipt for work that had started.
pub(super) enum Receipts {
    None,
    Started,
    All,
}

/// What JavaScript learns when it cancels a call.
pub(super) enum Stop {
    NeverStarted,
    /// No effect, but the executor still holds the unpolled future.
    Discarding,
    Started,
    /// It still runs. An event follows once it let go of everything.
    StillRunning,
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
            state.announce(Event::Stopped(self.id), &port.ready);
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
const LOOK_UP: std::time::Duration = std::time::Duration::from_millis(250);

/// Port numbers share a `u32` with the call number.
pub(super) const PORT_BITS: u32 = 20;

fn address(request: &[u8]) -> Result<usize, Failure> {
    let bytes = request.first_chunk::<8>();
    let bytes = bytes.ok_or_else(|| refused("the address is incomplete"))?;
    Ok(u64::from_le_bytes(*bytes) as usize)
}

/// Open a port and return its number. The request holds the address of its signal, or zero where
/// the host waits instead.
pub(super) fn open(request: &[u8]) -> Result<u32, Failure> {
    super::loaded::keep();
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
        home: thread::current().id(),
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
    OWNED.with_borrow_mut(|owned| owned.0.push(id));
    Ok(id)
}

// Addons hide function addresses. Bind a waiter to the live allocation
// without disclosing its address or storing another ID. The registry's
// random hash seed is local to this loaded copy. Negative values cannot
// match an older library's unsigned type fingerprint.
#[cfg(not(target_family = "wasm"))]
pub(super) fn fingerprint(id: u32) -> f64 {
    use std::hash::BuildHasher;
    let ports = ports();
    let Some(port) = ports.open.get(&id) else {
        return f64::NAN;
    };
    let hash = ports.open.hasher().hash_one(Arc::as_ptr(port));
    -1.0 - (hash >> 11) as f64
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
    slots: VecDeque<Option<Event>>,
    // Positions count from the start of this burst so draining never renumbers survivors.
    indexed: Option<Box<Positions>>,
}

struct Positions {
    head: usize,
    by_id: HashMap<u32, usize>,
}

impl Events {
    // Return whether to wake the reader. Compaction removes the last hole
    // with the last live event, so an empty queue always has zero slots.
    fn enqueue(&mut self, event: Event) -> bool {
        if let Some(index) = &mut self.indexed {
            index
                .by_id
                .insert(event.id(), index.head + self.slots.len());
        }
        self.slots.push_back(Some(event));
        self.slots.len() == 1
    }

    fn pop(&mut self) -> Option<Event> {
        let Some(index) = &mut self.indexed else {
            return self.slots.pop_front().flatten();
        };
        let event = loop {
            let slot = self.slots.pop_front()?;
            index.head += 1;
            if let Some(event) = slot {
                break event;
            }
        };
        index.by_id.remove(&event.id());
        self.compact();
        Some(event)
    }

    fn compact(&mut self) {
        let Some(index) = &self.indexed else { return };
        // Charge moves to holes. Rebuild only if another interior withdrawal needs it.
        if index.by_id.len() <= self.slots.len() / 2 {
            self.slots.retain(Option::is_some);
            self.indexed = None;
        }
    }

    fn withdraw(&mut self, id: u32) -> Option<Event> {
        let matches = |slot: &Option<Event>| slot.as_ref().is_some_and(|e| e.removable(id));
        if self.indexed.is_none() {
            // A surviving call can sit at either end for the entire burst.
            // Bound the search and moves even when the backlog grows.
            const EDGE: usize = 8;
            let len = self.slots.len();
            for offset in 0..len.div_ceil(2).min(EDGE) {
                for at in [offset, len - 1 - offset] {
                    if matches(&self.slots[at]) {
                        return self.slots.remove(at).flatten();
                    }
                }
            }
            if len <= 2 * EDGE {
                return None;
            }
        }
        let index = self.indexed.get_or_insert_with(|| {
            Box::new(Positions {
                head: 0,
                by_id: self
                    .slots
                    .iter()
                    .flatten()
                    .enumerate()
                    .map(|(i, e)| (e.id(), i))
                    .collect(),
            })
        });
        let at = *index.by_id.get(&id)? - index.head;
        let slot = &mut self.slots[at];
        if !matches(slot) {
            return None;
        }
        index.by_id.remove(&id);
        let removed = slot.take();
        self.compact();
        removed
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

    fn announce(&mut self, event: Event, ready: &Condvar) {
        // JavaScript drains until the queue is empty, so only the first event needs a signal.
        if self.events.enqueue(event) {
            if let Some(signal) = self.signal {
                signal();
            }
            self.wake_waiter(ready);
        }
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
                    state.announce(
                        Event::Answer {
                            id,
                            required: owes_answer,
                            reply: settled,
                        },
                        &port.ready,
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

    /// Only a started cleanup still owes an answer. For other tasks record
    /// the receipt before the executor can drop the last input and signal us.
    pub(super) fn cancel(&self, id: u32, receipts: Receipts) -> Stop {
        use pool::CancellationAction::{Discard, Interrupt, RequestCleanup};
        let mut state = unpoisoned(&self.state);
        let action = state.tasks.get(&id).map(pool::Task::cancel);
        let stop = match &action {
            Some(Discard(_)) if matches!(receipts, Receipts::All) => Stop::Discarding,
            Some(Discard(_)) => Stop::NeverStarted,
            Some(Interrupt(_)) if !matches!(receipts, Receipts::None) => Stop::StillRunning,
            Some(Interrupt(_) | RequestCleanup(_)) | None => Stop::Started,
        };
        if matches!(stop, Stop::Discarding | Stop::StillRunning) {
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
        stop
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
        let object = unpoisoned(&self.state).objects.get(&id).cloned();
        object
            .and_then(|object| object.downcast().ok())
            .ok_or_else(|| refused("the object is closed or has another class"))
    }

    pub(super) fn release(&self, id: u32) {
        let object = unpoisoned(&self.state).objects.remove(&id);
        // Dropped without the lock, because it can run any code.
        drop(object);
    }

    /// Run a JavaScript function now, inside the call that received it.
    pub(super) fn call_now(&self, slot: u32, arguments: Reply<'static>) -> Answer {
        let invoke = unpoisoned(&self.state).invoke;
        let Some(invoke) = invoke.filter(|_| self.home == thread::current().id()) else {
            return Err(
                "this thread cannot run JavaScript. Use `request` in an async function".into(),
            );
        };
        let length = arguments.spilled.len() as u32;
        arguments.hold();
        ANSWERED.set(None);
        invoke(slot, length);
        ANSWERED
            .take()
            .unwrap_or_else(|| Err("JavaScript gave no answer".into()))
    }

    /// Ask JavaScript to run a function and wait for its answer without blocking a thread.
    pub(super) fn ask(self: &Arc<Self>, slot: u32, arguments: Reply<'static>) -> Asking {
        let mut state = unpoisoned(&self.state);
        let id = state.next_id();
        if !state.closed {
            state.questions.insert(id, Question::default());
            state.announce(
                Event::Question {
                    id,
                    slot,
                    bytes: arguments.spilled,
                    given: arguments.given,
                },
                &self.ready,
            );
        }
        drop(state);
        Asking {
            port: self.clone(),
            id,
        }
    }

    pub(super) fn answered(&self, id: u32, answer: Answer) {
        let mut state = unpoisoned(&self.state);
        // A question whose call was cancelled is gone, and its answer with it.
        let waker = state.questions.get_mut(&id).and_then(|question| {
            question.delivery = Delivery::Delivered(Some(answer));
            question.waker.take()
        });
        drop(state);
        if let Some(waker) = waker {
            waker.wake();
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
}

impl Future for Asking {
    type Output = Answer;

    fn poll(self: Pin<&mut Self>, context: &mut Context<'_>) -> Poll<Answer> {
        // Executor hooks can reenter this port. Clone and drop outside the lock.
        let waker = context.waker().clone();
        let mut state = unpoisoned(&self.port.state);
        let Some(question) = state.questions.get_mut(&self.id) else {
            return Poll::Ready(Err("the service is closed".into()));
        };
        if let Delivery::Delivered(reply) = &mut question.delivery
            && let Some(answer) = reply.take()
        {
            state.questions.remove(&self.id);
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
