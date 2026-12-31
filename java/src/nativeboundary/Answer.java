package nativeboundary;

import java.util.concurrent.Executor;

/** Takes the answer of a function that needs time. Only the first one counts. It stands on its own, because one inside a class that generated code extends would hide an author's type of the same name. */
public interface Answer {
  void value(Object value);

  void failure(Throwable failure);

  /** Run this once Rust no longer waits. Only functions of an object that Rust keeps hear of it. */
  void onWithdrawn(Runnable stop);

  /** Where the function runs. */
  Executor executor();
}
