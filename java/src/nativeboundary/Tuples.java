package nativeboundary;

/** Rust tuples, which have no name to make a class from. */
public final class Tuples {
  private Tuples() {}

  private abstract static class Of {
    abstract Object[] parts();

    @Override
    public final boolean equals(Object other) {
      return other != null && getClass() == other.getClass() && Same.same(parts(), ((Of) other).parts());
    }

    @Override
    public final int hashCode() {
      return Same.hash(parts());
    }

    @Override
    public final String toString() {
      String all = Same.text(parts());
      return "(" + all.substring(1, all.length() - 1) + ")";
    }
  }

  /** Two values. */
  public static final class Two<A, B> extends Of {
    public final A first;
    public final B second;

    public Two(A first, B second) {
      this.first = first;
      this.second = second;
    }

    @Override
    Object[] parts() {
      return new Object[] {first, second};
    }
  }

  /** Three values. */
  public static final class Three<A, B, C> extends Of {
    public final A first;
    public final B second;
    public final C third;

    public Three(A first, B second, C third) {
      this.first = first;
      this.second = second;
      this.third = third;
    }

    @Override
    Object[] parts() {
      return new Object[] {first, second, third};
    }
  }

  /** Four values. */
  public static final class Four<A, B, C, D> extends Of {
    public final A first;
    public final B second;
    public final C third;
    public final D fourth;

    public Four(A first, B second, C third, D fourth) {
      this.first = first;
      this.second = second;
      this.third = third;
      this.fourth = fourth;
    }

    @Override
    Object[] parts() {
      return new Object[] {first, second, third, fourth};
    }
  }

  @SuppressWarnings("unchecked")
  public static <A, B> Codec<Two<A, B>> two(Codec<A> a, Codec<B> b) {
    return new TupleCodec<Two<A, B>>(a, b) {
      @Override
      protected Two<A, B> make(Object[] all) {
        return new Two<A, B>((A) all[0], (B) all[1]);
      }

      @Override
      protected Object[] take(Two<A, B> value) {
        return value.parts();
      }
    };
  }

  @SuppressWarnings("unchecked")
  public static <A, B, C> Codec<Three<A, B, C>> three(Codec<A> a, Codec<B> b, Codec<C> c) {
    return new TupleCodec<Three<A, B, C>>(a, b, c) {
      @Override
      protected Three<A, B, C> make(Object[] all) {
        return new Three<A, B, C>((A) all[0], (B) all[1], (C) all[2]);
      }

      @Override
      protected Object[] take(Three<A, B, C> value) {
        return value.parts();
      }
    };
  }

  @SuppressWarnings("unchecked")
  public static <A, B, C, D> Codec<Four<A, B, C, D>> four(Codec<A> a, Codec<B> b, Codec<C> c, Codec<D> d) {
    return new TupleCodec<Four<A, B, C, D>>(a, b, c, d) {
      @Override
      protected Four<A, B, C, D> make(Object[] all) {
        return new Four<A, B, C, D>((A) all[0], (B) all[1], (C) all[2], (D) all[3]);
      }

      @Override
      protected Object[] take(Four<A, B, C, D> value) {
        return value.parts();
      }
    };
  }

  /** Any other number of values. Reading one gives a list that cannot change. */
  public static Codec<java.util.List<Object>> many(Codec<?>... parts) {
    return new TupleCodec<java.util.List<Object>>(parts) {
      @Override
      protected java.util.List<Object> make(Object[] all) {
        return java.util.Collections.unmodifiableList(java.util.Arrays.asList(all));
      }

      @Override
      protected Object[] take(java.util.List<Object> value) {
        return value.toArray();
      }
    };
  }
}
