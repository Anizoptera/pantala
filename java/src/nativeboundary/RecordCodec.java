package nativeboundary;

import java.util.HashSet;
import java.util.LinkedHashMap;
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
  }

  /** The fields are in the order of the parts. */
  protected abstract T make(Fields fields);

  /** Give every field to one of the {@code put}, in the order of the parts. */
  protected abstract void take(T value, ValueWriter to);

  protected final void put(ValueWriter to, int at, long value) {
    to.field(names, at);
    ((Codecs.Whole<?>) (Codec<?>) parts[at].codec).write(to, value);
  }

  protected final void put(ValueWriter to, int at, double value) {
    to.field(names, at);
    to.number(value);
  }

  protected final void put(ValueWriter to, int at, float value) {
    to.field(names, at);
    to.number(value);
  }

  protected final void put(ValueWriter to, int at, boolean value) {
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
    Object start = flat ? from.mark() : null;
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

  private static Object flat(Part part, ValueReader from, Object start) {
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
