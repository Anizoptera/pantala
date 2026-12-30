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
  /** All of them, as they cross once before the first of them is used. */
  final byte[] packed;

  public Names(String... texts) {
    this.texts = texts;
    byte[][] bytes = new byte[texts.length][];
    int size = 4;
    for (int at = 0; at < texts.length; at++) {
      bytes[at] = ValueWriter.utf8(texts[at]);
      size += 4 + bytes[at].length;
    }
    ByteBuffer all = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
    all.putShort((short) Numbers.KEY_NAMES).putShort((short) texts.length);
    for (byte[] one : bytes) all.putInt(one.length).put(one);
    packed = all.array();
  }

  int find(String name) {
    for (int at = 0; at < texts.length; at++) if (texts[at].equals(name)) return at;
    return UNKNOWN;
  }
}
