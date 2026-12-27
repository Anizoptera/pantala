use super::*;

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
        request.extend([1, 1]);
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
        assert_eq!(reply.spilled, b"discarding");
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
    reply.given.arrived();
    Some(reply.spilled)
}

#[test]
fn a_waiting_question_keeps_the_original_argument_storage() {
    let id = open(&[0; 8]).map_err(|e| e.reason).unwrap();
    let port = find(id).unwrap();
    let mut args = Reply::detached();
    args.bytes(&[7; 32_768]);
    let allocation = args.spilled.as_ptr();
    let question = port.ask(12, args);
    // Holding two copies until enqueue would charge the cost even on withdrawal.
    let queued = match &unpoisoned(&port.state).events.slots[0] {
        Some(Event::Question { bytes, .. }) => bytes.as_ptr(),
        _ => panic!("missing callback"),
    };
    drop(question);
    close(id);
    assert_eq!(queued, allocation);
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
        assert!(port.wait(false).map_err(|e| e.reason).unwrap());
        assert!(alive.upgrade().is_some());
        if delivered {
            next(&port).unwrap();
        }
        assert!(matches!(
            port.cancel(call, Receipts::Started),
            Stop::Started
        ));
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
        (port.ask(slot, args), key)
    };
    let mut pending = (0..1024).map(|slot| Some(send(slot))).collect::<Vec<_>>();
    // Keep an unread receipt between two bursts. Even a repeated cancel must leave it intact.
    let receipt = {
        let mut state = unpoisoned(&port.state);
        let call = state.next_id();
        state.announce(Event::Stopped(call), &port.ready);
        call
    };
    let mut withdraw = |i: usize| {
        let (question, abandoned) = pending[i].take().unwrap();
        drop(question);
        assert!(port.object::<u32>(abandoned).is_err());
    };
    withdraw(0);
    withdraw(512);
    let (last, key) = send(1024);
    withdraw(1023);
    for i in (1..1023).filter(|i| i % 3 != 0 && *i != 512) {
        withdraw(i);
    }
    port.cancel(receipt, Receipts::All);
    for (slot, (question, delivered)) in pending
        .into_iter()
        .enumerate()
        .filter_map(|(i, q)| q.map(|q| (i as u32, q)))
    {
        assert_eq!(next(&port).unwrap()[8..12], slot.to_le_bytes());
        drop(question);
        assert!(
            port.object::<u32>(delivered)
                .is_ok_and(|value| *value == slot)
        );
        port.release(delivered);
    }
    let stopped = next(&port).unwrap();
    assert_eq!(stopped[0], STOPPED);
    assert_eq!(stopped[4..], receipt.to_le_bytes());
    assert_eq!(next(&port).unwrap()[8..12], 1024_u32.to_le_bytes());
    drop(last);
    port.release(key);
    assert!(next(&port).is_none());
    close(id);
}
