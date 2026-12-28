package nativeboundary;

/** A function a program lends to Rust until the call it was passed to has ended. */
public abstract class Passed {
  /** Takes the answer of a function that needs time. Only the first one counts. */
  public interface Answer {
    void value(Object value);

    void failure(Throwable failure);
  }

  /** Run it on this thread. */
  public abstract Object run(Object[] arguments) throws Throwable;

  /** Rust waits without a thread, so the answer can come at any time. */
  public void start(Object[] arguments, Answer answer) {
    Object value;
    try {
      value = run(arguments);
    } catch (Throwable failure) {
      answer.failure(failure);
      return;
    }
    answer.value(value);
  }

  /** What Rust passes and what it reads. */
  public static Codec<Passed> codec(final Codec<?> value, final Codec<?>... arguments) {
    return new Codec<Passed>() {
      @Override
      public Passed read(ValueReader from) {
        throw new Mismatch("Rust passes no functions");
      }

      @Override
      public void write(ValueWriter to, Passed function) {
        to.whole(to.lending.lend(function, value, arguments));
      }
    };
  }
}
