use std::{pin::Pin, task::Context};

use super::*;

#[test]
fn only_a_collected_handle_belongs_to_the_caller() {
    use super::super::{CALL_BITS, COLLECT, Served, carried};

    let service = Served {
        dispatch: |port, _, _, reply| {
            let key = reply.keep(port, 42_u32)?;
            reply.bytes(&key.to_le_bytes());
            Ok(Outcome::Value)
        },
        types: || 0.0,
        withhold: false,
    };
    let id = open(&[0; 8]).map_err(|e| e.reason).unwrap();
    let port = find(id).unwrap();
    for collected in [false, true] {
        let call = |op, out: &mut [u8]| carried(true, op, &[], 0, out, &service);
        assert_eq!(call(id << CALL_BITS, &mut []), 16.0);
        let mut bytes = [0; 4];
        if collected {
            assert_eq!(call(COLLECT, &mut bytes), 4.0);
        }
        // A later poll discards any uncollected reply.
        call((id << CALL_BITS) | super::super::NEXT_EVENT, &mut bytes);
        if collected {
            let key = u32::from_le_bytes(bytes);
            assert!(port.object::<u32>(key).is_ok_and(|value| *value == 42));
            port.release(key);
        }
        assert!(unpoisoned(&port.state).objects.is_empty());
    }
    close(id);
}

// Hold the executor's turn until after JS has received the cancellation
// verdict. The captured allocation survives that verdict but not the receipt.
#[test]
fn cancelling_before_entry_holds_capacity_until_drop() {
    type Turn = Pin<Box<dyn Future<Output = ()> + Send>>;
    static QUEUED: Mutex<Option<Turn>> = Mutex::new(None);
    for cleanup in [None, Some(Cancellation::default())] {
        let id = open(&[0; 8]).map_err(|e| e.reason).unwrap();
        let port = find(id).unwrap();
        let input = Arc::new(vec![7_u8; 4096]);
        let held = Arc::downgrade(&input);
        let call = port.start(
            Some(|turn| assert!(unpoisoned(&QUEUED).replace(turn).is_none())),
            false,
            cleanup,
            async move {
                drop(input);
                panic!("cancelled function ran")
            },
        );
        let mut reply = Reply::detached();
        let mut request = call.to_le_bytes().to_vec();
        request.push(1);
        super::super::serve(super::super::CANCEL, id, &request, &mut reply)
            .map_err(|e| e.reason)
            .unwrap();
        assert!(held.upgrade().is_some());
        assert!(next(&port).is_none());
        let mut turn = unpoisoned(&QUEUED).take().unwrap();
        assert!(
            turn.as_mut()
                .poll(&mut Context::from_waker(Waker::noop()))
                .is_ready()
        );
        assert!(held.upgrade().is_none());
        assert_eq!(
            reply.spilled,
            [0, 1],
            "it never started and still holds its input"
        );
        let receipt = next(&port).unwrap();
        assert_eq!(receipt[0], STOPPED);
        assert_eq!(receipt[4..], call.to_le_bytes());
        assert!(next(&port).is_none());
        close(id);
    }
}

// Model the wire handoff. Until the host accepts an answer the reply owns
// the handles and dropping it must release them.
fn next(port: &Port) -> Option<Vec<u8>> {
    let mut reply = Reply::detached();
    if !port.next(&mut reply) {
        return None;
    }
    let mut collected = Reply::detached();
    reply.collect(&mut collected);
    Some(collected.spilled)
}

#[test]
fn cancellation_releases_only_unread_results() {
    for delivered in [false, true] {
        let id = open(&[0; 8]).map_err(|e| e.reason).unwrap();
        let port = find(id).unwrap();
        let mut reply = Reply::detached();
        let value = Arc::new(42_u32);
        let alive = Arc::downgrade(&value);
        let key = reply.given.keep(&port, value);
        let call = port.start(
            None,
            false,
            None,
            async move { (Ok(Outcome::Value), reply) },
        );
        // Only this reply can wake a fresh port. A cancel would also ring it.
        assert!(port.wait(None).map_err(|e| e.reason).unwrap());
        assert!(alive.upgrade().is_some());
        if delivered {
            next(&port).unwrap();
        }
        let stopped = port.cancel(call, true);
        assert!(stopped.started && !stopped.runs_on);
        if delivered {
            assert!(port.object::<u32>(key).is_ok_and(|value| *value == 42));
            port.release(key);
        }
        assert!(alive.upgrade().is_none());
        assert!(next(&port).is_none());
        close(id);
    }
}

