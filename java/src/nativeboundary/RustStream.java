package nativeboundary;

import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.NoSuchElementException;

/** Values that Rust makes one after the other. Leave it early with {@link #close}. */
public final class RustStream<T> extends RustObject implements Iterable<T> {
  private final Service service;
  private final Call<Outcome<Object, Void>> read;
  private volatile Later<?> reading;
  private volatile boolean ended;

  @SuppressWarnings("unchecked")
  RustStream(Service service, int id, Call<?> read) {
    super(service.library, id);
    this.service = service;
    this.read = (Call<Outcome<Object, Void>>) read;
  }

  /** The values that are ready next, at least one. An empty list means that there are no more. */
  public Later<List<T>> read() {
    final Later<List<T>> batch = new Later<List<T>>(service.library.executor);
    if (ended) {
      batch.end(Collections.<T>emptyList(), null);
      return batch;
    }
    final Later<Outcome<Object, Void>> answer = service.start(read, this);
    reading = answer;
    batch.cancel =
        new Runnable() {
          @Override
          public void run() {
            answer.cancel(true);
          }
        };
    // Between the test above and here another thread can have closed it.
    if (ended) answer.cancel(true);
    answer.onAnswer(
        new Later.Listener<Outcome<Object, Void>>() {
          @Override
          @SuppressWarnings("unchecked")
          public void ended(Outcome<Object, Void> outcome, CallFailed failure) {
            if (failure == null && outcome.ok) {
              // A list of numbers is one value, whatever its length.
              batch.end(
                  read.returns == 'a'
                      ? Collections.singletonList((T) outcome.value)
                      : (List<T>) outcome.value,
                  null);
              return;
            }
            boolean left = ended;
            ended = true;
            hold.close();
            // Leaving the stream stops a read on purpose.
            if (failure == null || left) batch.end(Collections.<T>emptyList(), null);
            else batch.end(null, failure);
          }
        });
    return batch;
  }

  /** Stops a read that is still waiting, which then finds no more values. */
  @Override
  public void close() {
    ended = true;
    Later<?> waiting = reading;
    if (waiting != null) waiting.cancel(true);
    super.close();
  }

  /** Waits for each value. Two iterators share the values between them. */
  @Override
  public Iterator<T> iterator() {
    return new Iterator<T>() {
      private Iterator<T> ready = Collections.<T>emptyList().iterator();
      private boolean over;

      @Override
      public boolean hasNext() {
        while (!ready.hasNext()) {
          if (over) return false;
          List<T> batch = read().join();
          over = batch.isEmpty();
          ready = batch.iterator();
        }
        return true;
      }

      @Override
      public T next() {
        if (!hasNext()) throw new NoSuchElementException();
        return ready.next();
      }

      @Override
      public void remove() {
        throw new UnsupportedOperationException();
      }
    };
  }
}
