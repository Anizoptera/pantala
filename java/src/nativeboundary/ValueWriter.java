package nativeboundary;

import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Writes arguments as JSON. Bytes stand beside it, and the JSON names their place. */
public final class ValueWriter {
  private static final byte[] DIGITS = "0123456789abcdef".getBytes(Names.UTF_8);

  /** The library whose objects can be named here. */
  Library library;
  /** Gives functions among the arguments their numbers. */
  Lending lending;
  /** Every object that was named, held until its call has ended. */
  final List<RustObject.Hold> uses = new ArrayList<RustObject.Hold>();
  final List<byte[]> beside = new ArrayList<byte[]>();
  int besideLength;
  byte[] bytes = new byte[256];
  int length;

  void clear() {
    length = 0;
    library = null;
    lending = null;
    besideLength = 0;
    if (!beside.isEmpty()) beside.clear();
    // One large argument must not stay in memory for good.
    if (bytes.length > Room.KEPT) bytes = new byte[256];
  }

  byte[] json() {
    return Arrays.copyOf(bytes, length);
  }

  /** How long the request is that {@link #frame} writes. */
  int framed() {
    return beside.isEmpty() ? length : Math.addExact(length + 8, besideLength);
  }

  /** Four zero bytes tell that something stands beside the JSON. */
  void frame(java.nio.ByteBuffer to) {
    if (!beside.isEmpty()) to.putInt(0).putInt(length);
    to.put(bytes, 0, length);
    for (byte[] part : beside) to.put(part);
  }

  /** The call has ended, so the objects it named may go. */
  void giveUses() {
    if (uses.isEmpty()) return;
    for (RustObject.Hold use : uses) use.give();
    uses.clear();
  }

  private void room(int more) {
    if (bytes.length - length < more)
      bytes = Arrays.copyOf(bytes, Math.max(Math.addExact(length, more), Math.min(length, 1 << 29) * 2));
  }

  void raw(char one) {
    room(1);
    bytes[length++] = (byte) one;
  }

  private void raw(byte[] all) {
    room(all.length);
    System.arraycopy(all, 0, bytes, length, all.length);
    length += all.length;
  }

  /** Every value and field starts here. What stands before it says whether a comma is due. */
  private void separate() {
    if (length == 0) return;
    byte last = bytes[length - 1];
    if (last != '[' && last != '{' && last != ':') raw(',');
  }

  public void none() {
    separate();
    raw(NULL);
  }

  private static final byte[] NULL = "null".getBytes(Names.UTF_8);
  private static final byte[] TRUE = "true".getBytes(Names.UTF_8);
  private static final byte[] FALSE = "false".getBytes(Names.UTF_8);

  public void truth(boolean value) {
    separate();
    raw(value ? TRUE : FALSE);
  }

  public void whole(long value) {
    separate();
    if (value >= 0 && value < 10) raw((char) ('0' + value));
    else raw(Long.toString(value).getBytes(Names.UTF_8));
  }

  public void number(double value) {
    if (Double.isNaN(value) || Double.isInfinite(value))
      throw new Mismatch("JSON has no word for " + value + ". Pass it in a list of numbers of its own");
    separate();
    raw(Double.toString(value).getBytes(Names.UTF_8));
  }

  /** 0.1 as a short number stays 0.1, and as a long one it would not. */
  public void number(float value) {
    if (Float.isNaN(value) || Float.isInfinite(value)) number((double) value);
    separate();
    raw(Float.toString(value).getBytes(Names.UTF_8));
  }

  /** Text, because the reader on the other side takes digits from there. */
  public void big(BigInteger value) {
    text(value.toString());
  }

  void digits(BigInteger value) {
    separate();
    raw(value.toString().getBytes(Names.UTF_8));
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
    separate();
    int count = value.length();
    room(Math.addExact(Math.multiplyExact(3, count), 2));
    byte[] to = bytes;
    int at = length;
    to[at++] = '"';
    for (int index = 0; index < count; index++) {
      char unit = value.charAt(index);
      if (unit < 0x80) {
        if (unit >= ' ' && unit != '"' && unit != '\\') {
          to[at++] = (byte) unit;
          continue;
        }
        // Up to six bytes where three were reserved.
        length = at;
        room(3 * (count - index) + 8);
        to = bytes;
        to[at++] = '\\';
        if (unit == '"' || unit == '\\') to[at++] = (byte) unit;
        else {
          to[at++] = 'u';
          to[at++] = '0';
          to[at++] = '0';
          to[at++] = DIGITS[unit >> 4];
          to[at++] = DIGITS[unit & 15];
        }
      } else if (unit < 0x800) {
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
    to[at++] = '"';
    length = at;
  }

  private static int pair(String value, int index) {
    int point = value.codePointAt(index);
    if (point < 0x10000)
      throw new Mismatch("the text holds half of a surrogate pair at " + index);
    return point;
  }

  /** The bytes of a text that crosses alone. Java would write a question mark for half a pair. */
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
    separate();
    raw('[');
  }

  public void endList() {
    raw(']');
  }

  public void startRecord() {
    separate();
    raw('{');
  }

  public void field(Names names, int index) {
    separate();
    raw(names.written[index]);
  }

  /** The key of a map. */
  public void field(String name) {
    text(name);
    raw(':');
  }

  public void endRecord() {
    raw('}');
  }
}
