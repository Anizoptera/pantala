package nativeboundary;

import static nativeboundary.Numbers.*;

import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Writes arguments as calls/packed.rs reads them. Bytes stand beside them, and a pair names their place.
 *
 * <p>The next call takes this writer over, also after one that ran out of stack or memory. Either can
 * happen in every call of a method here, so what belongs together is made first and then stored at once.
 */
public final class ValueWriter {
  /** From here Java's own way to make UTF-8 of a text beats a loop. */
  private static final int LONG_TEXT = 48;
  /** There are more numbers of names than any program has fields. */
  private static final int MOST_NAMES = 0x8000;

  /** The library whose objects can be named here. */
  Library library;
  /** Gives functions among the arguments their numbers. */
  Lending lending;
  /** Every object that was named, held until its call has ended. */
  final List<RustObject.Hold> uses = new ArrayList<RustObject.Hold>();
  /** How many of them were given back. */
  private int given;
  final List<byte[]> beside = new ArrayList<byte[]>();
  int besideLength;
  byte[] bytes;
  /** The same bytes, because Java writes a long number fastest from here. */
  ByteBuffer numbers;
  int length;
  /** The fields that come now belong to rows, whose names and kinds crossed before the first. */
  boolean inRows;

  /** The names that crossed already and the number of the first of each. */
  private Names[] crossed = new Names[4];
  private int[] firsts = new int[4];
  private int count;
  private int last;
  private int named;

  ValueWriter() {
    keep(new byte[256]);
  }

  private void keep(byte[] bytes) {
    ByteBuffer same = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
    this.bytes = bytes;
    numbers = same;
  }

  void clear() {
    length = 0;
    library = null;
    lending = null;
    besideLength = 0;
    count = last = named = 0;
    if (!beside.isEmpty()) beside.clear();
    // One large argument must not stay in memory for good.
    if (bytes.length > Room.KEPT) keep(new byte[256]);
  }

  /** How long the request is that {@link #frame} writes. */
  int framed() {
    return beside.isEmpty() ? length : Math.addExact(length + 8, besideLength);
  }

  /** Four zero bytes tell that something stands beside the values. */
  void frame(ByteBuffer to) {
    if (!beside.isEmpty()) to.putInt(0).putInt(length);
    to.put(bytes, 0, length);
    for (byte[] part : beside) to.put(part);
  }

  /** The call has ended, so the objects it named may go. */
  void giveUses() {
    if (uses.isEmpty()) return;
    // The stack can end in here, and then this goes on later. So count before the next call.
    while (given < uses.size()) {
      RustObject.Hold use = uses.get(given);
      boolean last = use.leave();
      given++;
      if (last) use.library.release(use.id);
    }
    uses.clear();
    given = 0;
  }

  void room(int more) {
    if (bytes.length - length < more)
      keep(Arrays.copyOf(bytes, Math.max(Math.addExact(length, more), Math.min(length, 1 << 29) * 2)));
  }

  /** Every request and answer starts here. */
  void start() {
    raw(PACKED);
  }

  void startRows(Names names, byte[] kinds) {
    raw(PACKED_ROWS);
    for (int at = 0; at < kinds.length; at++) {
      field(names, at);
      raw(kinds[at]);
    }
    endRecord();
  }

  void four(int number) {
    room(4);
    numbers.putInt(length, number);
    length += 4;
  }

  // The room for a row was made before its first field.

  void wholeInRow(byte kind, long value) {
    if (kind == PACKED_INT) {
      numbers.putInt(length, (int) value);
      length += 4;
    } else {
      numbers.putLong(length, value);
      length += 8;
    }
  }

  void numberInRow(double value) {
    finite(value);
    numbers.putDouble(length, value);
    length += 8;
  }

  void numberInRow(float value) {
    finite(value);
    numbers.putFloat(length, value);
    length += 4;
  }

  void truthInRow(boolean value) {
    bytes[length++] = (byte) (value ? PACKED_TRUE : PACKED_FALSE);
  }

  private void raw(int one) {
    room(1);
    bytes[length++] = (byte) one;
  }

  private void raw(byte[] all) {
    room(all.length);
    System.arraycopy(all, 0, bytes, length, all.length);
    length += all.length;
  }

  /** A length and as many bytes. */
  private void run(byte[] all) {
    four(all.length);
    raw(all);
  }

  public void none() {
    raw(PACKED_NONE);
  }

  public void truth(boolean value) {
    raw(value ? PACKED_TRUE : PACKED_FALSE);
  }

  public void whole(long value) {
    room(9);
    if (value == (int) value) {
      bytes[length] = PACKED_INT;
      numbers.putInt(length + 1, (int) value);
      length += 5;
    } else {
      bytes[length] = PACKED_WHOLE;
      numbers.putLong(length + 1, value);
      length += 9;
    }
  }

