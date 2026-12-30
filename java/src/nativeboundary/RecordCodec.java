package nativeboundary;

import static nativeboundary.Numbers.*;

import java.nio.ByteBuffer;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** How a class with named fields crosses. Generated code says only how to make one and take it apart. */
public abstract class RecordCodec<T> extends Codec<T> {
  /** One field. */
  public static final class Part {
    /** Null stands for a field that may be missing. */
    public static final int MAYBE = 1;
    /** Rust has another value for a missing field than for null, so leave it out. */
    public static final int OMIT = 2;
    /** Its own fields stand among these. */
    public static final int FLAT = 4;

    final String name;
    final Codec<Object> codec;
    final int flags;

    @SuppressWarnings("unchecked")
    public Part(String name, Codec<?> codec, int flags) {
      this.name = name;
      this.codec = (Codec<Object>) codec;
      this.flags = flags;
    }

    boolean is(int flag) {
      return (flags & flag) != 0;
    }
  }

  private final Part[] parts;
  private final Names names;
  private final boolean flat;
  /** The kind of each field in a row. Null for a record that holds anything but numbers and truths. */
  private final byte[] kinds;
  /** The codec of each field that is a whole number. */
  private final Codecs.Whole<?>[] wholes;
  /** How many bytes a row has. */
  private final int width;

  protected RecordCodec(Part... parts) {
    this.parts = parts;
    String[] texts = new String[parts.length];
    boolean flat = false;
    for (int at = 0; at < parts.length; at++) {
      // No field of JSON is looked up under the name of a flat one, because its place is the record.
      texts[at] = parts[at].is(Part.FLAT) ? "\0" + at : parts[at].name;
      flat |= parts[at].is(Part.FLAT);
    }
    names = new Names(texts);
    this.flat = flat;
    byte[] kinds = new byte[parts.length];
    wholes = new Codecs.Whole<?>[parts.length];
    int width = 0;
    for (int at = 0; at < parts.length; at++) {
      if ((Codec<?>) parts[at].codec instanceof Codecs.Whole) wholes[at] = (Codecs.Whole<?>) (Codec<?>) parts[at].codec;
      int kind = parts[at].flags == 0 ? parts[at].codec.kindInRow() : 0;
      if (kind == 0) kinds = null;
      if (kinds == null) continue;
      kinds[at] = (byte) kind;
      width += ValueReader.sizeInRow(kind);
    }
    this.kinds = width == 0 ? null : kinds;
    this.width = width;
  }

  boolean fitsRow() {
    return kinds != null;
  }

  /** Read the records that stand here as rows, or nothing if they are others than these. */
  final boolean readRows(ValueReader from, List<T> to) {
    if (!from.areRows()) return false;
    int start = from.mark();
    from.pass(1);
    for (int at = 0; at < kinds.length; at++) {
      if (from.field(names) == at && from.kindInRow() == kinds[at]) continue;
      from.reset(start);
      return false;
    }
    if (from.field(names) != Names.END) {
      from.reset(start);
      return false;
    }
    int count = from.numbers.getInt(from.pass(4));
    if (count < 0) throw new Mismatch("a list is too long for Java");
    int place = from.pass(Math.multiplyExact(count, width));
    ByteBuffer bytes = from.numbers;
    Fields fields = new Fields(kinds.length);
    long[] numbers = fields.numbers;
    for (; count > 0; count--) {
      for (int at = 0; at < kinds.length; at++) {
        switch (kinds[at]) {
          case PACKED_INT:
            numbers[at] = wholes[at].checked(bytes.getInt(place));
            place += 4;
            break;
          case PACKED_WHOLE:
            numbers[at] = wholes[at].checked(bytes.getLong(place));
            place += 8;
            break;
          case PACKED_REAL:
            numbers[at] = bytes.getLong(place);
            place += 8;
            break;
          case PACKED_SHORT:
            numbers[at] = Double.doubleToRawLongBits(bytes.getFloat(place));
            place += 4;
            break;
          default:
            numbers[at] = bytes.get(place) == PACKED_TRUE ? 1 : 0;
            place++;
        }
      }
      to.add(make(fields));
    }
    return true;
  }

  final void writeRows(ValueWriter to, List<T> all) {
    if (all.isEmpty()) return;
    to.startRows(names, kinds);
    int place = to.length;
    to.four(0);
    int count = 0;
    to.inRows = true;
    try {
      for (T one : all) {
        to.room(width);
        take(one, to);
        count++;
      }
    } finally {
      to.inRows = false;
    }
    to.numbers.putInt(place, count);
  }

