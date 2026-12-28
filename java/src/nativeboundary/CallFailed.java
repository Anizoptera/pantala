package nativeboundary;

/** A call without an answer. An error the Rust function returned is an {@link Outcome} instead. */
public class CallFailed extends RuntimeException {
  private static final long serialVersionUID = 1;

  /** What may have happened before it failed. */
  public final Effect effect;

  CallFailed(String message, Effect effect, Throwable cause) {
    super(message, cause);
    this.effect = effect;
  }

  static CallFailed refused(String message) {
    return new CallFailed(message, Effect.NONE, null);
  }

  /** The caller stopped waiting. */
  public static final class Cancelled extends CallFailed {
    private static final long serialVersionUID = 1;

    Cancelled(String name, boolean started) {
      super(
          name + (started ? " was cancelled after it started." : " was cancelled before it ran."),
          started ? Effect.UNCERTAIN : Effect.NONE,
          null);
    }
  }
}
