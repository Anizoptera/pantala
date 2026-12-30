package nativeboundary;

import static nativeboundary.Numbers.*;

import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;

/** Reads what calls/packed.rs wrote. */
final class PackedReader extends ValueReader {
  private final byte[] reply;
  /** The same bytes, because Java reads a long number fastest from here. */
  private final ByteBuffer numbers;
  private final int start;
  private int at;
  private final int end;

  /** The names that crossed so far, by their number. */
  private String[] texts = new String[16];
  private int known;
  /** How far they were taken in. Whoever comes back passes over them. */
  private int named;
  /** For which names a program asked last under this number, and where it stands among those. */
  private Names[] asked = new Names[16];
  private int[] places = new int[16];

  PackedReader(byte[] reply, int from, int end) {
    this.reply = reply;
    this.end = end;
    numbers = ByteBuffer.wrap(reply).order(ByteOrder.LITTLE_ENDIAN);
    start = at = from + 1;
  }

  private byte next() {
    if (at >= end) throw new Mismatch("the value ends too early");
    return reply[at];
  }

  private Mismatch expected(String kind) {
    return new Mismatch("expected " + kind + " at byte " + at);
  }

  /** Pass this many bytes and return where they start. */
  private int pass(int count) {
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

  @Override
  public boolean none() {
    if (next() != PACKED_NONE) return false;
    at++;
    return true;
  }

  @Override
  public boolean truth() {
    byte tag = next();
    if (tag != PACKED_TRUE && tag != PACKED_FALSE) throw expected("true or false");
    at++;
    return tag == PACKED_TRUE;
  }

  @Override
  public long whole() {
    byte tag = next();
    if (tag == PACKED_INT) return numbers.getInt(pass(5) + 1);
    if (tag == PACKED_WHOLE) return numbers.getLong(pass(9) + 1);
    if (tag == PACKED_DIGITS) throw new Mismatch("a whole number above 2^63 needs a BigInteger");
    throw expected("a whole number");
  }

  @Override
  public double number() {
    byte tag = next();
    if (tag == PACKED_REAL) return numbers.getDouble(pass(9) + 1);
    if (tag == PACKED_SHORT) return Double.parseDouble(Float.toString(shortNumber()));
    if (tag == PACKED_DIGITS) return wide().doubleValue();
    if (tag != PACKED_INT && tag != PACKED_WHOLE) throw expected("a number");
    return whole();
  }

  @Override
  public float shortNumber() {
    if (next() == PACKED_SHORT) return numbers.getFloat(pass(5) + 1);
    return (float) number();
  }

  @Override
  public BigInteger wide() {
    if (next() != PACKED_DIGITS) return BigInteger.valueOf(whole());
    at++;
    return new BigInteger(run());
  }

  @Override
  public BigInteger big() {
    pass((byte) PACKED_BIG, "a large integer");
    return new BigInteger(run());
  }

  @Override
  public byte[] bytes() {
    pass((byte) PACKED_BYTES, "bytes");
    int length = numbers.getInt(pass(4));
    int from = pass(length);
    return Arrays.copyOfRange(reply, from, from + length);
  }

  @Override
  int object(String type) {
    pass((byte) PACKED_OBJECT, "an object");
    int id = numbers.getInt(pass(4));
    if (!run().equals(type)) throw expected("a " + type);
    return id;
  }

  @Override
  public boolean isText() {
    return next() == PACKED_TEXT;
  }

  @Override
  public String text() {
    pass((byte) PACKED_TEXT, "a text");
    return run();
  }

  @Override
  public void startList() {
    pass((byte) PACKED_LIST, "a list");
  }

  @Override
  public boolean more() {
    if (next() != PACKED_END) return true;
    at++;
    return false;
  }

  @Override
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

  @Override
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

  @Override
  public String field() {
    int key = key();
    return key == KEY_END ? null : key == KEY_TEXT ? run() : texts[key];
  }

  @Override
  public void skip() {
    byte tag = next();
    at++;
    switch (tag) {
      case PACKED_NONE:
      case PACKED_FALSE:
      case PACKED_TRUE:
        return;
      case PACKED_INT:
      case PACKED_SHORT:
        pass(4);
        return;
      case PACKED_WHOLE:
      case PACKED_REAL:
        pass(8);
        return;
      case PACKED_OBJECT:
        passObject(numbers.getInt(pass(4)));
        pass(numbers.getInt(pass(4)));
        return;
      case PACKED_TEXT:
      case PACKED_DIGITS:
      case PACKED_BIG:
      case PACKED_BYTES:
        pass(numbers.getInt(pass(4)));
        return;
      case PACKED_LIST:
        while (more()) skip();
        return;
      case PACKED_RECORD:
        for (int key; (key = key()) != KEY_END; ) {
          if (key == KEY_TEXT) pass(numbers.getInt(pass(4)));
          skip();
        }
        return;
      default:
        throw expected("a value");
    }
  }

  @Override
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

  @Override
  public Object mark() {
    return at;
  }

  @Override
  public void reset(Object mark) {
    at = (Integer) mark;
  }

  @Override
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
        return anyList();
      case PACKED_RECORD:
        return anyRecord();
      case PACKED_OBJECT:
        throw new Mismatch("an object of Rust stands where the type allows any JSON");
      default:
        throw expected("a value");
    }
  }

  @Override
  void finish() {
    if (at != end) throw expected("the end");
  }

  private boolean abandoned;

  @Override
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
