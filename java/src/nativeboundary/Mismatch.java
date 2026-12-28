package nativeboundary;

/** The value is of another kind than its type says. */
public final class Mismatch extends RuntimeException {
  private static final long serialVersionUID = 1;

  public Mismatch(String message) {
    // An untagged enum tries one variant after another, so this has to be cheap.
    super(message, null, false, false);
  }
}