  /** Refused as JavaScript refuses it, so that one Rust function takes the same from both. */
  private static void finite(double value) {
    if (Double.isNaN(value) || Double.isInfinite(value))
      throw new Mismatch("JSON has no word for " + value + ". Pass it in a list of numbers of its own");
  }

  public void number(double value) {
    finite(value);
    room(9);
    bytes[length] = PACKED_REAL;
    numbers.putDouble(length + 1, value);
    length += 9;
  }

  /** 0.1 as a short number stays 0.1, and as a long one it would not. */
  public void number(float value) {
    finite(value);
    room(5);
    bytes[length] = PACKED_SHORT;
    numbers.putFloat(length + 1, value);
    length += 5;
  }

  /** Text, because the reader on the other side takes digits from there. */
  public void big(BigInteger value) {
    text(value.toString());
  }

  void digits(BigInteger value) {
    if (value.bitLength() < 64) whole(value.longValue());
    else {
      raw(PACKED_DIGITS);
      run(value.toString().getBytes(Names.UTF_8));
    }
  }

  public void bytes(byte[] value) {
    startList();
    whole(besideLength);
    whole(value.length);
    endList();
    beside.add(value);
    besideLength = Math.addExact(besideLength, value.length);
  }

  public void object(RustObject object) {
    whole(use(object));
  }

  /** Keep the object until the call has ended, and return its number. */
  int use(RustObject object) {
    RustObject.Hold hold = object.hold;
    hold.take(library);
    uses.add(hold);
    return hold.id;
  }

  public void text(String value) {
    raw(PACKED_TEXT);
    letters(value);
  }

  /** The length of a text and its UTF-8. */
  private void letters(String value) {
    int count = value.length();
    if (count >= LONG_TEXT) {
      run(utf8(value));
      return;
    }
    room(4 + 3 * count);
    byte[] to = bytes;
    int start = length + 4;
    int at = start;
    for (int index = 0; index < count; index++) {
      char unit = value.charAt(index);
      if (unit < 0x80) to[at++] = (byte) unit;
      else if (unit < 0x800) {
        to[at++] = (byte) (0xc0 | unit >> 6);
        to[at++] = (byte) (0x80 | unit & 0x3f);
      } else if (!Character.isSurrogate(unit)) {
        to[at++] = (byte) (0xe0 | unit >> 12);
        to[at++] = (byte) (0x80 | unit >> 6 & 0x3f);
        to[at++] = (byte) (0x80 | unit & 0x3f);
      } else {
        // Two units become four bytes, and six were reserved.
        int point = pair(value, index++);
        to[at++] = (byte) (0xf0 | point >> 18);
        to[at++] = (byte) (0x80 | point >> 12 & 0x3f);
        to[at++] = (byte) (0x80 | point >> 6 & 0x3f);
        to[at++] = (byte) (0x80 | point & 0x3f);
      }
    }
    numbers.putInt(length, at - start);
    length = at;
  }

  private static int pair(String value, int index) {
    int point = value.codePointAt(index);
    if (point < 0x10000)
      throw new Mismatch("the text holds half of a surrogate pair at " + index);
    return point;
  }

  /** The bytes of a text. Java would write a question mark for half a pair. */
  static byte[] utf8(String value) {
    byte[] bytes = value.getBytes(Names.UTF_8);
    for (byte one : bytes) {
      if (one != '?') continue;
      for (int index = 0; index < value.length(); index++)
        if (Character.isSurrogate(value.charAt(index))) pair(value, index++);
      break;
    }
    return bytes;
  }

  public void startList() {
    raw(PACKED_LIST);
  }

  public void endList() {
    raw(PACKED_END);
  }

  public void startRecord() {
    raw(PACKED_RECORD);
  }

  private void key(int key) {
    room(2);
    numbers.putShort(length, (short) key);
    length += 2;
  }

  public void field(Names names, int index) {
    int first = first(names);
    if (first < 0) field(names.texts[index]);
    else key(first + index);
  }

  /** The number of the first of these names, which cross now if they did not before. */
  private int first(Names names) {
    if (count != 0 && crossed[last] == names) return firsts[last];
    for (int tried = 1; tried < count; tried++) {
      int at = last + tried;
      if (at >= count) at -= count;
      if (crossed[at] == names) return firsts[last = at];
    }
    if (named + names.texts.length > MOST_NAMES) return -1;
    if (count == crossed.length) {
      Names[] more = Arrays.copyOf(crossed, 2 * count);
      firsts = Arrays.copyOf(firsts, 2 * count);
      crossed = more;
    }
    raw(names.packed);
    crossed[count] = names;
    firsts[count] = named;
    named += names.texts.length;
    last = count++;
    return firsts[last];
  }

  /** The key of a map. */
  public void field(String name) {
    key(KEY_TEXT);
    letters(name);
  }

  public void endRecord() {
    key(KEY_END);
  }
}
