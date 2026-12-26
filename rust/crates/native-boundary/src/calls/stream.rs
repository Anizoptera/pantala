//! Values that reach JavaScript one after another.

use std::{
    future::poll_fn,
    mem,
    panic::{AssertUnwindSafe, catch_unwind},
    pin::Pin,
    slice,
    sync::{Mutex, MutexGuard, PoisonError},
    task::{Context, Poll},
};

use super::{Failure, Outcome, Reply, lost};

type Source<T> = Pin<Box<dyn futures_core::Stream<Item = T> + Send>>;

/// Return this from an exported function and JavaScript reads it with `for await`.
///
/// A pending read polls the source for up to 64 ready values on native hosts and one on Wasm.
/// A separate producer must bound its own backlog.
/// Leaving the loop drops the stream at its next `.await`. After a panic, or a value JavaScript
/// cannot hold, the values before it still arrive. The loop then throws.
pub struct Stream<T>(Mutex<Rest<T>>);

/// What JavaScript has not read yet.
enum Rest<T> {
    Values(Source<T>),
    /// Everything before it has been read.
    Failure(Failure),
    Nothing,
}

/// A crossing costs more than most values.
const MOST: usize = 64;

impl<T> Stream<T> {
    /// Any stream, such as one from the `futures` or `tokio-stream` crate.
    pub fn new(source: impl futures_core::Stream<Item = T> + Send + 'static) -> Self {
        Self(Mutex::new(Rest::Values(Box::pin(source))))
    }

    /// Each read calls `Iterator::next` on the native pool or supplied executor.
    /// On Wasm the JS thread draining the port calls it. A blocking `next` stalls
    /// that thread until it returns, even if the reader cancels.
    pub fn from_iterator(values: impl Iterator<Item = T> + Send + 'static) -> Self {
        Self::new(Values(values))
    }

    /// Write the next values, up to `most`. The end is the `Err` side, so an empty array stays a
    /// value. JavaScript never reads twice at once.
    #[doc(hidden)]
    pub async fn read(
        &self,
        most: usize,
        reply: &mut Reply<'static>,
        write: impl Fn(&mut Reply<'static>, &[T]) -> Result<(), Failure>,
    ) -> Result<Outcome, Failure> {
        let values = self.batch(most).await?;
        if values.is_empty() {
            reply.json(None, &())?;
            return Ok(Outcome::Error);
        }
        let mut write = |values: &[T]| {
            reply.restart();
            contained(|| write(reply, values))
        };
        if let Err(failure) = write(&values) {
            let fits = |value| write(slice::from_ref(value)).is_ok();
            let good = values.iter().map(fits).take_while(|fits| *fits).count();
            if good == 0 {
                *self.rest() = Rest::Nothing;
                return Err(failure);
            }
            write(&values[..good])?;
            *self.rest() = Rest::Failure(failure);
        }
        Ok(Outcome::Value)
    }

    fn rest(&self) -> MutexGuard<'_, Rest<T>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The values that are ready. Waits for the first one. Empty after the last.
    async fn batch(&self, most: usize) -> Result<Vec<T>, Failure> {
        poll_fn(|context| {
            // A burst after a long wait gets its full time.
            let clock = Clock::start();
            let mut rest = self.rest();
            // Not put back at the end or after a panic, which can leave the source half changed.
            let mut source = match mem::replace(&mut *rest, Rest::Nothing) {
                Rest::Values(source) => source,
                Rest::Failure(failure) => return Poll::Ready(Err(failure)),
                Rest::Nothing => return Poll::Ready(Ok(Vec::new())),
            };
            let mut values = Vec::new();
            while values.len() < most.min(MOST) {
                match contained(|| Ok(source.as_mut().poll_next(context))) {
                    Ok(Poll::Ready(Some(value))) => values.push(value),
                    Ok(Poll::Ready(None)) => return Poll::Ready(Ok(values)),
                    Ok(Poll::Pending) if values.is_empty() => {
                        *rest = Rest::Values(source);
                        return Poll::Pending;
                    }
                    Ok(Poll::Pending) => break,
                    Err(failure) if values.is_empty() => return Poll::Ready(Err(failure)),
                    Err(failure) => {
                        *rest = Rest::Failure(failure);
                        return Poll::Ready(Ok(values));
                    }
                }
                // A slow source must not hold back what it already gave.
                if clock.is_over() {
                    break;
                }
            }
            *rest = Rest::Values(source);
            Poll::Ready(Ok(values))
        })
        .await
    }
}

/// Run the producer's code. What it leaves half changed after a panic is not used again.
fn contained<T>(run: impl FnOnce() -> Result<T, Failure>) -> Result<T, Failure> {
    catch_unwind(AssertUnwindSafe(run)).unwrap_or_else(|panic| Err(lost(&*panic)))
}

struct Values<I>(I);

// The iterator is never pinned.
impl<I> Unpin for Values<I> {}

impl<I: Iterator> futures_core::Stream for Values<I> {
    type Item = I::Item;

    fn poll_next(mut self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Option<I::Item>> {
        Poll::Ready(self.0.next())
    }
}

/// How long a batch may collect.
struct Clock(#[cfg(not(target_family = "wasm"))] std::time::Instant);

#[cfg(not(target_family = "wasm"))]
impl Clock {
    fn start() -> Self {
        Self(std::time::Instant::now())
    }

    fn is_over(&self) -> bool {
        self.0.elapsed() > std::time::Duration::from_millis(1)
    }
}

// This build imports no clock. Yield after one item rather than delaying the JS thread.
#[cfg(target_family = "wasm")]
impl Clock {
    fn start() -> Self {
        Self()
    }

    fn is_over(&self) -> bool {
        true
    }
}
