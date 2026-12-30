package nativeboundary;

import static nativeboundary.Numbers.*;

import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** How the types cross that every program has. */
public final class Codecs {
  private Codecs() {}

  /** A whole number of a Rust type that ends at these. */
  abstract static class Whole<T extends Number> extends Codec.Single<T> {
    private final long least;
    private final long most;

    Whole(long least, long most) {
      this.least = least;
      this.most = most;
    }

    abstract T of(long value);

    final long checked(long value) {
      if (value < least || value > most)
        throw new Mismatch(value + " does not fit. Rust takes " + least + " to " + most);
      return value;
    }

    @Override
    int kindInRow() {
      return least < Integer.MIN_VALUE || most > Integer.MAX_VALUE ? PACKED_WHOLE : PACKED_INT;
    }

    @Override
    public T read(ValueReader from) {
      return of(checked(from.whole()));
    }

    @Override
    void read(ValueReader from, Fields to, int at) {
      to.numbers[at] = checked(from.whole());
    }

    @Override
    public void write(ValueWriter to, T value) {
      write(to, value.longValue());
    }

    final void write(ValueWriter to, long value) {
      to.whole(checked(value));
    }

    @Override
    double toDouble(T value) {
      long whole = checked(value.longValue());
      if (whole > MOST_EXACT || whole < -MOST_EXACT)
        throw new Mismatch(whole + " is above 2^53, where a number that crosses alone gets rounded");
      return whole;
    }

    @Override
    T fromDouble(double value) {
      return of(checked((long) value));
    }

    @Override
    public String key(T value) {
      return Long.toString(checked(value.longValue()));
    }

    @Override
    public T fromKey(String key) {
      return of(checked(Long.parseLong(key)));
    }
  }

  private static final long MOST_EXACT = (1L << 53) - 1;

  private static final class WholeInt extends Whole<Integer> {
    WholeInt(long least, long most) {
      super(least, most);
    }

    @Override
    Integer of(long value) {
      return (int) value;
    }
  }

  private static final class WholeLong extends Whole<Long> {
    WholeLong(long least, long most) {
      super(least, most);
    }

    @Override
    Long of(long value) {
      return value;
    }
  }

  public static final Codec<Byte> I8 = new Whole<Byte>(-128, 127) {
    @Override
    Byte of(long value) {
      return (byte) value;
    }
  };
  public static final Codec<Short> I16 = new Whole<Short>(-32768, 32767) {
    @Override
    Short of(long value) {
      return (short) value;
    }
  };
  public static final Codec<Integer> I32 = new WholeInt(Integer.MIN_VALUE, Integer.MAX_VALUE);
  public static final Codec<Integer> U8 = new WholeInt(0, 255);
  public static final Codec<Integer> U16 = new WholeInt(0, 65535);
  public static final Codec<Long> U32 = new WholeLong(0, 0xffffffffL);
  public static final Codec<Long> I64 = new WholeLong(Long.MIN_VALUE, Long.MAX_VALUE);
  /** A Rust value of 2^63 or more is refused. {@code calls::BigInt} carries any. */
  public static final Codec<Long> U64 = new WholeLong(0, Long.MAX_VALUE);

  public static final Codec<Double> F64 = new Codec.Single<Double>() {
    @Override
    int kindInRow() {
      return PACKED_REAL;
    }

    @Override
    public Double read(ValueReader from) {
      return from.number();
    }

    @Override
    void read(ValueReader from, Fields to, int at) {
      to.numbers[at] = Double.doubleToRawLongBits(from.number());
    }

    @Override
    public void write(ValueWriter to, Double value) {
      to.number(value.doubleValue());
    }

    @Override
    double toDouble(Double value) {
      return value;
    }

    @Override
    Double fromDouble(double value) {
      return value;
    }
  };

  public static final Codec<Float> F32 = new Codec<Float>() {
    @Override
    int kindInRow() {
      return PACKED_SHORT;
    }

    @Override
    public Float read(ValueReader from) {
      return from.shortNumber();
    }

    @Override
    void read(ValueReader from, Fields to, int at) {
      // Every short number is also a long one.
      to.numbers[at] = Double.doubleToRawLongBits(from.shortNumber());
    }

    @Override
    public void write(ValueWriter to, Float value) {
      to.number(value.floatValue());
    }
  };

