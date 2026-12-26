use super::*;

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

#[test]
fn only_the_first_answer_after_delivery_counts() {
    let id = open(&[0; 8]).map_err(|e| e.reason).unwrap();
    let port = find(id).unwrap();
    let mut question = port.ask(1, Reply::detached());
    let mut context = Context::from_waker(Waker::noop());
    port.answered(question.id, Err("early".into()));
    assert!(Pin::new(&mut question).poll(&mut context).is_pending());
    port.next().unwrap();
    port.answered(question.id, Ok(vec![42]));
    port.answered(question.id, Err("duplicate".into()));
    assert_eq!(
        Pin::new(&mut question).poll(&mut context),
        Poll::Ready(Ok(vec![42]))
    );
    close(id);
}
