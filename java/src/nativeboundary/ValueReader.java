package nativeboundary;

import static nativeboundary.Numbers.*;

import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Hands out one value of a reply after the other, in the order generated code asks for them. It reads
 * what calls/packed.rs wrote.
 */
public final class ValueReader {
  /** Where the objects in this reply belong. */
  private final Library library;
  /** Every object this reply brought. Whoever reads a part again finds the same one. */
  private Map<Integer, RustObject> brought;

  private byte[] reply;
  /** The same bytes, because Java reads a long number fastest from here. */
  ByteBuffer numbers;
  private final int start;
  private int at;
  private int end;

  /** The names that crossed so far, by their number. */
  private String[] texts = new String[16];
  private int known;
  /** How far they were taken in. Whoever comes back passes over them. */
  private int named;
  /** For which names a program asked last under this number, and where it stands among those. */
  private Names[] asked = new Names[16];
  private int[] places = new int[16];

  ValueReader(byte[] reply, int from, int end, Library library) {
    this.library = library;
    this.reply = reply;
    this.end = end;
    numbers = ByteBuffer.wrap(reply).order(ByteOrder.LITTLE_ENDIAN);
    at = from;
    pass((byte) PACKED, "a value in bytes");
    start = at;
  }

  private byte next() {
    if (at >= end) throw new Mismatch("the value ends too early");
    return reply[at];
  }

  private Mismatch expected(String kind) {
    return new Mismatch("expected " + kind + " at byte " + at);
  }

  /** Pass this many bytes and return where they start. */
  int pass(int count) {
    int here = at;
    if (count < 0 || count > end - here) throw new Mismatch("the value ends too early");
    at = here + count;
    return here;
  }

  private void pass(byte tag, String kind) {
    if (next() != tag) throw expected(kind);
    at++;
  }

  private String run() {
    int length = numbers.getInt(pass(4));
    return new String(reply, pass(length), length, Names.UTF_8);
  }

  /** Whether the next value is null, which this then passes. */
  public boolean none() {
    if (next() != PACKED_NONE) return false;
    at++;
    return true;
  }

  public boolean truth() {
    byte tag = next();
    if (tag != PACKED_TRUE && tag != PACKED_FALSE) throw expected("true or false");
    at++;
    return tag == PACKED_TRUE;
  }

  public long whole() {
    byte tag = next();
    if (tag == PACKED_INT) return numbers.getInt(pass(5) + 1);
    if (tag == PACKED_WHOLE) return numbers.getLong(pass(9) + 1);
    if (tag == PACKED_DIGITS) throw new Mismatch("a whole number above 2^63 needs a BigInteger");
    throw expected("a whole number");
  }

  public double number() {
    byte tag = next();
    if (tag == PACKED_REAL) return numbers.getDouble(pass(9) + 1);
    if (tag == PACKED_SHORT) return Double.parseDouble(Float.toString(shortNumber()));
    if (tag == PACKED_DIGITS) return wide().doubleValue();
    if (tag != PACKED_INT && tag != PACKED_WHOLE) throw expected("a number");
    return whole();
  }

  /** The shortest digits of a short number, which a long one would change. */
  public float shortNumber() {
    if (next() == PACKED_SHORT) return numbers.getFloat(pass(5) + 1);
    return (float) number();
  }

  /** A whole number of any size. */
  public BigInteger wide() {
    if (next() != PACKED_DIGITS) return BigInteger.valueOf(whole());
    at++;
    return new BigInteger(run());
  }

  /** A {@code calls::BigInt}. */
  public BigInteger big() {
    pass((byte) PACKED_BIG, "a large integer");
    return new BigInteger(run());
  }

  public byte[] bytes() {
    pass((byte) PACKED_BYTES, "bytes");
    int length = numbers.getInt(pass(4));
    int from = pass(length);
    return Arrays.copyOfRange(reply, from, from + length);
  }

  /** An object of this Rust type. */
  @SuppressWarnings("unchecked")
  <T extends RustObject> T object(String type, Codecs.Wrap<T> wrap) {
    int id = object(type);
    if (brought == null) brought = new HashMap<Integer, RustObject>();
    RustObject object = brought.get(id);
    if (object == null) brought.put(id, object = wrap.wrap(library, id));
    return (T) object;
  }

