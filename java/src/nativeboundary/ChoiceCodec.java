package nativeboundary;

/** How an enum with data crosses. Each variant has a class of its own. */
public final class ChoiceCodec<T> extends Codec<T> {
  /** One variant. */
  public static final class Variant {
    final String name;
    /** Null for a variant without content, which is known by being {@link #only}. */
    final Class<?> type;
    /** Reads and writes the content. Null for a variant without any. */
    final Codec<Object> content;
    /** What a variant without content is. */
    final Object only;
    final boolean untagged;

    @SuppressWarnings("unchecked")
    private Variant(String name, Class<?> type, Codec<?> content, Object only, boolean untagged) {
      this.name = name;
      this.type = type;
      this.content = (Codec<Object>) content;
      this.only = only;
      this.untagged = untagged;
    }

    public static Variant with(String name, Class<?> type, Codec<?> content) {
      return new Variant(name, type, content, null, false);
    }

    public static Variant alone(String name, Object only) {
      return new Variant(name, null, null, only, false);
    }

    boolean fits(Object value) {
      // Not by class. R8 makes one class of all variants without content.
      return only == null ? type.isInstance(value) : only == value;
    }

    /** Its content stands without a name. */
    public Variant untagged() {
      return new Variant(name, type, content, only, true);
    }
  }

  private final String tag;
  private final String content;
  private final Variant[] variants;

  private ChoiceCodec(String tag, String content, Variant[] variants) {
    this.tag = tag;
    this.content = content;
    this.variants = variants;
  }

  /** {@code "Name"} or {@code {"Name": content}}. */
  public static <T> Codec<T> external(Variant... variants) {
    return new ChoiceCodec<T>(null, null, variants);
  }

  /** {@code {"tag": "Name", ...content}}. */
  public static <T> Codec<T> internal(String tag, Variant... variants) {
    return new ChoiceCodec<T>(tag, null, variants);
  }

  /** {@code {"tag": "Name", "content": content}}. */
  public static <T> Codec<T> adjacent(String tag, String content, Variant... variants) {
    return new ChoiceCodec<T>(tag, content, variants);
  }

  @Override
  @SuppressWarnings("unchecked")
  public T read(ValueReader from) {
    Object start = from.mark();
    try {
      Object found = tagged(from);
      if (found != null) return (T) found;
    } catch (Mismatch other) {
      if (!anyUntagged()) throw other;
    }
    for (Variant variant : variants) {
      if (!variant.untagged) continue;
      from.reset(start);
      try {
        if (variant.content != null) return (T) variant.content.read(from);
        if (from.none()) return (T) variant.only;
      } catch (Mismatch other) {
        // Serde takes the first variant that fits as well.
      }
    }
    throw new Mismatch("no variant fits");
  }

  private boolean anyUntagged() {
    for (Variant variant : variants) if (variant.untagged) return true;
    return false;
  }

  private Variant named(String name) {
    if (name != null) for (Variant variant : variants) if (!variant.untagged && variant.name.equals(name)) return variant;
    return null;
  }

  /** Null if no name of a variant stands here. */
  private Object tagged(ValueReader from) {
    if (tag == null) return external(from);
    Variant variant = named(from.peek(tag));
    if (variant == null) return null;
    if (content == null) {
      // The content passes over the tag, because it is no field of its own.
      if (variant.content != null) return variant.content.read(from);
      from.skip();
      return variant.only;
    }
    Object value = variant.only;
    from.startRecord();
    for (String field; (field = from.field()) != null; ) {
      if (field.equals(content) && variant.content != null) value = variant.content.read(from);
      else from.skip();
    }
    if (value == null) throw new Mismatch("the content of " + variant.name + " is missing");
    return value;
  }

  private Object external(ValueReader from) {
    if (from.isText()) {
      Variant variant = named(from.text());
      return variant == null ? null : variant.only;
    }
    Object value = null;
    from.startRecord();
    // Among the fields of another record there are more than this one.
    for (String field; (field = from.field()) != null; ) {
      Variant variant = value == null ? named(field) : null;
      if (variant != null && variant.content != null) value = variant.content.read(from);
      else from.skip();
    }
    return value;
  }

  private Variant of(T value) {
    for (Variant variant : variants) if (variant.fits(value)) return variant;
    throw new Mismatch("no variant is a " + (value == null ? null : value.getClass().getName()));
  }

  @Override
  public void write(ValueWriter to, T value) {
    Variant variant = of(value);
    if (variant.untagged) {
      if (variant.content == null) to.none();
      else variant.content.write(to, value);
    } else if (tag == null && variant.content == null) to.text(variant.name);
    else {
      to.startRecord();
      fields(to, value);
      to.endRecord();
    }
  }

  @Override
  void fields(ValueWriter to, T value) {
    Variant variant = of(value);
    if (variant.untagged) {
      variant.content.fields(to, value);
    } else if (tag == null) {
      to.field(variant.name);
      if (variant.content == null) to.none();
      else variant.content.write(to, value);
    } else {
      to.field(tag);
      to.text(variant.name);
      if (variant.content == null) return;
      if (content == null) variant.content.fields(to, value);
      else {
        to.field(content);
        variant.content.write(to, value);
      }
    }
  }
}