  public static final Codec<Boolean> BOOL = new Codec.Single<Boolean>() {
    @Override
    int kindInRow() {
      return PACKED_TRUE;
    }

    @Override
    public Boolean read(ValueReader from) {
      return from.truth();
    }

    @Override
    void read(ValueReader from, Fields to, int at) {
      to.numbers[at] = from.truth() ? 1 : 0;
    }

    @Override
    public void write(ValueWriter to, Boolean value) {
      to.truth(value);
    }

    @Override
    double toDouble(Boolean value) {
      return value ? 1 : 0;
    }

    @Override
    Boolean fromDouble(double value) {
      return value != 0;
    }

    @Override
    public String key(Boolean value) {
      return value.toString();
    }

    @Override
    public Boolean fromKey(String key) {
      return "true".equals(key);
    }
  };

  public static final Codec<String> TEXT = new Codec<String>() {
    @Override
    public String read(ValueReader from) {
      return from.text();
    }

    @Override
    public void write(ValueWriter to, String value) {
      to.text(value);
    }

    @Override
    public String key(String value) {
      return value;
    }

    @Override
    public String fromKey(String key) {
      return key;
    }
  };

  /** {@code calls::BigInt}. */
  public static final Codec<BigInteger> BIG = new Codec<BigInteger>() {
    @Override
    public BigInteger read(ValueReader from) {
      return from.big();
    }

    @Override
    public void write(ValueWriter to, BigInteger value) {
      to.big(value);
    }
  };

  /** {@code u128} and {@code i128}, which JSON writes like any other number. */
  public static final Codec<BigInteger> WIDE = new Codec<BigInteger>() {
    @Override
    public BigInteger read(ValueReader from) {
      return from.wide();
    }

    @Override
    public void write(ValueWriter to, BigInteger value) {
      to.digits(value);
    }

    @Override
    public String key(BigInteger value) {
      return value.toString();
    }

    @Override
    public BigInteger fromKey(String key) {
      return new BigInteger(key);
    }
  };

  /** {@code calls::Bytes}. */
  public static final Codec<byte[]> BYTES = new Codec<byte[]>() {
    @Override
    public byte[] read(ValueReader from) {
      return from.bytes();
    }

    @Override
    public void write(ValueWriter to, byte[] value) {
      to.bytes(value);
    }
  };

  /** {@code ()}, which nobody has to look at. */
  public static final Codec<Void> NOTHING = new Codec<Void>() {
    @Override
    public Void read(ValueReader from) {
      if (!from.none()) throw new Mismatch("expected null");
      return null;
    }

    @Override
    public void write(ValueWriter to, Void value) {
      to.none();
    }

    @Override
    boolean hasNull() {
      return true;
    }
  };

  /** Whatever JSON can say: {@code Map}, {@code List}, text, number, truth or null. */
  public static final Codec<Object> ANY = new Codec<Object>() {
    @Override
    boolean hasNull() {
      return true;
    }

    @Override
    public Object read(ValueReader from) {
      return from.any();
    }

    @Override
    public void write(ValueWriter to, Object value) {
      if (value == null) to.none();
      else if (value instanceof String) to.text((String) value);
      else if (value instanceof Boolean) to.truth((Boolean) value);
      else if (value instanceof Double) to.number(((Double) value).doubleValue());
      else if (value instanceof Float) to.number(((Float) value).floatValue());
      else if (value instanceof BigInteger) to.digits((BigInteger) value);
      else if (value instanceof Number) to.whole(((Number) value).longValue());
      else if (value instanceof Iterable) {
        to.startList();
        for (Object item : (Iterable<?>) value) write(to, item);
        to.endList();
      } else if (value instanceof Map) {
        to.startRecord();
        for (Map.Entry<?, ?> field : ((Map<?, ?>) value).entrySet()) {
          to.field((String) field.getKey());
          write(to, field.getValue());
        }
        to.endRecord();
      } else throw new Mismatch("JSON has no word for a " + value.getClass().getName());
    }
  };

  /** Null stands for {@code None}. */
  public static <T> Codec<T> option(final Codec<T> some) {
    return new Codec<T>() {
      @Override
      public T read(ValueReader from) {
        return from.none() ? null : some.read(from);
      }

      @Override
      public void write(ValueWriter to, T value) {
        if (value == null) to.none();
        else some.write(to, value);
      }

      @Override
      void fields(ValueWriter to, T value) {
        if (value != null) some.fields(to, value);
      }
    };
  }

