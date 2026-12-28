package nativeboundary;

import java.math.BigInteger;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Hands out one reply value after the other, in the order generated code asks for them. The reply is
 * JSON or columns, and nobody above can tell which.
 */
public abstract class ValueReader {
  /** Where the objects in this reply belong. */
  Library library;

  /** Whether the next value is null, which this then passes. */
  public abstract boolean none();

  public abstract boolean truth();

  public abstract long whole();

  public abstract double number();

  /** The shortest digits of a short number, which a long one would change. */
  public abstract float shortNumber();

  public abstract String text();

  /** Whether the next value is a text, for an enum that writes some variants as one. */
  public abstract boolean isText();

  public abstract void startList();

  /** Whether the list goes on. When it does not, this leaves the list. */
  public abstract boolean more();

  public abstract void startRecord();

  /** Its position in {@code names}, or {@link Names#UNKNOWN}. {@link Names#END} leaves the record. */
  public abstract int field(Names names);

  /** The name of the next field, or null at the end, which leaves the record. */
  public abstract String field();

  public abstract void skip();

  /** The text of this field of the record that starts here, without passing anything. */
  public abstract String peek(String field);

  /** Come back here with {@link #reset}, to try another variant. */
  public abstract Object mark();

  public abstract void reset(Object mark);

  /** A whole number of any size, written as one. */
  public BigInteger wide() {
    return BigInteger.valueOf(whole());
  }

  public BigInteger big() {
    throw new Mismatch("a large integer stands only in JSON");
  }

  public byte[] bytes() {
    throw new Mismatch("bytes stand only beside JSON");
  }

  /** Every object this reply brought. Whoever reads a part again finds the same one. */
  Map<Integer, RustObject> brought;

  /** An object of this Rust type. */
  @SuppressWarnings("unchecked")
  final <T extends RustObject> T object(String type, Codecs.Wrap<T> wrap) {
    int id = object(type);
    if (brought == null) brought = new java.util.HashMap<Integer, RustObject>();
    RustObject object = brought.get(id);
    if (object == null) brought.put(id, object = wrap.wrap(library, id));
    return (T) object;
  }

  int object(String type) {
    throw new Mismatch("an object stands only in JSON");
  }

  /** Nobody gets this reply, so nobody would close what it brought. */
  void abandon() {}

  /** Lists, maps, texts, {@code Boolean}, {@code Long}, {@code Double} and null. */
  public abstract Object any();

  final List<Object> anyList() {
    List<Object> all = new ArrayList<Object>();
    startList();
    while (more()) all.add(any());
    return all;
  }

  final Map<String, Object> anyRecord() {
    Map<String, Object> all = new LinkedHashMap<String, Object>();
    startRecord();
    for (String name; (name = field()) != null; ) all.put(name, any());
    return all;
  }

  /** Whoever reads less than there is has misunderstood it. */
  abstract void finish();

  static ValueReader of(byte[] reply, int from, int end, Library library) {
    ValueReader reader =
        from < end && reply[from] == ColumnReader.COLUMNS
            ? new ColumnReader(reply, from, end)
            : new JsonReader(reply, from, end);
    reader.library = library;
    return reader;
  }
}
