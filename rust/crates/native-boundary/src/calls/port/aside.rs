//! Direct functions for a caller that cannot give Rust a function pointer. They run on a thread of
//! their own, so the caller's thread is free to answer what they ask.

use std::{
    cell::Cell,
    future::Future,
    pin::{Pin, pin},
    sync::Arc,
    task::{Context, Poll, Wake, Waker},
    thread::{self, Thread},
};

use super::{
    super::{Failure, Outcome, Reply, Served, refused},
    Port,
};

thread_local!(static HERE: Cell<bool> = const { Cell::new(false) });

/// Whether this thread belongs to one of these functions, and may therefore stand still.
pub(super) fn is_here() -> bool {
    HERE.try_with(Cell::get).unwrap_or(false)
}

/// Stand still until this is done.
pub(super) fn wait_for<T>(work: impl Future<Output = T>) -> T {
    struct Resume(Thread);
    impl Wake for Resume {
        fn wake(self: Arc<Self>) {
            self.0.unpark();
        }
    }
    let waker = Waker::from(Arc::new(Resume(thread::current())));
    let mut work = pin!(work);
    loop {
        if let Poll::Ready(done) = work.as_mut().poll(&mut Context::from_waker(&waker)) {
            return done;
        }
        thread::park();
    }
}

/// One that waits for its caller must not take a place in the pool, where others wait for it.
fn on_a_thread(work: Pin<Box<dyn Future<Output = ()> + Send>>) {
    // Without a thread the work is dropped here, and that answers the call.
    let _ = thread::Builder::new()
        .name("native-boundary aside".into())
        .spawn(move || {
            HERE.set(true);
            wait_for(work);
        });
}

/// Start the function named in the request and reply with the number of its answer.
pub(in crate::calls) fn start(
    port: Option<&Arc<Port>>,
    request: &[u8],
    served: &Served,
    reply: &mut Reply<'_>,
) -> Result<Outcome, Failure> {
    let port = super::super::port(port)?;
    let (call, request) = request
        .split_first_chunk::<4>()
        .ok_or_else(|| refused("the request is incomplete"))?;
    let call = u32::from_le_bytes(*call);
    let (dispatch, own, request) = (served.dispatch, port.clone(), request.to_vec());
    let id = port.start(Some(on_a_thread), served.withhold, None, async move {
        let mut answer = Reply::detached();
        let result = dispatch(Some(&own), call, &request, &mut answer);
        (result, answer)
    });
    reply.single(id)?;
    Ok(Outcome::Value)
}