  /** The fields are in the order of the parts. */
  protected abstract T make(Fields fields);

  /** Give every field to one of the {@code put}, in the order of the parts. */
  protected abstract void take(T value, ValueWriter to);

  protected final void put(ValueWriter to, int at, long value) {
    if (to.inRows) {
      to.wholeInRow(kinds[at], wholes[at].checked(value));
      return;
    }
    to.field(names, at);
    wholes[at].write(to, value);
  }

  protected final void put(ValueWriter to, int at, double value) {
    if (to.inRows) {
      to.numberInRow(value);
      return;
    }
    to.field(names, at);
    to.number(value);
  }

  protected final void put(ValueWriter to, int at, float value) {
    if (to.inRows) {
      to.numberInRow(value);
      return;
    }
    to.field(names, at);
    to.number(value);
  }

  protected final void put(ValueWriter to, int at, boolean value) {
    if (to.inRows) {
      to.truthInRow(value);
      return;
    }
    to.field(names, at);
    to.truth(value);
  }

  protected final void put(ValueWriter to, int at, Object value) {
    Part part = parts[at];
    if (part.is(Part.FLAT)) {
      if (value != null) part.codec.fields(to, value);
      return;
    }
    if (value == null && part.is(Part.OMIT)) return;
    if (value == null && !part.is(Part.MAYBE) && !part.codec.hasNull())
      throw new Mismatch("the field " + part.name + " is null");
    to.field(names, at);
    part.codec.write(to, value);
  }

  @Override
  public final T read(ValueReader from) {
    Fields fields = new Fields(parts.length);
    int start = from.mark();
    from.startRecord();
    for (int at; (at = from.field(names)) != Names.END; ) {
      if (at < 0) from.skip();
      else {
        parts[at].codec.read(from, fields, at);
        fields.found[at] = true;
      }
    }
    // Each flat part reads the same record again and passes over what is not its own.
    for (int at = 0; at < parts.length; at++) {
      Part part = parts[at];
      if (part.is(Part.FLAT)) {
        from.reset(start);
        fields.values[at] = part.codec instanceof Rest ? ((Rest) part.codec).read(from, known()) : flat(part, from, start);
      } else if (!fields.found[at] && !part.is(Part.MAYBE)) throw new Mismatch("the field " + part.name + " is missing");
    }
    return make(fields);
  }

  private static Object flat(Part part, ValueReader from, int start) {
    if (!part.is(Part.MAYBE)) return part.codec.read(from);
    try {
      return part.codec.read(from);
    } catch (Mismatch absent) {
      // Serde has no null among the fields of another record.
      from.reset(start);
      from.skip();
      return null;
    }
  }

  /** The names that belong to a field, so that a flat map gets only the others. */
  private Set<String> known() {
    Set<String> all = new HashSet<String>();
    for (Part part : parts) {
      if (!part.is(Part.FLAT)) all.add(part.name);
      else if (part.codec instanceof RecordCodec) all.addAll(((RecordCodec<?>) (Codec<?>) part.codec).known());
    }
    return all;
  }

  @Override
  public final void write(ValueWriter to, T value) {
    to.startRecord();
    fields(to, value);
    to.endRecord();
  }

  @Override
  void fields(ValueWriter to, T value) {
    take(value, to);
  }

  /** A map that holds every field nothing else took. */
  static final class Rest extends Codec<Object> {
    private final Codec<Object> value;

    @SuppressWarnings("unchecked")
    Rest(Codec<?> value) {
      this.value = (Codec<Object>) value;
    }

    Map<String, Object> read(ValueReader from, Set<String> known) {
      Map<String, Object> rest = new LinkedHashMap<String, Object>();
      from.startRecord();
      for (String name; (name = from.field()) != null; ) {
        if (known.contains(name)) from.skip();
        else rest.put(name, value.read(from));
      }
      return rest;
    }

    @Override
    public Object read(ValueReader from) {
      return read(from, new HashSet<String>());
    }

    @Override
    public void write(ValueWriter to, Object rest) {
      to.startRecord();
      fields(to, rest);
      to.endRecord();
    }

    @Override
    void fields(ValueWriter to, Object rest) {
      for (Map.Entry<?, ?> entry : ((Map<?, ?>) rest).entrySet()) {
        to.field((String) entry.getKey());
        value.write(to, entry.getValue());
      }
    }
  }

  /** The codec of a flat map. */
  public static Codec<Object> rest(Codec<?> value) {
    return new Rest(value);
  }
}