#[test]
fn only_delivered_arguments_survive_withdrawal() {
    let id = open(&[0; 8]).map_err(|e| e.reason).unwrap();
    let port = find(id).unwrap();
    let send = |slot| {
        let mut args = Reply::detached();
        let key = args.given.keep(&port, Arc::new(slot));
        (port.ask(slot, args, false), key)
    };
    let (first, delivered) = send(1);
    let (second, abandoned) = send(2);
    let (third, also_delivered) = send(3);
    let receipt = {
        let mut state = unpoisoned(&port.state);
        let call = state.next_id();
        port.announce(&mut state, Event::Stopped(call));
        call
    };
    drop(second);
    assert!(port.object::<u32>(abandoned).is_err());
    // Without its receipt JavaScript would never give the place of this call away.
    port.cancel(receipt, true);
    for (slot, question, key) in [(1_u32, first, delivered), (3, third, also_delivered)] {
        assert_eq!(next(&port).unwrap()[8..12], slot.to_le_bytes());
        drop(question);
        assert!(port.object::<u32>(key).is_ok_and(|value| *value == slot));
    }
    let stopped = next(&port).unwrap();
    assert_eq!(
        (stopped[0], &stopped[4..]),
        (STOPPED, &receipt.to_le_bytes()[..])
    );
    assert!(next(&port).is_none());
    close(id);
}

// JavaScript takes an event that arrives while it stays, and nobody wakes it for that one. Once it
// left, the next event has to ring again or the question waits forever.
#[test]
fn an_event_rings_unless_javascript_stayed_for_it() {
    struct AskAgain(Arc<Port>);
    impl std::task::Wake for AskAgain {
        fn wake(self: Arc<Self>) {
            std::mem::forget(self.0.ask(0, Reply::detached(), false));
        }
    }
    let id = open(&[0; 8]).map_err(|e| e.reason).unwrap();
    let port = find(id).unwrap();
    let rang = || std::mem::take(&mut unpoisoned(&port.state).rung);

    let mut first = port.ask(0, Reply::detached(), false);
    let waker = Waker::from(Arc::new(AskAgain(port.clone())));
    assert!(
        Pin::new(&mut first)
            .poll(&mut Context::from_waker(&waker))
            .is_pending()
    );
    assert!(rang() && next(&port).is_some());
    port.answered(first.id, Ok(Returned::default()), true);
    assert!(
        !rang() || !can_watch(),
        "the reaction woke a thread that was looking"
    );
    assert!(next(&port).is_some());

    let last = port.ask(0, Reply::detached(), false);
    assert!(rang() && next(&port).is_some());
    port.answered(last.id, Ok(Returned::default()), true);
    let _late = port.ask(0, Reply::detached(), false);
    assert!(rang(), "nobody heard of an event after JavaScript left");
    close(id);
}

// The caller holds an object for as long as nobody says that Rust dropped it, and a function of it
// works on until it hears that nobody waits. Neither can be told once the port is closed.
#[test]
fn the_caller_hears_what_rust_let_go_of() {
    let id = open(&[0; 8]).map_err(|e| e.reason).unwrap();
    let port = find(id).unwrap();
    let heard = || next(&port).map(|event| (event[0], event[4]));

    port.forget(7);
    assert_eq!(heard(), Some((FORGOTTEN, 7)));

    let unread = port.ask(7, Reply::detached(), true);
    drop(unread);
    assert_eq!(heard(), None, "nobody ran it");

    let asked = port.ask(7, Reply::detached(), true);
    let question = asked.id as u8;
    assert_eq!(heard(), Some((ASKED, question)));
    drop(asked);
    assert_eq!(heard(), Some((WITHDRAWN, question)));

    let answered = port.ask(7, Reply::detached(), true);
    assert!(heard().is_some());
    port.answered(answered.id, Ok(Returned::default()), false);
    drop(answered);
    assert_eq!(heard(), None, "it has its answer");

    close(id);
    port.forget(7);
    assert!(unpoisoned(&port.state).events.waiting.is_empty());
}

/// Panics when it is dropped, and so does what it panics with.
struct Fragile(Arc<AtomicU32>);

struct Payload;

