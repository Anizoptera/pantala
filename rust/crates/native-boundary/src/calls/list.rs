//! A ready answer may contain thread-local values even when the future
//! that made it is Send. Only suspend while owning a transferable vector.
use super::{Failure, Habit, Json, Port, Reply, columns};
use serde_core::Serialize;
use std::{future::ready, sync::Arc};

pub struct List<T>(pub T);

// Method lookup prefers the owned receiver. The borrowed implementation
// preserves the original exporter contract for non-Send and borrowed lists.
pub trait WriteList {
    fn write_list<J: Json>(
        self,
        reply: &mut Reply<'static>,
        port: Option<&Arc<Port>>,
        habit: &Habit,
    ) -> impl Future<Output = Result<(), Failure>> + Send;
}

impl<T: Serialize> List<T> {
    pub fn write_list<J: Json>(
        &self,
        reply: &mut Reply<'static>,
        port: Option<&Arc<Port>>,
        habit: &Habit,
    ) -> std::future::Ready<Result<(), Failure>> {
        ready(reply.value::<J>(port, &self.0, habit))
    }
}

impl<T: Serialize + Send> WriteList for List<Vec<T>> {
    async fn write_list<J: Json>(
        mut self,
        reply: &mut Reply<'static>,
        port: Option<&Arc<Port>>,
        habit: &Habit,
    ) -> Result<(), Failure> {
        let columns = if habit.tries_columns() {
            Some(columns::write_list(&mut self.0).await)
        } else {
            None
        };
        reply.finish_value::<J>(port, &self.0, habit, columns)
    }
}

#[cfg(test)]
mod tests {
    use super::{super::SerdeJson, *};
    use std::{
        marker::PhantomData,
        rc::Rc,
        task::{Context, Poll, Waker},
    };

    #[test]
    fn a_thread_local_result_still_makes_a_send_future() {
        fn require_send(_: impl Send) {}
        require_send(async {
            let mut reply = Reply::detached();
            let value = vec![PhantomData::<Rc<()>>];
            let habit = Habit::of_lists();
            let write = List(value).write_list::<SerdeJson>(&mut reply, None, &habit);
            write.await
        });
    }

    #[test]
    fn late_fallback_replaces_the_whole_partial_reply() {
        let mut values = vec![None; 10_000];
        values.push(Some(0.1_f32));
        let expected = serde_json::to_vec(&values).unwrap();
        let mut reply = Reply::detached();
        let habit = Habit::of_lists();
        {
            let mut work =
                std::pin::pin!(List(values).write_list::<SerdeJson>(&mut reply, None, &habit));
            let mut cx = Context::from_waker(Waker::noop());
            assert!(work.as_mut().poll(&mut cx).is_pending());
            loop {
                if let Poll::Ready(result) = work.as_mut().poll(&mut cx) {
                    result.map_err(|e| e.reason).unwrap();
                    break;
                }
            }
        }
        assert_eq!(reply.written(), expected);
    }
}
