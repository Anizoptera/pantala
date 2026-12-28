package nativeboundary;

/** How an enum without data crosses: by the names serde writes, or by numbers. */
public final class ConstantCodec<E extends Enum<E>> extends Codec<E> {
  private final E[] constants;
  private final String[] names;
  private final long[] numbers;

  private ConstantCodec(E[] constants, String[] names, long[] numbers) {
    this.constants = constants;
    this.names = names;
    this.numbers = numbers;
  }

  /** In the order of the constants. */
  public static <E extends Enum<E>> Codec<E> named(E[] constants, String... names) {
    return new ConstantCodec<E>(constants, names, null);
  }

  public static <E extends Enum<E>> Codec<E> numbered(E[] constants, long... numbers) {
    return new ConstantCodec<E>(constants, null, numbers);
  }

  @Override
  public E read(ValueReader from) {
    if (names != null) return fromKey(from.text());
    long number = from.whole();
    for (int at = 0; at < numbers.length; at++) if (numbers[at] == number) return constants[at];
    throw new Mismatch("no variant has the number " + number);
  }

  @Override
  public void write(ValueWriter to, E value) {
    if (names != null) to.text(names[value.ordinal()]);
    else to.whole(numbers[value.ordinal()]);
  }

  @Override
  public String key(E value) {
    return names != null ? names[value.ordinal()] : Long.toString(numbers[value.ordinal()]);
  }

  @Override
  public E fromKey(String key) {
    for (int at = 0; at < constants.length; at++) if (key(constants[at]).equals(key)) return constants[at];
    throw new Mismatch("no variant is called " + key);
  }
}
