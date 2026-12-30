package nativeboundary;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

/** The fields of a record as they cross, so that reading or writing one makes no text of its name. */
public final class Names {
  /** The record has no more fields. */
  public static final int END = -1;
  /** A field this program does not know. Skip it. */
  public static final int UNKNOWN = -2;

  static final Charset UTF_8 = StandardCharsets.UTF_8;

  final String[] texts;
  /** Between quotes and with a colon, as serde writes it. Null if JSON writes it with an escape. */
  private final byte[][] quoted;
  /** All of them, as they cross once before the first of them is used. */
  final byte[] packed;

  public Names(String... texts) {
    this.texts = texts;
    quoted = new byte[texts.length][];
    byte[][] bytes = new byte[texts.length][];
    int size = 4;
    for (int at = 0; at < texts.length; at++) {
      bytes[at] = ValueWriter.utf8(texts[at]);
      size += 4 + bytes[at].length;
      if (isPlain(texts[at])) quoted[at] = ('"' + texts[at] + "\":").getBytes(UTF_8);
    }
    ByteBuffer all = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
    all.putShort((short) Numbers.KEY_NAMES).putShort((short) texts.length);
    for (byte[] one : bytes) all.putInt(one.length).put(one);
    packed = all.array();
  }

  private static boolean isPlain(String name) {
    for (int at = 0; at < name.length(); at++) {
      char unit = name.charAt(at);
      if (unit < ' ' || unit == '"' || unit == '\\') return false;
    }
    return true;
  }

  int find(String name) {
    for (int at = 0; at < texts.length; at++) if (texts[at].equals(name)) return at;
    return UNKNOWN;
  }

  /** The field whose quoted name starts here. Serde writes them in order, so it starts there. */
  int find(byte[] json, int from, int guess) {
    int count = quoted.length;
    for (int tried = 0; tried < count; tried++) {
      int at = (guess + tried) % count;
      if (quoted[at] != null && startsWith(json, from, quoted[at])) return at;
    }
    return UNKNOWN;
  }

  /** How long a field is there. */
  int length(int index) {
    return quoted[index].length;
  }

  private static boolean startsWith(byte[] json, int from, byte[] name) {
    if (json.length - from < name.length) return false;
    for (int at = 0; at < name.length; at++) if (json[from + at] != name[at]) return false;
    return true;
  }
}
