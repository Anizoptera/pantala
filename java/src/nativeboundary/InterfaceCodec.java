package nativeboundary;

/** An object of the program that has the functions of a Rust trait. Rust keeps it until it drops it. */
public abstract class InterfaceCodec<T> extends Codec<T> {
  private final String name;
  final Codec<?>[] signatures;

  /** {@code signatures} holds a {@link Passed#codec} for each function. */
  protected InterfaceCodec(String name, Codec<?>... signatures) {
    this.name = name;
    this.signatures = signatures;
  }

  /** Each function of this object, in the same order. */
  protected abstract Passed[] functions(T object);

  @Override
  public T read(ValueReader from) {
    throw new Mismatch("Rust passes no " + name);
  }

  @Override
  public void write(ValueWriter to, T object) {
    if (object == null) throw new Mismatch("pass a " + name + ", not null");
    to.whole(to.lending.keep(functions(object), signatures));
  }
}
