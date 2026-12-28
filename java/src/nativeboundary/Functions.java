package nativeboundary;

/** Where Rust enters Java. Every {@link Carrier} finds this method by its name. */
final class Functions {
  private Functions() {}

  static void invoke(int slot, int length) {
    Lending.invoke(slot, length);
  }
}