  public static <T> Codec<List<T>> list(final Codec<T> element) {
    final RecordCodec<T> rows =
        element instanceof RecordCodec && ((RecordCodec<T>) element).fitsRow() ? (RecordCodec<T>) element : null;
    return new Codec<List<T>>() {
      @Override
      public List<T> read(ValueReader from) {
        List<T> all = new ArrayList<T>();
        from.startList();
        for (; ; ) {
          if (rows != null && rows.readRows(from, all)) continue;
          if (!from.more()) return all;
          all.add(element.read(from));
        }
      }

      @Override
      public void write(ValueWriter to, List<T> value) {
        to.startList();
        if (rows != null) rows.writeRows(to, value);
        else for (T item : value) element.write(to, item);
        to.endList();
      }
    };
  }

  /** In the order Rust wrote it. */
  public static <K, V> Codec<Map<K, V>> map(final Codec<K> key, final Codec<V> value) {
    return new Codec<Map<K, V>>() {
      @Override
      public Map<K, V> read(ValueReader from) {
        Map<K, V> all = new LinkedHashMap<K, V>();
        from.startRecord();
        for (String name; (name = from.field()) != null; ) all.put(key.fromKey(name), value.read(from));
        return all;
      }

      @Override
      public void write(ValueWriter to, Map<K, V> map) {
        to.startRecord();
        for (Map.Entry<K, V> entry : map.entrySet()) {
          to.field(key.key(entry.getKey()));
          value.write(to, entry.getValue());
        }
        to.endRecord();
      }
    };
  }

  /** A {@code Result} inside another value. */
  public static <V, E> Codec<Outcome<V, E>> outcome(final Codec<V> value, final Codec<E> error) {
    final Names names = new Names("Ok", "Err");
    return new Codec<Outcome<V, E>>() {
      @Override
      public Outcome<V, E> read(ValueReader from) {
        from.startRecord();
        int side = from.field(names);
        if (side < 0) throw new Mismatch("expected Ok or Err");
        Outcome<V, E> outcome =
            side == 0 ? Outcome.<V, E>ok(value.read(from)) : Outcome.<V, E>error(error.read(from));
        if (from.field(names) != Names.END) throw new Mismatch("expected one side of a Result");
        return outcome;
      }

      @Override
      public void write(ValueWriter to, Outcome<V, E> outcome) {
        to.startRecord();
        to.field(names, outcome.ok ? 0 : 1);
        if (outcome.ok) value.write(to, outcome.value);
        else error.write(to, outcome.error);
        to.endRecord();
      }
    };
  }

  /** Makes the object that stands for one in Rust. */
  public interface Wrap<T extends RustObject> {
    T wrap(Library library, int id);
  }

  /** An object that stays in Rust, by the name of its Rust type. */
  public static <T extends RustObject> Codec<T> kept(String type, Wrap<T> wrap) {
    return new ObjectCodec<T>(type, wrap);
  }

  static final class ObjectCodec<T extends RustObject> extends Codec<T> {
    private final String type;
    final Wrap<T> wrap;

    ObjectCodec(String type, Wrap<T> wrap) {
      this.type = type;
      this.wrap = wrap;
    }

    @Override
    public T read(ValueReader from) {
      return from.object(type, wrap);
    }

    @Override
    public void write(ValueWriter to, T value) {
      to.object(value);
    }
  }

  /** A type that names itself inside. {@code whole} is asked for once the program uses it. */
  public abstract static class Later<T> extends Codec<T> {
    private Codec<T> found;

    protected abstract Codec<T> whole();

    private Codec<T> found() {
      if (found == null) found = whole();
      return found;
    }

    @Override
    public T read(ValueReader from) {
      return found().read(from);
    }

    @Override
    public void write(ValueWriter to, T value) {
      found().write(to, value);
    }

    @Override
    void fields(ValueWriter to, T value) {
      found().fields(to, value);
    }
  }

  // Lists of numbers that are a whole argument or answer. Elsewhere they are ordinary lists.

  private abstract static class Array<T> extends Codec.Numbers<T> {
    private final int bytes;

