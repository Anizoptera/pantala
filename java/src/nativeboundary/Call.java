package nativeboundary;

/** How one Rust function is called. Generated, so never write one by hand. */
public final class Call<T> {
  /** After a cancellation it cleans up and then still answers. */
  public static final int ENDS_ITSELF = 1;
  /** Starts at once, however many calls run. */
  static final int UNLIMITED = 2;

  final int number;
  final String name;
  /**
   * How each argument crosses: {@code o} the object with this method, {@code n} a single number or
   * truth, {@code t} a lone text, {@code a} a list of numbers as memory, {@code j} any other value, {@code f} a
   * function.
   */
  final String takes;
  /** The same for the answer, with {@code 0} for none, {@code o} an object, {@code s} a stream. */
  final char returns;
  final Codec<?> value;
  /** Null for a function that cannot fail. */
  final Codec<?> error;
  final int flags;
  final Codec<?>[] arguments;
  final boolean singles;
  final boolean lends;
  final int arrays;
  /** Reads the stream this function returns. */
  final Call<?> read;

  public Call(
      int number,
      String name,
      String takes,
      char returns,
      Codec<?> value,
      Codec<?> error,
      int flags,
      Codec<?>... arguments) {
    this(number, name, takes, returns, value, error, flags, null, arguments);
  }

  private Call(
      int number,
      String name,
      String takes,
      char returns,
      Codec<?> value,
      Codec<?> error,
      int flags,
      Call<?> read,
      Codec<?>... arguments) {
    this.number = number;
    this.name = name;
    this.takes = takes;
    this.returns = returns;
    this.value = value;
    this.error = error;
    this.flags = flags;
    this.read = read;
    this.arguments = arguments;
    int arrays = 0;
    boolean singles = true;
    for (int at = 0; at < takes.length(); at++) {
      char kind = takes.charAt(at);
      if (kind == 'a') arrays++;
      if (kind != 'n' && !(kind == 'o' && at == 0)) singles = false;
    }
    this.arrays = arrays;
    this.singles = singles;
    lends = takes.indexOf('f') >= 0;
  }

  /** The same function, whose answer is a stream of these. {@code kind} is {@code a} or {@code j}. */
  public Call<T> streaming(int number, char kind, Codec<?> batch) {
    Call<?> read =
        new Call<Object>(number, name + "()", "o", kind, batch, Codecs.NOTHING, UNLIMITED);
    return new Call<T>(this.number, name, takes, returns, value, error, flags, read, arguments);
  }
}