  private int object(String type) {
    pass((byte) PACKED_OBJECT, "an object");
    int id = numbers.getInt(pass(4));
    if (!run().equals(type)) throw expected("a " + type);
    return id;
  }

  /** Whether the next value is a text, for an enum that writes some variants as one. */
  public boolean isText() {
    return next() == PACKED_TEXT;
  }

  public String text() {
    pass((byte) PACKED_TEXT, "a text");
    return run();
  }

  public void startList() {
    pass((byte) PACKED_LIST, "a list");
  }

  /** Whether the list goes on. When it does not, this leaves the list. */
  public boolean more() {
    if (areRows()) unfold();
    if (next() != PACKED_END) return true;
    at++;
    return false;
  }

  boolean areRows() {
    return next() == PACKED_ROWS;
  }

  byte kindInRow() {
    return reply[pass(1)];
  }

  static int sizeInRow(int kind) {
    switch (kind) {
      case PACKED_INT:
      case PACKED_SHORT:
        return 4;
      case PACKED_WHOLE:
      case PACKED_REAL:
        return 8;
      case PACKED_TRUE:
        return 1;
      default:
        throw new Mismatch("a row holds only numbers and truths");
    }
  }

  /**
   * Put ordinary records where rows stand. Only a list of the matching class reads rows as they are,
   * and everybody else sees what Rust would have written without them.
   */
  private void unfold() {
    int from = at++;
    int[] keys = new int[16];
    byte[] kinds = new byte[16];
    int fields = 0;
    int width = 0;
    int size = 3;
    for (int key; (key = key()) != KEY_END; ) {
      if (key == KEY_TEXT) throw expected("a known name");
      if (fields == keys.length) {
        keys = Arrays.copyOf(keys, 2 * fields);
        kinds = Arrays.copyOf(kinds, 2 * fields);
      }
      keys[fields] = key;
      byte kind = kinds[fields++] = kindInRow();
      width += sizeInRow(kind);
      size += 2 + (kind == PACKED_TRUE ? 0 : 1) + sizeInRow(kind);
    }
    int count = numbers.getInt(pass(4));
    int row = pass(Math.multiplyExact(count, width));
    int length = Math.addExact(from + end - at, Math.multiplyExact(count, size));
    ByteBuffer all = ByteBuffer.allocate(length).order(ByteOrder.LITTLE_ENDIAN);
    all.put(reply, 0, from);
    for (; count > 0; count--) {
      all.put((byte) PACKED_RECORD);
      for (int field = 0; field < fields; field++) {
        all.putShort((short) keys[field]);
        if (kinds[field] != PACKED_TRUE) all.put(kinds[field]);
        int bytes = sizeInRow(kinds[field]);
        all.put(reply, row, bytes);
        row += bytes;
      }
      all.putShort((short) KEY_END);
    }
    all.put(reply, at, end - at);
    reply = all.array();
    numbers = all;
    // Every name up to here is known by its number, and those of the rows no longer stand here.
    named = at = from;
    end = length;
  }

  public void startRecord() {
    pass((byte) PACKED_RECORD, "a record");
  }

  /** The number of the next name, {@code KEY_TEXT} before one that follows, or {@code KEY_END}. */
  private int key() {
    for (; ; ) {
      int key = numbers.getShort(pass(2)) & 0xffff;
      if (key != KEY_NAMES) {
        if (key >= known && key < KEY_TEXT) throw expected("a known name");
        return key;
      }
      int count = numbers.getShort(pass(2)) & 0xffff;
      for (; count > 0; count--) {
        if (at < named) {
          pass(numbers.getInt(pass(4)));
          continue;
        }
        if (known == texts.length) {
          texts = Arrays.copyOf(texts, 2 * known);
          asked = Arrays.copyOf(asked, 2 * known);
          places = Arrays.copyOf(places, 2 * known);
        }
        texts[known++] = run();
        named = at;
      }
    }
  }