    Array(int bytes) {
      this.bytes = bytes;
    }

    abstract T make(int length);

    @Override
    int size(T value) {
      return Math.multiplyExact(java.lang.reflect.Array.getLength(value), bytes);
    }

    abstract void fill(T value, ByteBuffer from);

    @Override
    T take(ByteBuffer from) {
      if (from.remaining() % bytes != 0) throw new Mismatch("a list ends in the middle of a number");
      T value = make(from.remaining() / bytes);
      fill(value, from);
      return value;
    }

    @Override
    public T read(ValueReader from) {
      throw new Mismatch("this list crosses only as memory");
    }

    @Override
    public void write(ValueWriter to, T value) {
      throw new Mismatch("this list crosses only as memory");
    }
  }

  /** {@code Vec<u8>}. Java counts from -128, and the bits are the same. */
  public static final Codec<byte[]> U8S = new Array<byte[]>(1) {
    @Override
    byte[] make(int length) {
      return new byte[length];
    }

    @Override
    void put(byte[] value, ByteBuffer to) {
      to.put(value);
    }

    @Override
    void fill(byte[] value, ByteBuffer from) {
      from.get(value);
    }
  };

  public static final Codec<byte[]> I8S = new Array<byte[]>(1) {
    @Override
    byte[] make(int length) {
      return new byte[length];
    }

    @Override
    void put(byte[] value, ByteBuffer to) {
      to.put(value);
    }

    @Override
    void fill(byte[] value, ByteBuffer from) {
      from.get(value);
    }
  };

  public static final Codec<short[]> I16S = new Array<short[]>(2) {
    @Override
    short[] make(int length) {
      return new short[length];
    }

    @Override
    void put(short[] value, ByteBuffer to) {
      to.asShortBuffer().put(value);
    }

    @Override
    void fill(short[] value, ByteBuffer from) {
      from.asShortBuffer().get(value);
    }
  };

  /** Java has no short number that counts from zero, so each takes an {@code int}. */
  public static final Codec<int[]> U16S = new Array<int[]>(2) {
    @Override
    int[] make(int length) {
      return new int[length];
    }

    @Override
    void put(int[] value, ByteBuffer to) {
      for (int one : value) {
        if (one >>> 16 != 0) throw new Mismatch(one + " is no u16");
        to.putShort((short) one);
      }
    }

    @Override
    void fill(int[] value, ByteBuffer from) {
      for (int at = 0; at < value.length; at++) value[at] = from.getShort() & 0xffff;
    }
  };

  public static final Codec<int[]> I32S = new Array<int[]>(4) {
    @Override
    int[] make(int length) {
      return new int[length];
    }

    @Override
    void put(int[] value, ByteBuffer to) {
      to.asIntBuffer().put(value);
    }

    @Override
    void fill(int[] value, ByteBuffer from) {
      from.asIntBuffer().get(value);
    }
  };

  /** Java has no {@code int} that counts from zero, so each takes a {@code long}. */
  public static final Codec<long[]> U32S = new Array<long[]>(4) {
    @Override
    long[] make(int length) {
      return new long[length];
    }

    @Override
    void put(long[] value, ByteBuffer to) {
      for (long one : value) {
        if (one >>> 32 != 0) throw new Mismatch(one + " is no u32");
        to.putInt((int) one);
      }
    }

    @Override
    void fill(long[] value, ByteBuffer from) {
      for (int at = 0; at < value.length; at++) value[at] = from.getInt() & 0xffffffffL;
    }
  };

  public static final Codec<float[]> F32S = new Array<float[]>(4) {
    @Override
    float[] make(int length) {
      return new float[length];
    }

    @Override
    void put(float[] value, ByteBuffer to) {
      to.asFloatBuffer().put(value);
    }

    @Override
    void fill(float[] value, ByteBuffer from) {
      from.asFloatBuffer().get(value);
    }
  };

  public static final Codec<double[]> F64S = new Array<double[]>(8) {
    @Override
    double[] make(int length) {
      return new double[length];
    }

    @Override
    void put(double[] value, ByteBuffer to) {
      to.asDoubleBuffer().put(value);
    }

    @Override
    void fill(double[] value, ByteBuffer from) {
      from.asDoubleBuffer().get(value);
    }
  };
}
