package nativeboundary;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;

/** The answer of an {@code async fn}. */
public final class Later<T> implements Future<T> {
  /** Hears how the call ended. {@code failure} is null after an answer. */
  public interface Listener<T> {
    void ended(T value, CallFailed failure);
  }

  private final Executor executor;
  private final CountDownLatch ended = new CountDownLatch(1);
  /** Null once it ended. */
  private List<Listener<? super T>> listeners = new ArrayList<Listener<? super T>>(1);
  private T value;
  private CallFailed failure;
  /** Stops the call. Null while nothing can be stopped. */
  volatile Runnable cancel;

  Later(Executor executor) {
    this.executor = executor;
  }

  static <T> Later<T> failed(Executor executor, CallFailed failure) {
    Later<T> later = new Later<T>(executor);
    later.end(null, failure);
    return later;
  }

  /** Returns false if it had ended before. */
  boolean end(T value, CallFailed failure) {
    List<Listener<? super T>> waiting;
    synchronized (this) {
      if (listeners == null) return false;
      waiting = listeners;
      listeners = null;
      this.value = value;
      this.failure = failure;
      cancel = null;
    }
    ended.countDown();
    for (Listener<? super T> listener : waiting) {
      try {
        listener.ended(value, failure);
      } catch (Throwable careless) {
        // Its own mistake, reported like any that a thread does not catch. This thread has other
        // work to do.
        Thread here = Thread.currentThread();
        here.getUncaughtExceptionHandler().uncaughtException(here, careless);
      }
    }
    return true;
  }

  /**
   * Run this when the call has ended, on the thread that brings the answer. It must return at once,
   * because that thread belongs to Rust or brings the other answers of the library too.
   */
  public void onAnswer(Listener<? super T> listener) {
    synchronized (this) {
      if (listeners != null) {
        listeners.add(listener);
        return;
      }
    }
    listener.ended(value, failure);
  }

  /**
   * Run this when the call has ended, on the executor of the library. If that refuses, it runs where
   * {@link #onAnswer} does, because whoever waits for it would never hear of the end.
   */
  public void whenDone(final Listener<? super T> listener) {
    onAnswer(
        new Listener<T>() {
          @Override
          public void ended(final T value, final CallFailed failure) {
            final AtomicBoolean told = new AtomicBoolean();
            Runnable tell =
                new Runnable() {
                  @Override
                  public void run() {
                    if (told.compareAndSet(false, true)) listener.ended(value, failure);
                  }
                };
            try {
              executor.execute(tell);
            } catch (Throwable full) {
              // It can also have run it at once, and then this is what the listener threw.
              if (told.get()) throw full;
              tell.run();
            }
          }
        });
  }

  /** Wait for the answer. Throws {@link CallFailed} itself, and stops the call when interrupted. */
  public T join() {
    try {
      ended.await();
    } catch (InterruptedException interrupted) {
      cancel(true);
      Thread.currentThread().interrupt();
      throw new CallFailed("Waiting for the answer was interrupted.", Effect.UNCERTAIN, interrupted);
    }
    return answer();
  }

  private T answer() {
    if (failure == null) return value;
    // The waiting thread has a stack worth reading, and several threads can wait.
    failure.addSuppressed(new Waited());
    throw failure;
  }

  /** Shows where the program waited. */
  private static final class Waited extends Exception {
    private static final long serialVersionUID = 1;

    Waited() {
      super("waited for here");
    }
  }

  @Override
  public T get() throws InterruptedException, ExecutionException {
    ended.await();
    if (failure != null) throw new ExecutionException(failure);
    return value;
  }

  @Override
  public T get(long time, TimeUnit unit)
      throws InterruptedException, ExecutionException, TimeoutException {
    if (!ended.await(time, unit)) throw new TimeoutException();
    return get();
  }

  /**
   * Stop the call. Ends with {@link CallFailed.Cancelled}, unless Rust cleans up first and then
   * answers. Returns false if the call had ended before.
   */
  @Override
  public boolean cancel(boolean ignored) {
    Runnable stop = cancel;
    if (stop == null) return false;
    stop.run();
    return true;
  }

  @Override
  public boolean isCancelled() {
    return isDone() && failure instanceof CallFailed.Cancelled;
  }

  @Override
  public boolean isDone() {
    return ended.getCount() == 0;
  }

  /** On Android this needs version 7. Cancelling the future stops the call. */
  public CompletableFuture<T> toCompletableFuture() {
    final CompletableFuture<T> future =
        new CompletableFuture<T>() {
          @Override
          public boolean cancel(boolean interrupts) {
            Later.this.cancel(interrupts);
            return super.cancel(interrupts);
          }
        };
    whenDone(
        new Listener<T>() {
          @Override
          public void ended(T value, CallFailed failure) {
            if (failure == null) future.complete(value);
            else future.completeExceptionally(failure);
          }
        });
    return future;
  }
}
