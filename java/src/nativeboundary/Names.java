package nativeboundary;

import java.nio.charset.StandardCharsets;

/** The fields of a record as they stand in JSON, so that reading one makes no text of its name. */
public final class Names {
  /** The record has no more fields. */
  public static final int END = -1;
  /** A field this program does not know. Skip it. */
  public static final int UNKNOWN = -2;

  final String[] texts;
  /** Between quotes and with a colon, ready to write. */
  final byte[][] written;

  public Names(String... texts) {
    this.texts = texts;
    written = new byte[texts.length][];
    for (int at = 0; at < texts.length; at++) {
      ValueWriter name = new ValueWriter();
      name.text(texts[at]);
      name.raw(':');
      written[at] = name.json();
    }
  }

  int find(String name) {
    for (int at = 0; at < texts.length; at++) if (texts[at].equals(name)) return at;
    return UNKNOWN;
  }

  /** The field whose quoted name starts here. Serde writes them in order, so it starts there. */
  int find(byte[] json, int from, int guess) {
    int count = written.length;
    for (int tried = 0; tried < count; tried++) {
      int at = (guess + tried) % count;
      if (startsWith(json, from, written[at])) return at;
    }
    return UNKNOWN;
  }

  private static boolean startsWith(byte[] json, int from, byte[] name) {
    if (json.length - from < name.length) return false;
    for (int at = 0; at < name.length; at++) if (json[from + at] != name[at]) return false;
    return true;
  }

  static final java.nio.charset.Charset UTF_8 = StandardCharsets.UTF_8;
}