impl Drop for Payload {
    fn drop(&mut self) {
        panic!("and the payload too");
    }
}

impl Drop for Fragile {
    fn drop(&mut self) {
        self.0.fetch_add(1, Ordering::SeqCst);
        std::panic::panic_any(Payload);
    }
}

// Whatever a producer made can panic while it is dropped, also where nobody is left to tell. Out of
// an `extern "C"` function or a thread that ends, that would stop the whole program. On a worker it
// would cost the thread and the answer.
#[test]
fn a_panic_while_dropping_stays_inside() {
    use super::super::{CALL_BITS, Served, carried, lost};

    let dropped = Arc::new(AtomicU32::new(0));
    let fragile = || Fragile(dropped.clone());
    let count = || dropped.swap(0, Ordering::SeqCst);
    let opened = || open(&[0; 8]).map_err(|e| e.reason).unwrap();

    // The payload of a function that panics.
    let service = Served {
        dispatch: |_, _, _, _| std::panic::panic_any(Payload),
        types: || std::panic::panic_any(Payload),
        withhold: false,
    };
    let id = opened();
    let answered = carried(true, id << CALL_BITS, &[], 0, &mut [0; 64], &service);
    assert_eq!(answered % 4.0, f64::from(Outcome::Lost as u8));
    assert!(carried(true, super::super::TYPES, &[], 0, &mut [], &service).is_nan());

    // One object must not keep the others from being dropped.
    let port = find(id).unwrap();
    for _ in 0..3 {
        port.keep(Arc::new(fragile()));
    }
    close(id);
    assert_eq!(count(), 3);

    // A thread that ends with an open service and with a reply nobody collected.
    let two = [fragile(), fragile()];
    let ending = std::thread::spawn(|| {
        let port = find(open(&[0; 8]).map_err(|e| e.reason).unwrap()).unwrap();
        let [kept, given] = two;
        port.keep(Arc::new(kept));
        let mut reply = Reply::detached();
        reply.given.keep(&port, Arc::new(given));
        reply.hold();
    });
    ending.join().unwrap();
    assert_eq!(count(), 2);

    // A future that is dropped after it answered, failed or panicked. A failure also takes back the
    // object its reply gave away.
    let id = opened();
    let port = find(id).unwrap();
    for (outcome, drops) in [
        (Some(Outcome::Value), 1),
        (Some(Outcome::Lost), 2),
        (None, 2),
    ] {
        let mut reply = Reply::detached();
        reply.given.keep(&port, Arc::new(fragile()));
        let (kept, mut reply) = (fragile(), Some(reply));
        let work = std::future::poll_fn(move |_| {
            let _owned = &kept;
            let result = match outcome {
                Some(Outcome::Value) => Ok(Outcome::Value),
                Some(_) => Err(lost("failed")),
                None => std::panic::panic_any(Payload),
            };
            std::task::Poll::Ready((result, reply.take().unwrap()))
        });
        port.start(None, false, None, work);
        assert!(port.wait(None).map_err(|e| e.reason).unwrap());
        let event = next(&port).unwrap();
        let answered = outcome.unwrap_or(Outcome::Lost);
        assert_eq!(event[..2], [DONE, answered as u8]);
        assert_eq!(count(), drops);
    }
    close(id);
}

