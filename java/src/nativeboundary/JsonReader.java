package nativeboundary;

import java.math.BigInteger;
import java.util.Arrays;

/**
 * Reads the JSON that serde wrote. Commas and colons count as spaces, because serde never leaves one
 * out. A list that starts with a secret number stands for something JSON has no word for.
 */
final class JsonReader extends ValueReader {
  /** The first byte of JSON with something beside it, and the length of what precedes the JSON. */
  private static final byte BESIDE = 2;
  private static final int HEADER = 16;

  private final byte[] json;
  private int at;
  private final int end;
  /** Where the bytes beside the JSON end. They start where it ends. */
  private final int last;
  private int guess;
  /** Whether anything can stand beside the JSON. */
  private final boolean packed;
  private final int start;
  /** Leave lists that stand for something else as they are. */
  private boolean raw;
  /** The Rust type of the object that is read now. */
  private String wanted;

  JsonReader(byte[] reply, int from, int end) {
    json = reply;
    last = end;
    packed = from < end && reply[from] == BESIDE;
    if (packed) {
      at = from + HEADER;
      this.end = at + word(reply, from + 4);
      if (this.end < at || this.end > end) throw new Mismatch("the reply is shorter than it says");
    } else {
      at = from;
      this.end = end;
    }
    start = at;
  }

  static int word(byte[] from, int at) {
    return from[at] & 255
        | (from[at + 1] & 255) << 8
        | (from[at + 2] & 255) << 16
        | (from[at + 3] & 255) << 24;
  }

  private byte next() {
    while (at < end) {
      byte one = json[at];
      if (one > ' ' && one != ',' && one != ':') return one;
      at++;
    }
    throw new Mismatch("the value ends too early");
  }

  private Mismatch expected(String kind) {
    return new Mismatch("expected " + kind + " at byte " + at);
  }

  private void pass(char one, String kind) {
    if (next() != one) throw expected(kind);
    at++;
  }

  private boolean word(String word) {
    if (end - at < word.length()) return false;
    for (int index = 0; index < word.length(); index++)
      if (json[at + index] != word.charAt(index)) return false;
    at += word.length();
    return true;
  }

  @Override
  public boolean none() {
    return next() == 'n' && word("null");
  }

  @Override
  public boolean truth() {
    byte first = next();
    if (first == 't' && word("true")) return true;
    if (first == 'f' && word("false")) return false;
    throw expected("true or false");
  }

  @Override
  public long whole() {
    byte first = next();
    boolean negative = first == '-';
    int from = at;
    int index = negative ? at + 1 : at;
    long value = 0;
    int start = index;
    for (; index < end; index++) {
      int digit = json[index] - '0';
      if (digit < 0 || digit > 9) break;
      // Counted below zero, where there is room for one more.
      if (value < -922337203685477580L || value == -922337203685477580L && digit > (negative ? 8 : 7))
        throw new Mismatch("a whole number above 2^63 needs a BigInteger");
      value = value * 10 - digit;
    }
    if (index == start || index < end && (json[index] == '.' || (json[index] | 32) == 'e')) {
      at = from;
      throw expected("a whole number");
    }
    at = index;
    return negative ? value : -value;
  }

  /** The digits of a number, or the word serde has no digits for. */
  private String digits() {
    byte first = next();
    if (first == '[') {
      String word = (String) beside('n');
      return word;
    }
    int from = at;
    while (at < end) {
      byte one = json[at];
      if (one >= '0' && one <= '9' || one == '-' || one == '+' || one == '.' || (one | 32) == 'e') at++;
      else break;
    }
    if (from == at) throw expected("a number");
    return ascii(from, at);
  }

  @SuppressWarnings("deprecation")
  private String ascii(int from, int to) {
    return new String(json, 0, from, to - from);
  }

  @Override
  public double number() {
    // Most numbers are short and whole.
    byte first = next();
    int index = at;
    int value = 0;
    while (index < end && index - at < 9 && json[index] >= '0' && json[index] <= '9')
      value = value * 10 + json[index++] - '0';
    if (index > at && index < end && (json[index] == ',' || json[index] == '}' || json[index] == ']')) {
      at = index;
      return value;
    }
    if (first == '"' || first == '{') throw expected("a number");
    return Double.parseDouble(digits());
  }

  @Override
  public float shortNumber() {
    byte first = next();
    if (first == '"' || first == '{') throw expected("a number");
    return Float.parseFloat(digits());
  }

  @Override
  public boolean isText() {
    return next() == '"';
  }

  @Override
  public String text() {
    pass('"', "a text");
    int from = at;
    while (at < end) {
      byte one = json[at];
      if (one == '"') return new String(json, from, at++ - from, Names.UTF_8);
      if (one == '\\') return escaped(from);
      at++;
    }
    throw expected("the end of a text");
  }

  private String escaped(int from) {
    StringBuilder text = new StringBuilder();
    while (at < end) {
      byte one = json[at];
      if (one != '"' && one != '\\') {
        at++;
        continue;
      }
      text.append(new String(json, from, at - from, Names.UTF_8));
      if (one == '"') {
        at++;
        return text.toString();
      }
      byte kind = json[at + 1];
      at += 2;
      switch (kind) {
        case 'n': text.append('\n'); break;
        case 't': text.append('\t'); break;
        case 'r': text.append('\r'); break;
        case 'b': text.append('\b'); break;
        case 'f': text.append('\f'); break;
        case 'u':
          text.append((char) Integer.parseInt(ascii(at, at + 4), 16));
          at += 4;
          break;
        default: text.append((char) kind);
      }
      from = at;
    }
    throw expected("the end of a text");
  }

