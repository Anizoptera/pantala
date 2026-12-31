package nativeboundary;

/** One field of a record. It stands on its own, because one inside a class that generated code extends would hide an author's type of the same name. */
public final class RecordPart {
  /** Null stands for a field that may be missing. */
  public static final int MAYBE = 1;
  /** Rust has another value for a missing field than for null, so leave it out. */
  public static final int OMIT = 2;
  /** Its own fields stand among these. */
  public static final int FLAT = 4;

  final String name;
  final Codec<Object> codec;
  final int flags;

  @SuppressWarnings("unchecked")
  public RecordPart(String name, Codec<?> codec, int flags) {
    this.name = name;
    this.codec = (Codec<Object>) codec;
    this.flags = flags;
  }

  boolean is(int flag) {
    return (flags & flag) != 0;
  }
}
