package nativeboundary;

/** How values cross that stand one after the other in a list, each of its own type. */
public abstract class TupleCodec<T> extends Codec<T> {
  private final Codec<Object>[] parts;

  @SuppressWarnings("unchecked")
  protected TupleCodec(Codec<?>... parts) {
    this.parts = (Codec<Object>[]) parts;
  }

  protected abstract T make(Object[] parts);

  protected abstract Object[] take(T value);

  @Override
  public final T read(ValueReader from) {
    Object[] all = new Object[parts.length];
    from.startList();
    for (int at = 0; at < all.length; at++) {
      if (!from.more()) throw new Mismatch("the list is shorter than its type");
      all[at] = parts[at].read(from);
    }
    if (from.more()) throw new Mismatch("the list is longer than its type");
    return make(all);
  }

  @Override
  public final void write(ValueWriter to, T value) {
    Object[] all = take(value);
    if (all.length != parts.length)
      throw new Mismatch("a tuple of " + parts.length + " values has " + all.length);
    to.startList();
    for (int at = 0; at < parts.length; at++) parts[at].write(to, all[at]);
    to.endList();
  }
}