  @Override
  public void startList() {
    pass('[', "a list");
  }

  @Override
  public boolean more() {
    if (next() != ']') return true;
    at++;
    return false;
  }

  @Override
  public void startRecord() {
    pass('{', "a record");
    guess = 0;
  }

  @Override
  public int field(Names names) {
    if (next() == '}') {
      at++;
      return Names.END;
    }
    int found = names.find(json, at, guess);
    if (found >= 0) {
      at += names.written[found].length;
      guess = found + 1;
      return found;
    }
    // Written with an escape, or from a map.
    found = names.find(text());
    return found;
  }

  @Override
  public String field() {
    if (next() == '}') {
      at++;
      return null;
    }
    return text();
  }

  @Override
  public void skip() {
    int depth = 0;
    do {
      byte one = next();
      at++;
      if (one == '[' || one == '{') depth++;
      else if (one == ']' || one == '}') depth--;
      else if (one == '"') {
        while (json[at] != '"') at += json[at] == '\\' ? 2 : 1;
        at++;
      } else while (at < end && json[at] > ' ' && ",]}:".indexOf(json[at]) < 0) at++;
    } while (depth > 0);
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
    guess = 0;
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

  /** `[secret, "digits"]`, `[secret, number, "Class"]` or `[secret, start, length]`. */
  private Object beside(char kind) {
    startList();
    skip();
    Object found;
    if (isText()) {
      if (kind != 'n') throw expected("something else beside the JSON");
      found = text();
    } else {
      long first = whole();
      if (isText()) {
        if (kind != 'o') throw expected("something else beside the JSON");
        if (!text().equals(wanted)) throw expected("a " + wanted);
        // Numbers of objects use all 32 bits.
        found = (int) first;
      } else {
        long length = whole();
        long start = end + first;
        if (kind != 'b' || first < 0 || length < 0 || start + length > last) throw expected("bytes beside the JSON");
        found = Arrays.copyOfRange(json, (int) start, (int) (start + length));
      }
    }
    if (more()) throw expected("the end of a list");
    return found;
  }

  @Override
  public BigInteger wide() {
    if (next() == '"' || json[at] == '{') throw expected("a whole number");
    return new BigInteger(digits());
  }

  @Override
  public BigInteger big() {
    if (next() != '[') throw expected("a large integer");
    return new BigInteger((String) beside('n'));
  }

  @Override
  public byte[] bytes() {
    if (next() != '[') throw expected("bytes");
    return (byte[]) beside('b');
  }

  @Override
  int object(String type) {
    if (next() != '[') throw expected("an object");
    wanted = type;
    return (Integer) beside('o');
  }

  /** Bytes, a number JSON has no word for, or an object, whose class nobody named here. */
  private Object unnamed() {
    int here = at;
    startList();
    skip();
    if (isText()) {
      String word = text();
      more();
      char last = word.charAt(word.length() - 1);
      return last >= '0' && last <= '9' ? (Object) new BigInteger(word) : (Object) Double.valueOf(word);
    }
    skip();
    boolean object = isText();
    at = here;
    if (object) throw new Mismatch("an object of Rust stands where the type allows any JSON");
    return beside('b');
  }

  private boolean startsWithSecret() {
    if (!packed || raw) return false;
    int here = at;
    startList();
    byte first = next();
    boolean found = first >= '0' && first <= '9' && number() == secret();
    at = here;
    return found;
  }

  private double secret() {
    return Double.longBitsToDouble(
        word(json, start - HEADER + 8) & 0xffffffffL | (long) word(json, start - HEADER + 12) << 32);
  }

  @Override
  public Object any() {
    switch (next()) {
      case '"': return text();
      case '[': return startsWithSecret() ? unnamed() : anyList();
      case '{': return anyRecord();
      case 't':
      case 'f': return truth();
      case 'n':
        if (none()) return null;
        throw expected("null");
      default:
        int here = at;
        String digits = digits();
        if (digits.indexOf('.') >= 0 || digits.indexOf('e') >= 0) return Double.parseDouble(digits);
        if (digits.length() < 19) return Long.parseLong(digits);
        BigInteger large = new BigInteger(digits);
        return large.bitLength() < 64 ? (Object) large.longValue() : large;
    }
  }

  @Override
  void finish() {
    while (at < end) {
      if (json[at] > ' ') throw expected("the end");
      at++;
    }
  }

  /** Objects stand in lists that start with the secret. */
  @Override
  void abandon() {
    if (!packed) return;
    raw = true;
    at = start;
    release(any(), secret());
  }

  private void release(Object value, double secret) {
    if (value instanceof java.util.Map) {
      for (Object child : ((java.util.Map<?, ?>) value).values()) release(child, secret);
    } else if (value instanceof java.util.List) {
      java.util.List<?> list = (java.util.List<?>) value;
      if (list.size() == 3
          && list.get(0) instanceof Number
          && ((Number) list.get(0)).doubleValue() == secret
          && list.get(2) instanceof String) {
        int id = ((Number) list.get(1)).intValue();
        RustObject known = brought == null ? null : brought.get(id);
        if (known != null) known.close();
        else library.release(id);
      } else for (Object child : list) release(child, secret);
    }
  }
}
