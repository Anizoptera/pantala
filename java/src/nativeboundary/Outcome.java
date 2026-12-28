package nativeboundary;

/** The {@code Result} a Rust function returned. */
public final class Outcome<V, E> {
  /** Whether {@link #value} is the answer. */
  public final boolean ok;
  /** The {@code Ok} side, or null. */
  public final V value;
  /** The {@code Err} side, or null. */
  public final E error;

  private Outcome(boolean ok, V value, E error) {
    this.ok = ok;
    this.value = value;
    this.error = error;
  }

  public static <V, E> Outcome<V, E> ok(V value) {
    return new Outcome<V, E>(true, value, null);
  }

  public static <V, E> Outcome<V, E> error(E error) {
    return new Outcome<V, E>(false, null, error);
  }

  /** The value. Throws if the function returned an error. */
  public V orThrow() {
    if (!ok) throw new IllegalStateException("Rust returned the error " + error);
    return value;
  }

  @Override
  public boolean equals(Object other) {
    if (!(other instanceof Outcome)) return false;
    Outcome<?, ?> that = (Outcome<?, ?>) other;
    return ok == that.ok && Same.same(value, that.value) && Same.same(error, that.error);
  }

  @Override
  public int hashCode() {
    return Same.hash(ok, value, error);
  }

  @Override
  public String toString() {
    return ok ? "ok(" + Same.text(value) + ")" : "error(" + Same.text(error) + ")";
  }
}
