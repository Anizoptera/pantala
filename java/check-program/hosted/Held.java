package hosted;

/** A class that only Rust uses, with a member of each kind and type. */
public class Held {
  public static final String GREETING = "hé😀";
  public static int made;

  public long count;

  public Held(long count) {
    if (count < 0) throw new IllegalArgumentException("fewer than nöne");
    this.count = count;
    made++;
  }

  public static Held orNull(boolean some) {
    return some ? new Held(1) : null;
  }

  public String every(
      boolean truth, byte one, char letter, short two, int four, long eight, float half, double whole) {
    return truth + " " + one + " " + letter + " " + two + " " + four + " " + eight + " " + half + " " + whole;
  }

  public boolean not(boolean value) {
    return !value;
  }

  public byte less(byte value) {
    return (byte) (value - 1);
  }

  public char next(char value) {
    return (char) (value + 1);
  }

  public short less(short value) {
    return (short) (value - 1);
  }

  public float half(float value) {
    return value / 2;
  }

  public double half(double value) {
    return value / 2;
  }

  public byte[] reversed(byte[] bytes) {
    byte[] all = new byte[bytes.length];
    for (int at = 0; at < all.length; at++) all[at] = bytes[all.length - 1 - at];
    return all;
  }

  public long[] doubled(long[] numbers) {
    if (numbers == null) return null;
    long[] all = numbers.clone();
    for (int at = 0; at < all.length; at++) all[at] *= 2;
    return all;
  }

  public String[] split(String text) {
    return text.split(" ");
  }

  public int total(Held[] others, String... words) {
    int total = words.length;
    for (Held other : others) total += (int) other.count;
    return total;
  }

  public Held[] twice() {
    return new Held[] {this, this};
  }

  public void add(Held other) {
    count += other.count;
  }
}
