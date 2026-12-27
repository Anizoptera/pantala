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
    for capacity in [None, Some(3), Some(4)] {
        let call = |op, out: &mut [u8]| carried(true, op, &[], out, &service);
        assert_eq!(call(id << CALL_BITS, &mut []), 16.0);
        let mut bytes = [0; 4];
        if let Some(size) = capacity {
            assert_eq!(call(COLLECT, &mut bytes[..size]), 4.0);
        }
        // A later poll discards any uncollected reply.
        call((id << CALL_BITS) | super::super::NEXT_EVENT, &mut bytes);
        if capacity == Some(4) {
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
    let mut collected = Reply::detached();
    reply.collect(&mut collected);
    Some(collected.spilled)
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
    let queued = unpoisoned(&port.state).events.pop();
    let stored = match &queued {
        Some(Event::Question { bytes, .. }) => bytes.as_ptr(),
        _ => panic!("missing callback"),
    };
    drop(question);
    close(id);
    assert_eq!(stored, allocation);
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
    let withdraw = |(question, abandoned)| {
        drop(question);
        assert!(port.object::<u32>(abandoned).is_err());
    };
    withdraw(pending[0].take().unwrap());
    withdraw(pending[512].take().unwrap());
    // Withdraw after advancing the head and appending more work.
    let (first, delivered) = pending[1].take().unwrap();
    assert_eq!(next(&port).unwrap()[8..12], 1_u32.to_le_bytes());
    drop(first);
    port.release(delivered);
    let (last, key) = send(1024);
    withdraw(pending[1023].take().unwrap());
    for (slot, question) in pending.iter_mut().enumerate() {
        if slot % 3 != 0
            && let Some(unread) = question.take()
        {
            withdraw(unread);
        }
    }
    port.cancel(receipt, Receipts::All);
    for (slot, survivor) in pending.into_iter().enumerate() {
        let Some((question, delivered)) = survivor else {
            continue;
        };
        let slot = slot as u32;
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