  /** Its position in {@code names}, or {@link Names#UNKNOWN}. {@link Names#END} leaves the record. */
  public int field(Names names) {
    int key = key();
    if (key == KEY_END) return Names.END;
    if (key == KEY_TEXT) return names.find(run());
    if (asked[key] != names) {
      asked[key] = names;
      places[key] = names.find(texts[key]);
    }
    return places[key];
  }

  /** The name of the next field, or null at the end, which leaves the record. */
  public String field() {
    int key = key();
    return key == KEY_END ? null : key == KEY_TEXT ? run() : texts[key];
  }

  /** Pass a value. Raw JSON of any depth can stand here, so this does not call itself. */
  public void skip() {
    int depth = 0;
    BitSet records = null;
    do {
      if (depth > 0) {
        if (!records.get(depth)) {
          if (!more()) {
            depth--;
            continue;
          }
        } else {
          int key = key();
          if (key == KEY_END) {
            depth--;
            continue;
          }
          if (key == KEY_TEXT) pass(numbers.getInt(pass(4)));
        }
      }
      byte tag = next();
      at++;
      switch (tag) {
        case PACKED_NONE:
        case PACKED_FALSE:
        case PACKED_TRUE:
          break;
        case PACKED_INT:
        case PACKED_SHORT:
          pass(4);
          break;
        case PACKED_WHOLE:
        case PACKED_REAL:
          pass(8);
          break;
        case PACKED_OBJECT:
          passObject(numbers.getInt(pass(4)));
          pass(numbers.getInt(pass(4)));
          break;
        case PACKED_TEXT:
        case PACKED_DIGITS:
        case PACKED_BIG:
        case PACKED_BYTES:
          pass(numbers.getInt(pass(4)));
          break;
        case PACKED_LIST:
        case PACKED_RECORD:
          if (records == null) records = new BitSet();
          records.set(++depth, tag == PACKED_RECORD);
          break;
        default:
          throw expected("a value");
      }
    } while (depth > 0);
  }

  /** The text of this field of the record that starts here, without passing anything. */
  public String peek(String field) {
    int here = at;
    startRecord();
    String found = null;
    for (String name; (name = field()) != null; ) {
      if (name.equals(field) && isText()) {
        found = text();
        break;
      }
      skip();
    }
    at = here;
    return found;
  }

  /** Come back here with {@link #reset}, to try another variant. */
  public int mark() {
    return at;
  }

  public void reset(int mark) {
    at = mark;
  }

  /** Lists, maps, texts, {@code Boolean}, {@code Long}, {@code Double} and null. */
  public Object any() {
    switch (next()) {
      case PACKED_NONE:
        at++;
        return null;
      case PACKED_FALSE:
      case PACKED_TRUE:
        return truth();
      case PACKED_INT:
      case PACKED_WHOLE:
        return whole();
      case PACKED_REAL:
      case PACKED_SHORT:
        return number();
      case PACKED_TEXT:
        return text();
      case PACKED_DIGITS:
        return wide();
      case PACKED_BIG:
        return big();
      case PACKED_BYTES:
        return bytes();
      case PACKED_LIST:
        List<Object> all = new ArrayList<Object>();
        startList();
        while (more()) all.add(any());
        return all;
      case PACKED_RECORD:
        Map<String, Object> fields = new LinkedHashMap<String, Object>();
        startRecord();
        for (String name; (name = field()) != null; ) fields.put(name, any());
        return fields;
      case PACKED_OBJECT:
        throw new Mismatch("an object of Rust stands where the type allows any JSON");
      default:
        throw expected("a value");
    }
  }

  /** Whoever reads less than there is has misunderstood it. */
  void finish() {
    if (at != end) throw expected("the end");
  }

  private boolean abandoned;

  /** Nobody gets this reply, so nobody would close what it brought. */
  void abandon() {
    abandoned = true;
    at = start;
    skip();
  }

  private void passObject(int id) {
    if (!abandoned) return;
    RustObject object = brought == null ? null : brought.get(id);
    if (object != null) object.close();
    else library.release(id);
  }
}
