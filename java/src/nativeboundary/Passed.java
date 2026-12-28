package nativeboundary;

import java.util.concurrent.Executor;

/** A function Rust can run: until the call has ended, or for as long as it keeps the object around it. */
public abstract class Passed {
  /** Takes the answer of a function that needs time. Only the first one counts. */
  public interface Answer {
    void value(Object value);

    void failure(Throwable failure);

    /** Run this once Rust no longer waits. Only functions of an object that Rust keeps hear of it. */
    void onWithdrawn(Runnable stop);

    /** Where the function runs. */
    Executor executor();
  }

  /** Run it on this thread. */
  public abstract Object run(Object[] arguments) throws Throwable;

  /**
   * Rust waits without a thread, so the answer can come at any time. A function that waits itself is
   * interrupted once Rust no longer does.
   */
  public void start(Object[] arguments, Answer answer) {
    final Interruption interruption = new Interruption();
    answer.onWithdrawn(interruption);
    Object value;
    try {
      value = run(arguments);
    } catch (Throwable failure) {
      interruption.end();
      answer.failure(failure);
      return;
    }
    interruption.end();
    answer.value(value);
  }

  /** Reaches a thread only while it runs the function, because it does other work afterwards. */
  private static final class Interruption implements Runnable {
    private Thread running = Thread.currentThread();
    private boolean interrupted;

    @Override
    public synchronized void run() {
      if (running == null) return;
      interrupted = true;
      running.interrupt();
    }

    synchronized void end() {
      running = null;
      // Whoever runs next on this thread was not meant.
      if (interrupted) Thread.interrupted();
    }
  }

  /** What Rust passes and what it reads. */
  public static Codec<Passed> codec(Codec<?> value, Codec<?>... arguments) {
    return new Signature(value, arguments);
  }

  static final class Signature extends Codec<Passed> {
    final Codec<?> value;
    final Codec<?>[] arguments;

    Signature(Codec<?> value, Codec<?>... arguments) {
      this.value = value;
      this.arguments = arguments;
    }

    @Override
    public Passed read(ValueReader from) {
      throw new Mismatch("Rust passes no functions");
    }

    @Override
    public void write(ValueWriter to, Passed function) {
      to.whole(to.lending.lend(function, this));
    }
  }
}
