use super::*;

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
    let queued = match &unpoisoned(&port.state).events[0] {
        Event::Question { bytes, .. } => bytes.as_ptr(),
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
        assert!(matches!(port.cancel(call, true), Stop::Started));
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
    let (first, abandoned) = send(1);
    let (second, delivered) = send(2);
    drop(first);
    assert!(port.object::<u32>(abandoned).is_err());
    let event = next(&port).unwrap();
    assert_eq!(event[8..12], 2_u32.to_le_bytes());
    drop(second);
    assert!(port.object::<u32>(delivered).is_ok_and(|value| *value == 2));
    assert!(next(&port).is_none());
    close(id);
}