// An answer that its own thread carries into a host with many threads must arrive there, or through
// the waiting thread if the host turned this one away. After a cancellation in between nobody gets it.
#[test]
fn the_thread_that_has_an_answer_brings_it() {
    use super::super::NEXT_EVENT;
    use std::cell::Cell;

    #[derive(Clone, Copy, PartialEq)]
    enum Host {
        Takes,
        TurnsAway,
        CancelsFirst,
    }
    thread_local! {
        static PORT: Cell<u32> = const { Cell::new(0) };
        static HOST: Cell<Host> = const { Cell::new(Host::Takes) };
        static TAKEN: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    }
    extern "C" fn invoke(slot: u32, id: u32) {
        assert_eq!(slot, 9);
        if HOST.get() == Host::TurnsAway {
            return;
        }
        if HOST.get() == Host::CancelsFirst {
            find(PORT.get()).unwrap().cancel(id, true);
        }
        let mut request = vec![2];
        request.extend(id.to_le_bytes());
        let mut reply = Reply::detached();
        super::super::serve(NEXT_EVENT, PORT.get(), &request, &mut reply)
            .map_err(|e| e.reason)
            .unwrap();
        let mut collected = Reply::detached();
        reply.collect(&mut collected);
        TAKEN.set(collected.spilled);
    }

    let id = open(&[0, 0, 0, 0, 0, 0, 0, 0, 1])
        .map_err(|e| e.reason)
        .unwrap();
    let port = find(id).unwrap();
    PORT.set(id);
    let mut request = (invoke as *const () as u64).to_le_bytes().to_vec();
    request.extend(9_u32.to_le_bytes());
    port.connect(&request).map_err(|e| e.reason).unwrap();

    for (host, sleeps, taken, waits) in [
        (Host::Takes, true, true, false),
        // One thread takes many answers fastest, and it is awake already.
        (Host::Takes, false, false, true),
        (Host::TurnsAway, true, false, true),
        (Host::CancelsFirst, true, false, false),
    ] {
        HOST.set(host);
        TAKEN.take();
        unpoisoned(&port.state).asleep = sleeps;
        let mut reply = Reply::detached();
        let value = Arc::new(42_u32);
        let alive = Arc::downgrade(&value);
        reply.given.keep(&port, value);
        let call = port.start(
            // Work ends on this very thread.
            Some(|mut turn| {
                assert!(
                    turn.as_mut()
                        .poll(&mut Context::from_waker(Waker::noop()))
                        .is_ready()
                );
            }),
            false,
            None,
            async move { (Ok(Outcome::Value), reply) },
        );
        let answer = |event: &[u8]| event[0] == DONE && event[4..8] == call.to_le_bytes();
        assert_eq!(
            TAKEN.with_borrow(|event| !event.is_empty() && answer(event)),
            taken
        );
        assert_eq!(next(&port).is_some_and(|event| answer(&event)), waits);
        assert_eq!(alive.upgrade().is_some(), taken || waits);
        unpoisoned(&port.state).rung = false;
    }
    close(id);
}

// A caller without function pointers answers on the thread that waits for the call. The function must
// not know the difference, and a question that nobody answers must end with the port.
#[test]
fn a_direct_function_asks_while_its_caller_waits() {
    use super::super::{ANSWER, ANSWERED, ASIDE, CALL_BITS, Served, carried};

    let service = Served {
        dispatch: |port, call, request, reply| {
            assert!(call != 9, "stopped on purpose");
            let mut asked = Reply::detached();
            asked.bytes(request);
            let answer = super::super::port(port)?.call_now(7, asked);
            reply.bytes(&answer.map_err(super::super::lost)?.json);
            Ok(Outcome::Value)
        },
        types: || 0.0,
        withhold: false,
    };
    let id = open(&[0; 8]).map_err(|e| e.reason).unwrap();
    let port = find(id).unwrap();
    let send = |operation, request: &[u8]| {
        let mut bytes = [0; 64];
        let length = request.len() as u32;
        let operation = (id << CALL_BITS) | operation;
        let packed = carried(true, operation, request, length, &mut bytes, &service);
        assert_eq!(packed as u32 & 3, 0);
        f64::from_le_bytes(*bytes.first_chunk().unwrap()) as u32
    };
    let event = || {
        assert!(port.wait(None).map_err(|e| e.reason).unwrap());
        next(&port).unwrap()
    };
    let started = |call: u8| send(ASIDE, &[call, 0, 0, 0, b'h', b'i']);

    let call = started(3);
    let question = event();
    assert_eq!((question[0], &question[8..]), (ASKED, &b"\x07\0\0\0hi"[..]));
    let mut answer = question[4..8].to_vec();
    answer.extend([ANSWERED, b'y', b'o']);
    send(ANSWER, &answer);
    let done = event();
    assert_eq!(done[..2], [DONE, Outcome::Value as u8]);
    assert_eq!(
        (&done[4..8], &done[8..]),
        (&call.to_le_bytes()[..], &b"yo"[..])
    );

    started(9);
    let stopped = event();
    assert_eq!(stopped[..2], [DONE, Outcome::Lost as u8]);
    assert_eq!(&stopped[8..], b"stopped on purpose");

    started(3);
    assert_eq!(event()[0], ASKED);
    let alive = Arc::downgrade(&port);
    drop(port);
    close(id);
    // Its thread lets go of the port once it has heard that nobody will answer.
    while alive.upgrade().is_some() {
        thread::yield_now();
    }
}
