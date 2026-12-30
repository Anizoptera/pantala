package nativeboundary;

/**
 * The fields of one record while it is read. A number stays a number, because an object for each
 * would take longer than reading it.
 */
public final class Fields {
  final long[] numbers;
  final Object[] values;
  final boolean[] found;

  Fields(int count) {
    numbers = new long[count];
    values = new Object[count];
    found = new boolean[count];
  }

  public long whole(int at) {
    return numbers[at];
  }

  public double number(int at) {
    return Double.longBitsToDouble(numbers[at]);
  }

  public boolean truth(int at) {
    return numbers[at] != 0;
  }

  /** Every other field, and a number that can be null. */
  public Object value(int at) {
    return values[at];
  }
}
