use super::*;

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
            port.next().unwrap();
        }
        assert!(matches!(port.cancel(call, true), Stop::Started));
        if delivered {
            assert!(port.object::<u32>(key).is_ok_and(|value| *value == 42));
            port.release(key);
        }
        assert!(alive.upgrade().is_none());
        assert!(port.next().is_none());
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
    let event = port.next().unwrap();
    assert_eq!(event[8..12], 2_u32.to_le_bytes());
    drop(second);
    assert!(port.object::<u32>(delivered).is_ok_and(|value| *value == 2));
    assert!(port.next().is_none());
    close(id);
}
