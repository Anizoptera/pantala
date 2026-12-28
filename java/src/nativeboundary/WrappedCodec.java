package nativeboundary;

/** A class around one value, which crosses as that value. */
public abstract class WrappedCodec<T> extends Codec<T> {
  private final Codec<Object> inside;

  @SuppressWarnings("unchecked")
  protected WrappedCodec(Codec<?> inside) {
    this.inside = (Codec<Object>) inside;
  }

  protected abstract T make(Object inside);

  protected abstract Object take(T value);

  @Override
  public final T read(ValueReader from) {
    return make(inside.read(from));
  }

  @Override
  public final void write(ValueWriter to, T value) {
    inside.write(to, take(value));
  }

  @Override
  final void fields(ValueWriter to, T value) {
    inside.fields(to, take(value));
  }
}
