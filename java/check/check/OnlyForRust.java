package check;

/** Nothing in Java uses this. Only Rust does, by its name. */
public final class OnlyForRust {
  private OnlyForRust() {}

  public static String greet(String name) {
    if (name.isEmpty()) throw new IllegalArgumentException("nobody is here");
    return "Hello " + name;
  }
}
