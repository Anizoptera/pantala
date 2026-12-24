//! Values that reach JavaScript one after another.

use std::{
    future::poll_fn,
    pin::Pin,
    sync::{Mutex, PoisonError},
    task::{Context, Poll},
};

type Source<T> = Pin<Box<dyn futures_core::Stream<Item = T> + Send>>;

/// Return this from an exported function and JavaScript reads it with `for await`.
///
/// Rust works only while JavaScript waits for a value, so a slow reader slows Rust down. Values that
/// are ready together cross together, so Rust can be up to 64 values ahead of the reader.
/// Leaving the loop drops the stream at its next `.await`.
pub struct Stream<T>(
    /// Empty after the last value, and after a panic left it half changed.
    Mutex<Option<Source<T>>>,
);

/// A crossing costs more than most values.
const MOST: usize = 64;

impl<T> Stream<T> {
    /// Any stream, such as one from the `futures` or `tokio-stream` crate.
    pub fn new(source: impl futures_core::Stream<Item = T> + Send + 'static) -> Self {
        Self(Mutex::new(Some(Box::pin(source))))
    }

    /// An iterator. It runs away from the JavaScript thread, so it can read files or compute.
    pub fn from_iterator(values: impl Iterator<Item = T> + Send + 'static) -> Self {
        Self::new(Values(values))
    }

    /// The values that are ready, up to `most`. Waits for the first one. None after the last.
    #[doc(hidden)]
    pub async fn batch(&self, most: usize) -> Option<Vec<T>> {
        let clock = Clock::start();
        poll_fn(|context| {
            let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
            // Not put back if it panics.
            let Some(mut source) = kept.take() else {
                return Poll::Ready(None);
            };
            let mut values = Vec::new();
            while values.len() < most.min(MOST) {
                match source.as_mut().poll_next(context) {
                    Poll::Ready(Some(value)) => values.push(value),
                    // The next batch finds the stream gone.
                    Poll::Ready(None) if values.is_empty() => return Poll::Ready(None),
                    Poll::Ready(None) => return Poll::Ready(Some(values)),
                    Poll::Pending if values.is_empty() => {
                        *kept = Some(source);
                        return Poll::Pending;
                    }
                    Poll::Pending => break,
                }
                // A slow source must not hold back what it already gave.
                if clock.is_over() {
                    break;
                }
            }
            *kept = Some(source);
            Poll::Ready(Some(values))
        })
        .await
    }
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

/// WebAssembly has no clock of its own, and no thread to switch to. Hand over each value at once.
#[cfg(target_family = "wasm")]
impl Clock {
    fn start() -> Self {
        Self()
    }

    fn is_over(&self) -> bool {
        true
    }
}
