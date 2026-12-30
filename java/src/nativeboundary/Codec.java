package nativeboundary;

/** How one type crosses. Generated code has one for each Rust type. */
public abstract class Codec<T> {
  public abstract T read(ValueReader from);

  public abstract void write(ValueWriter to, T value);

  /** Read a field of a record. Types with a primitive in Java leave it among the numbers. */
  void read(ValueReader from, Fields to, int at) {
    to.values[at] = read(from);
  }

  /** The kind this always has in a row of numbers and truths, or zero if it has no place there. */
  int kindInRow() {
    return 0;
  }

  /** Whether null is one of the values. */
  boolean hasNull() {
    return false;
  }

  /** Write only the fields, because they stand among those of another record. */
  void fields(ValueWriter to, T value) {
    throw new Mismatch("only a type with fields can stand among those of another");
  }

  /** The text of a value that is the key of a map, where the type can be one. */
  public String key(T value) {
    throw new Mismatch("this type cannot be the key of a map");
  }

  public T fromKey(String key) {
    throw new Mismatch("this type cannot be the key of a map");
  }

  /** Numbers and truths that cross as eight bytes when nothing else stands beside them. */
  abstract static class Single<T> extends Codec<T> {
    abstract double toDouble(T value);

    abstract T fromDouble(double value);
  }

  /** Lists of numbers that cross as memory. */
  abstract static class Numbers<T> extends Codec<T> {
    abstract int size(T value);

    /** Both start and end at a whole number. */
    abstract void put(T value, java.nio.ByteBuffer to);

    abstract T take(java.nio.ByteBuffer from);
  }
}
